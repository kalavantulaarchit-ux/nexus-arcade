import { GAME_SERVER } from '../config.js';

export async function api(path, body) {
  let res, data;
  try {
    res = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    data = await res.json();
  } catch { throw new Error('Cannot reach the server'); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

const listeners = new Map();
let ws = null, wanted = false, retry = 0, queue = [], generation = 0;
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}
const emit = (type, msg) => { for (const fn of listeners.get(type) || []) fn(msg); };

async function open() {
  const mine = generation;
  try {
    const { ticket } = await api('ticket', {});
    if (mine !== generation) return;
    const base = (GAME_SERVER || location.origin).replace(/^http/, 'ws').replace(/\/$/, '');
    const sock = new WebSocket(`${base}/ws?ticket=${ticket}`);
    ws = sock;
    sock.onopen = () => { retry = 0; for (const m of queue) sock.send(m); queue = []; emit('open'); };
    sock.onmessage = (e) => { const m = JSON.parse(e.data); emit(m.t, m); };
    sock.onclose = () => { if (mine !== generation) return; ws = null; emit('close'); again(); };
  } catch { again(); }
}
function again() {
  if (wanted) setTimeout(() => { if (wanted && !ws) open(); }, Math.min(8000, 500 * 2 ** retry++));
}
export function connect() { if (!wanted) { wanted = true; open(); } }
export function disconnect() { wanted = false; generation++; queue = []; ws?.close(); ws = null; }
export function send(msg) {
  const text = JSON.stringify(msg);
  if (ws?.readyState === 1) ws.send(text);
  else if (msg.t !== 'br.input' && queue.length < 20) queue.push(text);
}
