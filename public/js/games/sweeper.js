import { arcade, W, H, clear, circle } from './arcade.js';

const COLS = 16, ROWS = 10, MINES = 25, C = 44, X = 48, Y = 44;
const around = (i) => {
  const x = i % COLS, y = i / COLS | 0, out = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if ((dx || dy) && x + dx >= 0 && x + dx < COLS && y + dy >= 0 && y + dy < ROWS) out.push((y + dy) * COLS + x + dx);
  return out;
};
function plant(s, first) {
  const safe = new Set([first, ...around(first)]);
  const spots = [...Array(COLS * ROWS).keys()].filter(i => !safe.has(i)).sort(() => Math.random() - 0.5).slice(0, MINES);
  s.mines = new Set(spots);
}
export default (stage, ctx) => arcade(stage, ctx, {
  longPress: true,
  init: () => ({ mines: null, open: new Set(), flags: new Set(), t: 0, boom: false }),
  click(s, px, py, button, api) {
    const x = Math.floor((px - X) / C), y = Math.floor((py - Y) / C);
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return;
    const i = y * COLS + x;
    if (s.open.has(i)) return;
    if (button === 2) { s.flags.has(i) ? s.flags.delete(i) : s.flags.add(i); return api.sfx('step'); }
    if (s.flags.has(i)) return;
    if (!s.mines) plant(s, i);
    if (s.mines.has(i)) { s.boom = true; api.sfx('boom'); return api.end(s.open.size * 10, false, 'You hit a mine'); }
    const stack = [i];
    while (stack.length) {
      const c = stack.pop();
      if (s.open.has(c)) continue;
      s.open.add(c); s.flags.delete(c);
      if (!around(c).some(n => s.mines.has(n))) stack.push(...around(c));
    }
    api.sfx('point');
    if (s.open.size === COLS * ROWS - MINES) api.end(Math.max(500, 5000 - s.t * 10), true, `Field mapped in ${s.t | 0}s`);
  },
  update(s, dt) { if (s.mines) s.t += dt; },
  draw(s, g, api) {
    clear(g, '#10232b');
    for (let i = 0; i < COLS * ROWS; i++) {
      const x = X + (i % COLS) * C, y = Y + (i / COLS | 0) * C, open = s.open.has(i);
      g.fillStyle = open ? '#1b3540' : '#3a6675'; g.fillRect(x + 1, y + 1, C - 2, C - 2);
      if (open) { const n = around(i).filter(n => s.mines.has(n)).length; if (n) api.text(String(n), x + C / 2, y + C / 2, 20, ['', '#6cf', '#7e7', '#fd6', '#f86', '#f59', '#c8f', '#fff', '#fff'][n], 'center'); }
      if (s.flags.has(i)) { g.fillStyle = '#ffd166'; g.fillRect(x + 16, y + 10, 16, 12); g.fillRect(x + 15, y + 10, 3, 26); }
      if (s.boom && s.mines.has(i)) circle(g, x + C / 2, y + C / 2, 11, '#ff3355');
    }
    api.text(`Mines ${MINES - s.flags.size}   Time ${s.t | 0}s`, 14, 20);
  },
});
