// End-to-end test: starts a real server and drives it over HTTP and WebSocket.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import assert from 'node:assert/strict';

const port = 4100 + Math.floor(Math.random() * 500);
const data = mkdtempSync(tmpdir() + '/nexus-');
const server = spawn(process.execPath, ['server/index.js'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: port, DATA_DIR: data, COUNTDOWN_SECONDS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let errors = '';
server.stderr.on('data', d => { errors += d; });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const base = `http://localhost:${port}`;

async function call(path, body, cookie) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

// Tiny masked-frame WebSocket client (Node's built-in one cannot send cookies).
function ws(cookie, origin) {
  return new Promise((resolve, reject) => {
    const sock = connect(port, 'localhost');
    let buf = Buffer.alloc(0), upgraded = false;
    const client = {
      messages: [],
      send(o) {
        const body = Buffer.from(JSON.stringify(o)), mask = randomBytes(4);
        const head = body.length < 126 ? Buffer.from([0x81, 0x80 | body.length]) : Buffer.from([0x81, 0xfe, body.length >> 8, body.length & 255]);
        sock.write(Buffer.concat([head, mask, body.map((b, i) => b ^ mask[i & 3])]));
      },
      async wait(type, test = () => true, ms = 8000) {
        for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) {
          const m = this.messages.find(x => x.t === type && test(x));
          if (m) return m;
        }
        throw new Error('timeout waiting for ' + type);
      },
      close: () => sock.destroy(),
    };
    sock.on('connect', () => sock.write(`GET /ws HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\nCookie: ${cookie || ''}\r\n` +
      (origin ? `Origin: ${origin}\r\n` : '') + '\r\n'));
    sock.on('error', reject);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) {
        const i = buf.indexOf('\r\n\r\n');
        if (i < 0) return;
        if (!buf.toString('utf8', 0, 12).includes('101')) return reject(new Error('rejected'));
        upgraded = true; buf = buf.subarray(i + 4); resolve(client);
      }
      for (;;) {
        if (buf.length < 2) return;
        let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        if ((buf[0] & 15) === 1) client.messages.push(JSON.parse(buf.toString('utf8', off, off + len)));
        buf = buf.subarray(off + len);
      }
    });
  });
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
let a, b, A, B;

test('register, login, validation and duplicate names', async () => {
  a = await call('/api/register', { username: 'Alice', password: 'password123' });
  assert.equal(a.status, 200);
  assert.equal((await call('/api/register', { username: 'alice', password: 'password123' })).status, 409);
  assert.equal((await call('/api/register', { username: 'x', password: 'password123' })).status, 400);
  assert.equal((await call('/api/login', { username: 'Alice', password: 'wrongpass1' })).status, 401);
  assert.equal((await call('/api/login', { username: 'Alice', password: 'password123' })).status, 200);
  b = await call('/api/guest', {});
  assert.equal(b.data.user.guest, true);
  b = { ...b, ...(await call('/api/register', { username: 'Bob', password: 'password456' }, b.cookie)) };
  assert.equal(b.data.user.username, 'Bob');
});

test('static files are served and server code is not', async () => {
  assert.equal((await fetch(base + '/shared/game.js')).status, 200);
  for (const p of ['/server/db.js', '/shared/..%2fserver/db.js', '/..%2fpackage.json', '/shared/%2e%2e%2fserver%2fdb.js'])
    assert.equal((await fetch(base + p)).status, 404, p);
});

test('sockets need a session and the same origin', async () => {
  await assert.rejects(ws(''));
  await assert.rejects(ws(a.cookie, 'http://evil.example'));
});

