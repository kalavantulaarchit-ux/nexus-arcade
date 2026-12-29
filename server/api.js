// JSON REST API.
import { randomInt, randomBytes } from 'node:crypto';
import { all, get, run, createUser, checkLogin, createSession, dropSession, userByToken, recordResult, challenges } from './db.js';
import { GAMES, GAME_IDS, ACHIEVEMENTS, levelFor } from '../shared/catalog.js';

export const cookieToken = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];

class Problem extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

// One-time tickets let the browser open a WebSocket to a game server on another domain.
const tickets = new Map();
export function redeemTicket(ticket) {
  const t = tickets.get(ticket);
  tickets.delete(ticket);
  return t && t.until > Date.now() ? userByToken(t.token) : null;
}

const hits = new Map();
export function limit(key, max, windowMs) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.until < now) { hits.set(key, { n: 1, until: now + windowMs }); return true; }
  return ++h.n <= max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until < now) hits.delete(k); }, 60_000).unref();

async function body(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Problem('JSON body required', 415);
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 100_000) throw new Problem('Request too large', 413);
    chunks.push(c);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (v && typeof v === 'object') return v;
  } catch { /* fall through */ }
  throw new Problem('Invalid JSON');
}

const publicUser = (u) => u && ({ id: u.id, username: u.username, guest: !!u.guest, avatar: u.avatar, xp: u.xp, level: levelFor(u.xp) });
const sessionCookie = (token, age) => `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${process.env.SECURE_COOKIE ? '; Secure' : ''}`;
const nameOk = (n) => typeof n === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(n);
const passOk = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 100;

function stats(userId) {
  const s = get(`SELECT COUNT(*) games, COALESCE(SUM(kills),0) kills, COALESCE(SUM(won),0) wins,
    COALESCE(SUM(game='dropzone'),0) br FROM matches WHERE user_id=?`, userId);
  const brWins = get("SELECT COUNT(*) n FROM matches WHERE user_id=? AND game='dropzone' AND won=1", userId).n;
  return { ...s, brWins };
}

