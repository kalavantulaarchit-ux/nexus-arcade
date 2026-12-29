import { arcade, W, H, clear } from './arcade.js';

const DIR = { ArrowLeft: 0, KeyA: 0, ArrowUp: 1, KeyW: 1, ArrowRight: 2, KeyD: 2, ArrowDown: 3, KeyS: 3 };
function add(s) {
  const free = s.b.map((v, i) => v ? -1 : i).filter(i => i >= 0);
  if (free.length) { const i = free[Math.random() * free.length | 0]; s.b[i] = Math.random() < 0.9 ? 2 : 4; s.pop[i] = 0.15; }
}
// Index of the cell `j` steps into line `i`, counting from the edge we slide towards.
const cell = (dir, i, j) => dir === 0 ? i * 4 + j : dir === 2 ? i * 4 + 3 - j : dir === 1 ? j * 4 + i : (3 - j) * 4 + i;
export function slide(board, dir) {
  const b = [...board];
  let gained = 0;
  for (let i = 0; i < 4; i++) {
    const line = [0, 1, 2, 3].map(j => b[cell(dir, i, j)]).filter(Boolean);
    for (let j = 0; j < line.length - 1; j++) if (line[j] === line[j + 1]) { line[j] *= 2; gained += line[j]; line.splice(j + 1, 1); }
    for (let j = 0; j < 4; j++) b[cell(dir, i, j)] = line[j] || 0;
  }
  return { b, gained, moved: b.some((v, i) => v !== board[i]) };
}
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'ArrowLeft'], ['▲', 'ArrowUp'], ['▼', 'ArrowDown'], ['▶', 'ArrowRight']],
  swipe: true,
  init() { const s = { b: Array(16).fill(0), pop: Array(16).fill(0), score: 0 }; add(s); add(s); return s; },
  press(s, code, api) {
    if (!(code in DIR)) return;
    const r = slide(s.b, DIR[code]);
    if (!r.moved) return;
    s.b = r.b; s.score += r.gained; add(s);
    api.sfx(r.gained ? 'point' : 'step');
    if (s.b.includes(2048)) api.end(s.score, true, 'Core 2048 forged');
    else if ([0, 1, 2, 3].every(d => !slide(s.b, d).moved)) api.end(s.score, false, `Best core ${Math.max(...s.b)}`);
  },
  update(s, dt) { s.pop = s.pop.map(v => Math.max(0, v - dt)); },
  draw(s, g, api) {
    clear(g, '#14082e');
    s.b.forEach((v, i) => {
      const x = 184 + (i % 4) * 108, y = 34 + (i / 4 | 0) * 108, k = s.pop[i] * 60;
      g.fillStyle = v ? `hsl(${(Math.log2(v) * 34 + 180) % 360} 80% 52%)` : '#2a1b4d';
      g.beginPath(); g.roundRect(x + k, y + k, 100 - k * 2, 100 - k * 2, 14); g.fill();
      if (v) api.text(String(v), x + 50, y + 52, v > 999 ? 28 : 36, '#08040f', 'center');
    });
    api.text(`Score ${s.score}`, 14, 20);
  },
});