test('friends, online status, ratings, favourites, scores', async () => {
  A = await ws(a.cookie); B = await ws(b.cookie);
  await call('/api/friends', { action: 'add', username: 'Bob' }, a.cookie);
  const incoming = (await call('/api/friends', null, b.cookie)).data.incoming;
  await call('/api/friends', { action: 'accept', id: incoming[0].id }, b.cookie);
  const f = (await call('/api/friends', null, a.cookie)).data.friends;
  assert.equal(f[0].username, 'Bob'); assert.equal(f[0].status, 'online');
  await call('/api/rate', { game: 'merge', stars: 5 }, a.cookie);
  await call('/api/favourite', { game: 'merge', on: true }, a.cookie);
  await call('/api/play', { game: 'merge' }, a.cookie);
  const lib = (await call('/api/library', null, a.cookie)).data;
  assert.equal(lib.games.merge.rating, 5); assert.deepEqual(lib.favourites, ['merge']); assert.deepEqual(lib.recent, ['merge']);
  const s = await call('/api/score', { game: 'merge', score: 2048, won: true }, a.cookie);
  assert.ok(s.data.xp > 0);
  assert.equal((await call('/api/score', { game: 'dropzone', score: 1 }, a.cookie)).status, 400);
  assert.equal((await call('/api/leaderboard?game=merge')).data.rows[0].score, 2048);
});

test('party, chat and a two-client battle royale match', async () => {
  A.send({ t: 'party.create' });
  const party = (await A.wait('party', m => m.party)).party;
  B.send({ t: 'party.join', code: party.code });
  await A.wait('party', m => m.party?.members.length === 2);
  B.send({ t: 'chat', scope: 'party', text: 'ready' });
  assert.equal((await A.wait('chat', m => m.scope === 'party')).from, 'Bob');
  A.send({ t: 'br.play', mode: 'duos', private: true, bots: true });
  const lobby = await B.wait('br.lobby', m => m.players.length === 2);
  assert.equal(lobby.host, false);
  A.send({ t: 'br.start' });
  const sa = await A.wait('br.start'), sb = await B.wait('br.start');
  assert.equal(sa.seed, sb.seed);
  const team = (s) => s.roster.find(p => p.id === s.you).team;
  assert.equal(team(sa), team(sb), 'party members share a team');
  assert.ok(sa.roster.length >= 16);

  const first = await A.wait('br.state');
  // Flood 200 inputs at once: the server must not let that become a speed boost.
  for (let i = 1; i <= 200; i++) A.send({ t: 'br.input', seq: i, k: 1, yaw: 0, pitch: 0, fire: false });
  await sleep(600);
  const last = A.messages.filter(m => m.t === 'br.state').at(-1);
  const moved = Math.hypot(last.you.x - first.you.x, last.you.z - first.you.z);
  assert.ok(moved > 1 && moved < 16 * 1.2, 'moved ' + moved);
  assert.ok(last.you.seq <= 30, 'processed at most about one input per tick: ' + last.you.seq);
  // B sees A at the server's position.
  const seen = B.messages.filter(m => m.t === 'br.state').at(-1).players.find(p => p[0] === sa.you);
  assert.ok(Math.abs(seen[1] - last.you.x) < 1 && Math.abs(seen[3] - last.you.z) < 1);
  A.send({ t: 'br.leave' });
  const result = await B.wait('br.state', m => m.events.some(e => e[0] === 'kill' && e[2] === 'Alice'));
  assert.ok(result);
  B.send({ t: 'br.leave' });
  await sleep(200);
  const profile = (await call('/api/profile', null, a.cookie)).data;
  assert.equal(profile.stats.games, 2); // merge + the match she left (recorded if her team was eliminated)
});

test('Light Trails runs for two clients and records a result', async () => {
  A.messages.length = B.messages.length = 0;
  A.send({ t: 'trails.join' }); B.send({ t: 'trails.join' });
  const s = await A.wait('trails.state', m => m.state === 'playing');
  assert.equal(s.riders.filter(r => !r.name.startsWith('BOT')).length, 2);
  const r = await A.wait('trails.result', () => true, 20000);
  assert.ok(r.placement >= 1);
  A.close(); B.close();
});

let failed = 0;
try {
  for (let i = 0; i < 50; i++) { try { await fetch(base); break; } catch { await sleep(100); } }
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS', name); }
    catch (e) { failed++; console.log('FAIL', name, '\n ', e.message); }
  }
} finally {
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
const real = errors.split('\n').filter(l => l && !/ExperimentalWarning|trace-warnings/.test(l));
if (real.length) { console.log('Server stderr:\n' + real.join('\n')); failed++; }
console.log(failed ? `${failed} problem(s)` : `All ${tests.length} tests passed`);
process.exit(failed ? 1 : 0);