const routes = {
  'GET /api/me': (ctx) => ({ user: publicUser(ctx.user) }),
  'POST /api/ticket': async (ctx) => {
    await body(ctx.auth());
    const ticket = randomBytes(24).toString('hex');
    tickets.set(ticket, { token: ctx.token, until: Date.now() + 30_000 });
    setTimeout(() => tickets.delete(ticket), 30_000).unref();
    return { ticket };
  },
  'POST /api/register': async (ctx) => {
    const { username, password } = await body(ctx.req);
    if (!nameOk(username)) throw new Problem('Username: 3-16 letters, numbers or _');
    if (!passOk(password)) throw new Problem('Password must be 8-100 characters');
    if (get('SELECT 1 FROM users WHERE username=?', username)) throw new Problem('That username is taken', 409);
    if (ctx.user?.guest) { // upgrade a guest, keeping progress
      const id = createUser('~tmp' + Date.now(), password);
      const t = get('SELECT salt,hash FROM users WHERE id=?', id);
      run('DELETE FROM users WHERE id=?', id);
      run('UPDATE users SET username=?,salt=?,hash=?,guest=0 WHERE id=?', username, t.salt, t.hash, ctx.user.id);
      return ctx.login(ctx.user.id);
    }
    return ctx.login(createUser(username, password));
  },
  'POST /api/login': async (ctx) => {
    const { username, password } = await body(ctx.req);
    if (!limit('login:' + String(username).toLowerCase(), 10, 600_000)) throw new Problem('Too many attempts for this account, try later', 429);
    const u = typeof username === 'string' && typeof password === 'string' && checkLogin(username, password);
    if (!u) throw new Problem('Wrong username or password', 401);
    return ctx.login(u.id);
  },
  'POST /api/guest': async (ctx) => {
    await body(ctx.req);
    let name;
    do name = 'Guest_' + randomInt(1000, 999999); while (get('SELECT 1 FROM users WHERE username=?', name));
    return ctx.login(createUser(name, null, true));
  },
  'POST /api/logout': async (ctx) => {
    await body(ctx.req);
    dropSession(ctx.token);
    ctx.res.setHeader('Set-Cookie', sessionCookie('', 0));
    return { ok: true };
  },
  'POST /api/avatar': async (ctx) => {
    const { avatar } = await body(ctx.auth());
    if (avatar !== null && !(typeof avatar === 'string' && avatar.length < 60_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(avatar)))
      throw new Problem('Invalid image');
    run('UPDATE users SET avatar=? WHERE id=?', avatar, ctx.user.id);
    return { ok: true };
  },
  'GET /api/library': (ctx) => {
    const week = Date.now() - 7 * 864e5;
    const rows = Object.fromEntries(GAMES.map(g => [g.id, { plays: 0, trending: 0, rating: 0, votes: 0 }]));
    for (const r of all('SELECT game, COUNT(*) n, SUM(ts>?) w FROM plays GROUP BY game', week)) if (rows[r.game]) Object.assign(rows[r.game], { plays: r.n, trending: r.w });
    for (const r of all('SELECT game, AVG(stars) a, COUNT(*) n FROM ratings GROUP BY game')) if (rows[r.game]) Object.assign(rows[r.game], { rating: r.a, votes: r.n });
    const id = ctx.user?.id ?? 0;
    return {
      games: rows,
      favourites: all('SELECT game FROM favourites WHERE user_id=?', id).map(r => r.game),
      recent: all('SELECT game FROM plays WHERE user_id=? GROUP BY game ORDER BY MAX(ts) DESC LIMIT 8', id).map(r => r.game),
      mine: Object.fromEntries(all('SELECT game,stars FROM ratings WHERE user_id=?', id).map(r => [r.game, r.stars])),
    };
  },
  'POST /api/play': async (ctx) => {
    const { game } = await body(ctx.auth());
    if (!GAME_IDS.has(game)) throw new Problem('Unknown game', 404);
    run('INSERT INTO plays VALUES(?,?,?)', ctx.user.id, game, Date.now());
    return { ok: true };
  },
  'POST /api/favourite': async (ctx) => {
    const { game, on } = await body(ctx.auth());
    if (!GAME_IDS.has(game)) throw new Problem('Unknown game', 404);
    if (on) run('INSERT OR IGNORE INTO favourites VALUES(?,?)', ctx.user.id, game);
    else run('DELETE FROM favourites WHERE user_id=? AND game=?', ctx.user.id, game);
    return { ok: true };
  },
  'POST /api/rate': async (ctx) => {
    const { game, stars } = await body(ctx.auth());
    if (!GAME_IDS.has(game) || ![1, 2, 3, 4, 5].includes(stars)) throw new Problem('Invalid rating');
    run('INSERT OR REPLACE INTO ratings VALUES(?,?,?)', ctx.user.id, game, stars);
    return { ok: true };
  },
  // Single-player scores are reported by the browser, so they are capped and rate limited.
  'POST /api/score': async (ctx) => {
    const { game, score, won } = await body(ctx.auth());
    if (!GAME_IDS.has(game) || game === 'dropzone' || game === 'trails' || !Number.isFinite(score) || score < 0 || score > 1e6) throw new Problem('Invalid score');
    if (!limit('score:' + ctx.user.id, 6, 60_000)) throw new Problem('Too many scores, slow down', 429);
    return recordResult(ctx.user.id, { game, score, won: !!won });
  },
  'GET /api/leaderboard': (ctx) => {
    const game = ctx.url.searchParams.get('game');
    if (game && game !== 'dropzone') {
      if (!GAME_IDS.has(game)) throw new Problem('Unknown game', 404);
      return { rows: all(`SELECT u.username,u.avatar,MAX(m.score) score,SUM(m.won) wins FROM matches m JOIN users u ON u.id=m.user_id
        WHERE m.game=? GROUP BY u.id ORDER BY score DESC, wins DESC LIMIT 20`, game) };
    }
    if (game === 'dropzone') return { rows: all(`SELECT u.username,u.avatar,SUM(m.won) wins,SUM(m.kills) kills,COUNT(*) games FROM matches m
      JOIN users u ON u.id=m.user_id WHERE m.game='dropzone' GROUP BY u.id ORDER BY wins DESC,kills DESC LIMIT 20`) };
    return { rows: all('SELECT username,avatar,xp FROM users WHERE xp>0 ORDER BY xp DESC LIMIT 20').map(r => ({ ...r, level: levelFor(r.xp) })) };
  },
  'GET /api/profile': (ctx) => {
    ctx.auth();
    const id = ctx.user.id;
    const earned = new Set(all('SELECT key FROM achievements WHERE user_id=?', id).map(r => r.key));
    return {
      user: publicUser(ctx.user), stats: stats(id), challenges: challenges(id),
      history: all('SELECT game,mode,placement,players,humans,kills,won,score,ts FROM matches WHERE user_id=? ORDER BY ts DESC, id DESC LIMIT 25', id),
      achievements: Object.entries(ACHIEVEMENTS).map(([key, a]) => ({ ...a, earned: earned.has(key) })),
    };
  },
  'GET /api/friends': (ctx) => {
    ctx.auth();
    const id = ctx.user.id;
    const q = (sql) => all(sql, id);
    return {
      friends: all(`SELECT u.id,u.username,u.avatar,u.xp FROM friends f JOIN users u ON u.id=CASE WHEN f.from_id=? THEN f.to_id ELSE f.from_id END
        WHERE f.accepted=1 AND (f.from_id=? OR f.to_id=?)`, id, id, id).map(u => ({ id: u.id, username: u.username, avatar: u.avatar, level: levelFor(u.xp), status: ctx.status(u.id) })),
      incoming: q('SELECT u.id,u.username FROM friends f JOIN users u ON u.id=f.from_id WHERE f.to_id=? AND f.accepted=0'),
      outgoing: q('SELECT u.id,u.username FROM friends f JOIN users u ON u.id=f.to_id WHERE f.from_id=? AND f.accepted=0'),
    };
  },
  'POST /api/friends': async (ctx) => {
    const { action, username, id } = await body(ctx.auth());
    const me = ctx.user.id;
    if (action === 'add') {
      const other = typeof username === 'string' && get('SELECT id FROM users WHERE username=?', username);
      if (!other || other.id === me) throw new Problem('No player with that username', 404);
      if (get('SELECT 1 FROM friends WHERE from_id=? AND to_id=?', other.id, me)) run('UPDATE friends SET accepted=1 WHERE from_id=? AND to_id=?', other.id, me);
      else run('INSERT OR IGNORE INTO friends(from_id,to_id) VALUES(?,?)', me, other.id);
      ctx.notify(other.id, { t: 'friends' });
    } else if (action === 'accept') {
      run('UPDATE friends SET accepted=1 WHERE from_id=? AND to_id=?', Number(id), me);
      ctx.notify(Number(id), { t: 'friends' });
    } else if (action === 'remove') {
      run('DELETE FROM friends WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)', me, Number(id), Number(id), me);
      ctx.notify(Number(id), { t: 'friends' });
    } else throw new Problem('Unknown action');
    return { ok: true };
  },
};

export async function handleApi(req, res, url, hub) {
  const reply = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    const route = routes[`${req.method} ${url.pathname}`];
    if (!route) throw new Problem('Not found', 404);
    const ip = (process.env.TRUST_PROXY && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress;
    if (/\/api\/(login|register|guest)$/.test(url.pathname) && !limit('auth:' + ip, Number(process.env.AUTH_LIMIT) || 30, 600_000))
      throw new Problem('Too many attempts, try again later', 429);
    const token = cookieToken(req);
    const ctx = {
      req, res, url, token, user: userByToken(token),
      status: (id) => hub.status(id),
      notify: (id, msg) => hub.sendTo(id, msg),
      auth() { if (!this.user) throw new Problem('Please sign in first', 401); return req; },
      login(id) {
        const t = createSession(id);
        res.setHeader('Set-Cookie', sessionCookie(t, 30 * 86400));
        return { user: publicUser(userByToken(t)) };
      },
    };
    reply(200, await route(ctx));
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e);
    reply(e.status || 500, { error: e instanceof Problem ? e.message : 'Server error' });
  }
}
