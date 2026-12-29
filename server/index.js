// HTTP + WebSocket entry point.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi, cookieToken, redeemTicket } from './api.js';
import { userByToken } from './db.js';
import { accept } from './ws.js';
import { Hub } from './hub.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
const hub = new Hub();
const sockets = new Set();

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'");
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') return res.end('ok');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url, hub);
    let path = decodeURIComponent(url.pathname);
    if (path === '/') path = '/index.html';
    // Only public/ and shared/ are ever served.
    const base = join(root, path.startsWith('/shared/') ? '.' : 'public');
    const file = normalize(join(base, path));
    const allowed = [join(root, 'public') + sep, join(root, 'shared') + sep];
    if (!allowed.some(a => file.startsWith(a))) throw Object.assign(new Error(), { code: 'ENOENT' });
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch (e) {
    if (!['ENOENT', 'EISDIR'].includes(e.code)) console.error(e);
    res.writeHead(e.code ? 404 : 400, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});

server.on('upgrade', (req, raw) => {
  raw.on('error', () => {});
  const origin = req.headers.origin;
  let allowed = !origin || allowedOrigins.includes(origin);
  try { allowed ||= new URL(origin).host === req.headers.host; } catch { /* keep */ }
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return raw.destroy(); }
  if (url.pathname !== '/ws' || !allowed) return raw.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  const ticket = url.searchParams.get('ticket');
  const user = ticket ? redeemTicket(ticket) : userByToken(cookieToken(req));
  if (!user) return raw.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
  const socket = accept(req, raw);
  if (!socket) return;
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
  hub.connect(socket, user);
});

setInterval(() => {
  for (const s of sockets) {
    if (!s.alive) s.closed();
    else { s.alive = false; s.ping(); }
  }
}, 20_000).unref();

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Nexus Arcade running on http://localhost:${port}`));
