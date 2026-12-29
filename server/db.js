// SQLite persistence (built into Node 22.13+) and progression.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { ACHIEVEMENTS, CHALLENGES, levelFor } from '../shared/catalog.js';

const dir = process.env.DATA_DIR || new URL('../data', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
export const db = new DatabaseSync(dir + '/nexus.db');
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, salt TEXT, hash TEXT,
  guest INTEGER DEFAULT 0, avatar TEXT, xp INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, expires INTEGER);
CREATE TABLE IF NOT EXISTS friends(from_id INTEGER, to_id INTEGER, accepted INTEGER DEFAULT 0, PRIMARY KEY(from_id,to_id));
CREATE TABLE IF NOT EXISTS matches(id INTEGER PRIMARY KEY, user_id INTEGER, game TEXT, mode TEXT, placement INTEGER,
  players INTEGER, humans INTEGER, kills INTEGER, won INTEGER, score INTEGER, ts INTEGER);
CREATE TABLE IF NOT EXISTS ratings(user_id INTEGER, game TEXT, stars INTEGER, PRIMARY KEY(user_id,game));
CREATE TABLE IF NOT EXISTS favourites(user_id INTEGER, game TEXT, PRIMARY KEY(user_id,game));
CREATE TABLE IF NOT EXISTS plays(user_id INTEGER, game TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS daily(user_id INTEGER, day TEXT, key TEXT, progress INTEGER, PRIMARY KEY(user_id,day,key));
CREATE TABLE IF NOT EXISTS achievements(user_id INTEGER, key TEXT, ts INTEGER, PRIMARY KEY(user_id,key));
`);

export const get = (sql, ...a) => db.prepare(sql).get(...a);
export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);

const sha = (s) => createHash('sha256').update(s).digest('hex');
const hashPw = (pw, salt) => scryptSync(pw, salt, 64).toString('hex');

export function createUser(username, password, guest = false) {
  const salt = randomBytes(16).toString('hex');
  const r = run('INSERT INTO users(username,salt,hash,guest,created) VALUES(?,?,?,?,?)',
    username, salt, password ? hashPw(password, salt) : '', guest ? 1 : 0, Date.now());
  return Number(r.lastInsertRowid);
}
export function checkLogin(username, password) {
  const u = get('SELECT * FROM users WHERE username=? AND guest=0', username);
  const hash = hashPw(password, u?.salt || 'x');
  return u && timingSafeEqual(Buffer.from(hash), Buffer.from(u.hash)) ? u : null;
}
export function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', sha(token), userId, Date.now() + 30 * 864e5);
  return token;
}
export const dropSession = (token) => run('DELETE FROM sessions WHERE token=?', sha(token || ''));
export function userByToken(token) {
  if (!token) return null;
  return get('SELECT u.id,u.username,u.guest,u.avatar,u.xp,u.created FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?',
    sha(token), Date.now()) || null;
}

export const today = () => new Date().toISOString().slice(0, 10);

export function challenges(userId) {
  return CHALLENGES.map(c => {
    const progress = get('SELECT progress FROM daily WHERE user_id=? AND day=? AND key=?', userId, today(), c.key)?.progress || 0;
    return { key: c.key, name: c.name, goal: c.goal, xp: c.xp, progress: Math.min(progress, c.goal) };
  });
}

// The single place where results turn into history, XP, challenges and achievements.
export function recordResult(userId, r) {
  const before = get('SELECT xp FROM users WHERE id=?', userId);
  if (!before) return null;
  const { game, mode = 'solo', placement = null, players = 1, humans = 1, kills = 0, won = 0, score = 0 } = r;
  run('INSERT INTO matches(user_id,game,mode,placement,players,humans,kills,won,score,ts) VALUES(?,?,?,?,?,?,?,?,?,?)',
    userId, game, mode, placement, players, humans, kills, won ? 1 : 0, Math.round(score), Date.now());
  let xp = 20 + kills * 40 + (won ? 150 : 0) + (placement ? Math.max(0, players - placement) * 5 : Math.min(80, Math.floor(score / 100)));
  for (const c of CHALLENGES) {
    const add = c.add({ game, kills });
    if (!add) continue;
    const old = get('SELECT progress FROM daily WHERE user_id=? AND day=? AND key=?', userId, today(), c.key)?.progress || 0;
    run('INSERT OR REPLACE INTO daily VALUES(?,?,?,?)', userId, today(), c.key, old + add);
    if (old < c.goal && old + add >= c.goal) xp += c.xp;
  }
  run('UPDATE users SET xp=xp+? WHERE id=?', xp, userId);
  const earned = [];
  const unlock = (key, cond) => {
    if (cond && run('INSERT OR IGNORE INTO achievements VALUES(?,?,?)', userId, key, Date.now()).changes) earned.push(ACHIEVEMENTS[key].name);
  };
  const totals = get('SELECT COUNT(*) n, COUNT(DISTINCT game) g FROM matches WHERE user_id=?', userId);
  unlock('first_game', true);
  unlock('first_blood', game === 'dropzone' && kills > 0);
  unlock('victory', game === 'dropzone' && won);
  unlock('hunter', game === 'dropzone' && kills >= 5);
  unlock('explorer', totals.g >= 5);
  unlock('veteran', totals.n >= 25);
  unlock('level5', levelFor(before.xp + xp) >= 5);
  return { xp, earned };
}
