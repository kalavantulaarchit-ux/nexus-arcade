import { arcade, W, H, clear, circle } from './arcade.js';
import { makeMaze, move, render, cast, solid } from './raycast.js';

const SIZE = 17;
function far(s, min) {
  let x, y;
  do { x = (Math.random() * SIZE | 0) + 0.5; y = (Math.random() * SIZE | 0) + 0.5; } while (solid(s.map, x, y) || Math.hypot(x - 1.5, y - 1.5) < min);
  return { x, y };
}
// Next step towards the player, by breadth-first search from the player's cell.
function step(map, from, to) {
  const start = [to.x | 0, to.y | 0], seen = new Map([[start.join(), null]]), queue = [start];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === (from.x | 0) && y === (from.y | 0)) return seen.get(x + ',' + y) || [to.x, to.y];
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]])
      if (!solid(map, nx, ny) && !seen.has(nx + ',' + ny)) { seen.set(nx + ',' + ny, [x + 0.5, y + 0.5]); queue.push([nx, ny]); }
  }
  return [from.x, from.y];
}
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'ArrowLeft'], ['▲', 'KeyW'], ['▼', 'KeyS'], ['▶', 'ArrowRight']],
  init() {
    const s = { map: makeMaze(SIZE, 14), p: { x: 1.5, y: 1.5, a: 0.5 }, t: 0, got: 0, beat: 0 };
    s.keys = Array.from({ length: 5 }, () => far(s, 5));
    s.ghost = far(s, 12);
    return s;
  },
  click(s, x, y, b, api) { api.canvas.requestPointerLock?.()?.catch?.(() => {}); },
  update(s, dt, api) {
    s.t += dt;
    s.p.a += ((api.held('ArrowRight') ? 1 : 0) - (api.held('ArrowLeft') ? 1 : 0)) * 2.4 * dt;
    const f = (api.held('KeyW', 'ArrowUp') ? 1 : 0) - (api.held('KeyS', 'ArrowDown') ? 1 : 0), r = (api.held('KeyD') ? 1 : 0) - (api.held('KeyA') ? 1 : 0);
    const c = Math.cos(s.p.a), n = Math.sin(s.p.a);
    move(s.map, s.p, (c * f - n * r) * 2.3 * dt, (n * f + c * r) * 2.3 * dt);
    for (let i = s.keys.length - 1; i >= 0; i--) if (Math.hypot(s.keys[i].x - s.p.x, s.keys[i].y - s.p.y) < 0.5) { s.keys.splice(i, 1); s.got++; api.sfx('pickup'); }
    const dist = Math.hypot(s.ghost.x - s.p.x, s.ghost.y - s.p.y);
    if (s.t > 6) {
      const [tx, ty] = step(s.map, s.ghost, s.p), dx = tx - s.ghost.x, dy = ty - s.ghost.y, d = Math.hypot(dx, dy) || 1;
      const speed = (0.8 + s.got * 0.22) * dt;
      s.ghost.x += dx / d * Math.min(speed, d); s.ghost.y += dy / d * Math.min(speed, d);
    }
    if ((s.beat -= dt) <= 0) { s.beat = Math.max(0.3, dist / 7); if (dist < 9) api.sfx('land', Math.min(0.9, 2 / dist)); }
    if (dist < 0.45 && s.t > 6) api.end(s.got * 200, false, 'It found you');
    else if (s.got === 5) api.end(1000 + Math.max(0, 1500 - s.t * 8), true, 'You escaped');
  },
  draw(s, g, api) {
    clear(g, '#020103');
    const flicker = 1 + Math.sin(s.t * 13) * 0.05 + (Math.random() < 0.02 ? -0.4 : 0);
    const sprites = s.keys.map(k => ({ x: k.x, y: k.y, draw(g, x, y, size) {
      const yy = y + size * 0.15 + Math.sin(s.t * 3 + k.x) * size * 0.04;
      circle(g, x, yy, size * 0.07, '#ffd33d'); g.fillStyle = '#ffd33d'; g.fillRect(x - size * 0.012, yy, size * 0.024, size * 0.18);
    } }));
    sprites.push({ x: s.ghost.x, y: s.ghost.y, draw(g, x, y, size) {
      g.fillStyle = '#0b0207'; g.beginPath(); g.ellipse(x, y + size * 0.08, size * 0.18, size * 0.42, 0, 0, 7); g.fill();
      circle(g, x - size * 0.06, y - size * 0.16, size * 0.025, '#ff1f3d'); circle(g, x + size * 0.06, y - size * 0.16, size * 0.025, '#ff1f3d');
    } });
    render(g, s.map, s.p, sprites, (d, side) => `hsl(350 ${side ? 18 : 24}% ${Math.max(1, (34 - d * 6.5) * flicker)}%)`);
    const grad = g.createRadialGradient(W / 2, H / 2, 80, W / 2, H / 2, 430);
    grad.addColorStop(0, '#0000'); grad.addColorStop(1, '#000e');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    api.text(`Keys ${s.got}/5`, 14, 20);
    if (s.t < 6) api.text('Find five keys. It wakes soon.', W / 2, H - 40, 20, '#c88', 'center');
  },
});
