import { arcade, W, H, rand, clear, circle } from './arcade.js';

const GOAL = 30;
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'ArrowLeft'], ['▶', 'ArrowRight'], ['Jump', 'Space']],
  init() {
    const plats = [{ x: 0, y: 400, w: 360 }], shards = [], foes = [];
    let x = 360, y = 400;
    for (let i = 1; i <= GOAL; i++) {
      x += rand(60, 140); y = Math.max(220, Math.min(430, y + rand(-70, 80)));
      const w = i === GOAL ? 300 : rand(130, 260);
      plats.push({ x, y, w });
      if (i < GOAL) shards.push({ x: x + w / 2, y: y - rand(40, 100) });
      if (i % 3 === 0 && i < GOAL && w > 170) foes.push({ x: x + w / 2, y, min: x + 20, max: x + w - 20, v: 60 });
      x += w;
    }
    return { plats, shards, foes, p: { x: 80, y: 400, vx: 0, vy: 0, on: true }, lives: 3, score: 0, cam: 0, safe: plats[0], coyote: 0, buffer: 0, t: 0 };
  },
  press(s, code) { if (['Space', 'ArrowUp', 'KeyW'].includes(code)) s.buffer = 0.12; },
  update(s, dt, api) {
    const p = s.p;
    s.t += dt; s.buffer -= dt; s.coyote -= dt;
    p.vx = ((api.held('ArrowRight', 'KeyD') ? 1 : 0) - (api.held('ArrowLeft', 'KeyA') ? 1 : 0)) * 280;
    if (s.buffer > 0 && s.coyote > 0) { p.vy = -620; s.buffer = s.coyote = 0; p.on = false; api.sfx('jump'); }
    if (!api.held('Space', 'ArrowUp', 'KeyW') && p.vy < -250) p.vy = -250;   // short hop on tap
    const oy = p.y;
    p.vy += 1600 * dt; p.x = Math.max(0, p.x + p.vx * dt); p.y += p.vy * dt; p.on = false;
    for (const q of s.plats) if (p.vy >= 0 && oy <= q.y + 1 && p.y >= q.y && p.x > q.x - 12 && p.x < q.x + q.w + 12) { p.y = q.y; p.vy = 0; p.on = true; s.coyote = 0.1; s.safe = q; }
    for (let i = s.shards.length - 1; i >= 0; i--) if (Math.hypot(s.shards[i].x - p.x, s.shards[i].y - (p.y - 18)) < 30) { s.shards.splice(i, 1); s.score += 100; api.sfx('point'); }
    const hurt = () => { s.lives--; api.sfx('hurt'); Object.assign(p, { x: s.safe.x + 30, y: s.safe.y, vx: 0, vy: 0 }); };
    for (let i = s.foes.length - 1; i >= 0; i--) {
      const f = s.foes[i];
      f.x += f.v * dt; if (f.x < f.min || f.x > f.max) f.v *= -1;
      if (Math.abs(f.x - p.x) < 28 && p.y > f.y - 30 && p.y - 36 < f.y) {
        if (p.vy > 0 && p.y < f.y - 6) { s.foes.splice(i, 1); p.vy = -450; s.score += 150; api.sfx('hit'); }
        else { s.foes.splice(i, 1); hurt(); }
      }
    }
    if (p.y > 640) hurt();
    s.cam = Math.max(0, p.x - 280);
    const end = s.plats.at(-1);
    if (s.lives <= 0) api.end(s.score, false, 'Out of lives');
    else if (p.on && s.safe === end && p.x > end.x + end.w - 90) api.end(s.score + s.lives * 500, true, 'Gate reached');
  },
  draw(s, g, api) {
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#141040'); sky.addColorStop(1, '#3a2a70'); clear(g, sky);
    for (let i = 0; i < 60; i++) circle(g, ((i * 137 - s.cam * 0.15) % W + W) % W, (i * 71) % 300, i % 3 ? 1 : 2, '#fff8');
    for (let i = 0; i < 9; i++) { const x = ((i * 190 - s.cam * 0.4) % 1300 + 1300) % 1300 - 200; g.fillStyle = '#221c55'; g.beginPath(); g.moveTo(x, H); g.lineTo(x + 130, 280 + (i % 3) * 40); g.lineTo(x + 260, H); g.fill(); }
    g.save(); g.translate(-s.cam, 0);
    for (const q of s.plats) { g.fillStyle = '#4a3f7a'; g.fillRect(q.x, q.y, q.w, 26); g.fillStyle = '#37e1ff'; g.fillRect(q.x, q.y, q.w, 6); g.fillStyle = '#2a2350'; g.fillRect(q.x + 12, q.y + 26, q.w - 24, 20); }
    for (const c of s.shards) { g.save(); g.translate(c.x, c.y + Math.sin(s.t * 4 + c.x) * 4); g.rotate(s.t * 2); g.fillStyle = '#ffd33d'; g.fillRect(-8, -8, 16, 16); g.restore(); }
    for (const f of s.foes) { circle(g, f.x, f.y - 13, 15, '#ff2bb4'); circle(g, f.x + Math.sign(f.v) * 6, f.y - 17, 4, '#fff'); }
    const end = s.plats.at(-1); g.strokeStyle = '#0ff0c8'; g.lineWidth = 8; g.strokeRect(end.x + end.w - 80, end.y - 90, 50, 90);
    const p = s.p, leg = p.on && p.vx ? Math.sin(s.t * 18) * 6 : 0;
    g.fillStyle = '#222a44'; g.fillRect(p.x - 10 + leg, p.y - 12, 8, 12); g.fillRect(p.x + 2 - leg, p.y - 12, 8, 12);
    g.fillStyle = '#0ff0c8'; g.fillRect(p.x - 12, p.y - 34, 24, 24);
    g.fillStyle = '#062a2a'; g.fillRect(p.x - 6 + Math.sign(p.vx) * 4, p.y - 29, 14, 7);
    g.restore();
    api.text(`Score ${s.score}   Lives ${s.lives}`, 14, 20);
  },
});
