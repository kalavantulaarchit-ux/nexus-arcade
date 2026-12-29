import { arcade, W, H, clear, circle } from './arcade.js';

const N = 5;
const flip = (b, x, y) => { for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (x + dx >= 0 && x + dx < N && y + dy >= 0 && y + dy < N) b[(y + dy) * N + x + dx] ^= 1; };
function puzzle(level) {
  const b = Array(N * N).fill(0);
  do { for (const i of [...Array(N * N).keys()].sort(() => Math.random() - 0.5).slice(0, 2 + level * 2)) flip(b, i % N, i / N | 0); } while (!b.includes(1));
  return b;
}
export default (stage, ctx) => arcade(stage, ctx, {
  init: () => ({ level: 1, b: puzzle(1), moves: 0, t: 0, score: 0 }),
  click(s, px, py, button, api) {
    const x = Math.floor((px - 200) / 80), y = Math.floor((py - 70) / 80);
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    flip(s.b, x, y); s.moves++; api.sfx('point');
    if (s.b.includes(1)) return;
    s.score += Math.max(100, 600 - s.moves * 20);
    if (s.level === 5) return api.end(s.score, true, 'All five circuits broken');
    s.level++; s.moves = 0; s.b = puzzle(s.level); api.sfx('pickup');
  },
  press(s, code, api) { if (code === 'Escape') api.end(s.score, false, `Stopped at level ${s.level}`); },
  update(s, dt) { s.t += dt; },
  draw(s, g, api) {
    clear(g, '#03191f');
    s.b.forEach((on, i) => {
      const x = 240 + (i % N) * 80, y = 110 + (i / N | 0) * 80;
      circle(g, x, y, 34, on ? '#00f5d4' : '#12333c');
      circle(g, x, y, on ? 14 + Math.sin(s.t * 5 + i) * 3 : 8, on ? '#eafffb' : '#24515c');
    });
    api.text(`Level ${s.level}/5   Taps ${s.moves}   Score ${s.score}`, 14, 20);
    api.text('Turn every node off. Esc gives up and saves your score.', W / 2, H - 16, 15, '#8ac', 'center');
  },
});
