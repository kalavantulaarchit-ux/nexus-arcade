import { arcade, W, H, rand, clear, circle } from './arcade.js';

const wrap = (o) => { o.x = (o.x + W) % W; o.y = (o.y + H) % H; };
const rock = (x, y, r) => ({ x, y, r, vx: rand(-80, 80), vy: rand(-80, 80), a: rand(0, 6), shape: Array.from({ length: 10 }, () => rand(0.75, 1.1)) });
function wave(s) { s.wave++; for (let i = 0; i < 2 + s.wave; i++) s.rocks.push(rock(Math.random() < 0.5 ? rand(0, 150) : rand(650, 800), rand(0, H), 44)); }
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['⟲', 'ArrowLeft'], ['Thrust', 'ArrowUp'], ['⟳', 'ArrowRight'], ['Fire', 'Space']],
  init() { const s = { x: 400, y: 250, vx: 0, vy: 0, a: -Math.PI / 2, rocks: [], shots: [], cool: 0, lives: 3, score: 0, wave: 0, safe: 2 }; wave(s); return s; },
  click(s, x, y, b, api) { s.a = Math.atan2(y - s.y, x - s.x); fire(s, api); },
  update(s, dt, api) {
    s.a += ((api.held('ArrowRight', 'KeyD') ? 1 : 0) - (api.held('ArrowLeft', 'KeyA') ? 1 : 0)) * 4 * dt;
    if (api.held('ArrowUp', 'KeyW')) { s.vx += Math.cos(s.a) * 300 * dt; s.vy += Math.sin(s.a) * 300 * dt; }
    s.vx *= 0.995; s.vy *= 0.995; s.x += s.vx * dt; s.y += s.vy * dt; wrap(s);
    s.cool -= dt; s.safe -= dt;
    if (api.held('Space')) fire(s, api);
    for (const r of s.rocks) { r.x += r.vx * dt; r.y += r.vy * dt; r.a += dt * 0.5; wrap(r); }
    for (const b of s.shots) { b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt; wrap(b); }
    for (let i = s.rocks.length - 1; i >= 0; i--) {
      const r = s.rocks[i], hit = s.shots.find(b => b.life > 0 && Math.hypot(b.x - r.x, b.y - r.y) < r.r);
      if (hit) {
        hit.life = 0; s.rocks.splice(i, 1); s.score += r.r > 30 ? 20 : r.r > 18 ? 50 : 100; api.sfx('boom', 0.3);
        if (r.r > 18) s.rocks.push(rock(r.x, r.y, r.r * 0.6), rock(r.x, r.y, r.r * 0.6));
      } else if (s.safe <= 0 && Math.hypot(s.x - r.x, s.y - r.y) < r.r + 9) {
        s.lives--; s.safe = 2.5; Object.assign(s, { x: 400, y: 250, vx: 0, vy: 0 }); api.sfx('hurt');
      }
    }
    s.shots = s.shots.filter(b => b.life > 0);
    if (s.lives <= 0) api.end(s.score, s.wave > 4, `Reached wave ${s.wave}`);
    else if (!s.rocks.length) { wave(s); s.safe = 2; api.sfx('pickup'); }
  },
  draw(s, g, api) {
    clear(g, '#070a1c');
    for (let i = 0; i < 80; i++) circle(g, (i * 151) % W, (i * 89) % H, 1, '#fff6');
    for (const r of s.rocks) { g.beginPath(); r.shape.forEach((k, i) => { const a = r.a + i / 10 * Math.PI * 2; g[i ? 'lineTo' : 'moveTo'](r.x + Math.cos(a) * r.r * k, r.y + Math.sin(a) * r.r * k); }); g.closePath(); g.fillStyle = '#2a3050'; g.fill(); g.strokeStyle = '#8ecaff'; g.lineWidth = 2; g.stroke(); }
    for (const b of s.shots) circle(g, b.x, b.y, 3, '#ffd33d');
    if (s.safe <= 0 || Math.floor(s.safe * 8) % 2) {
      g.save(); g.translate(s.x, s.y); g.rotate(s.a);
      if (api.held('ArrowUp', 'KeyW')) circle(g, -13, 0, 4 + Math.random() * 4, '#ff7a18');
      g.fillStyle = '#0ff0c8'; g.beginPath(); g.moveTo(16, 0); g.lineTo(-11, -10); g.lineTo(-6, 0); g.lineTo(-11, 10); g.fill(); g.restore();
    }
    api.text(`Score ${s.score}   Lives ${Math.max(0, s.lives)}   Wave ${s.wave}`, 14, 20);
  },
});
function fire(s, api) {
  if (s.cool > 0) return;
  s.cool = 0.22;
  s.shots.push({ x: s.x + Math.cos(s.a) * 16, y: s.y + Math.sin(s.a) * 16, vx: Math.cos(s.a) * 520, vy: Math.sin(s.a) * 520, life: 1 });
  api.sfx('pistol', 0.25);
}
