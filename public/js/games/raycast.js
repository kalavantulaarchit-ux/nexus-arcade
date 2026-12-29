// Grid raycaster shared by the first-person games.
import { W, H } from './arcade.js';

export function makeMaze(size, loops) {
  const map = Array.from({ length: size }, () => Array(size).fill(1));
  const stack = [[1, 1]];
  map[1][1] = 0;
  while (stack.length) {
    const [x, y] = stack.at(-1);
    const next = [[2, 0], [-2, 0], [0, 2], [0, -2]].map(([dx, dy]) => [x + dx, y + dy, x + dx / 2, y + dy / 2])
      .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < size - 1 && ny < size - 1 && map[ny][nx]);
    if (!next.length) { stack.pop(); continue; }
    const [nx, ny, mx, my] = next[Math.random() * next.length | 0];
    map[my][mx] = map[ny][nx] = 0;
    stack.push([nx, ny]);
  }
  for (let i = 0; i < loops; i++) map[1 + Math.random() * (size - 2) | 0][1 + Math.random() * (size - 2) | 0] = 0;
  return map;
}
export const solid = (map, x, y) => map[y | 0]?.[x | 0] !== 0;
export function move(map, o, dx, dy, r = 0.22) {
  if (!solid(map, o.x + dx + Math.sign(dx) * r, o.y)) o.x += dx;
  if (!solid(map, o.x, o.y + dy + Math.sign(dy) * r)) o.y += dy;
}
export function cast(map, x, y, a) {
  const dx = Math.cos(a), dy = Math.sin(a);
  let mx = x | 0, my = y | 0, side = 0;
  const sx = Math.sign(dx) || 1, sy = Math.sign(dy) || 1;
  const tx = Math.abs(1 / (dx || 1e-9)), ty = Math.abs(1 / (dy || 1e-9));
  let nx = (dx < 0 ? x - mx : mx + 1 - x) * tx, ny = (dy < 0 ? y - my : my + 1 - y) * ty, t = 0;
  for (let i = 0; i < 64; i++) {
    if (nx < ny) { t = nx; nx += tx; mx += sx; side = 0; }
    else { t = ny; ny += ty; my += sy; side = 1; }
    if (map[my]?.[mx] !== 0) break;
  }
  return { t, side };
}
export const FOV = 1.1;
const COL = 2;
// Draws walls then sprites; returns where each sprite landed on screen.
export function render(g, map, p, sprites, shade) {
  const zbuf = [];
  for (let i = 0; i < W / COL; i++) {
    const a = p.a - FOV / 2 + (i + 0.5) / (W / COL) * FOV;
    const { t, side } = cast(map, p.x, p.y, a);
    const d = t * Math.cos(a - p.a);
    zbuf[i] = d;
    const h = Math.min(H * 2, H / d);
    g.fillStyle = shade(d, side);
    g.fillRect(i * COL, (H - h) / 2, COL, h);
  }
  const placed = [];
  for (const s of sprites.map(s => ({ s, d: Math.hypot(s.x - p.x, s.y - p.y) })).sort((a, b) => b.d - a.d)) {
    let a = Math.atan2(s.s.y - p.y, s.s.x - p.x) - p.a;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    if (Math.abs(a) > FOV / 2 + 0.3) continue;
    const depth = s.d * Math.cos(a), size = H / depth, x = (a / FOV + 0.5) * W;
    if (depth < 0.2 || depth > (zbuf[Math.max(0, Math.min(zbuf.length - 1, x / COL | 0))] ?? 0)) continue;
    s.s.draw(g, x, H / 2, size, depth);
    placed.push({ sprite: s.s, x, size, depth });
  }
  return placed;
}
