import { arcade, W, H, rand, clear, circle } from './arcade.js';
import { makeMaze, move, render, cast, solid } from './raycast.js';

function spawnWave(s) {
  s.wave++;
  for (let i = 0; i < 2 + s.wave; i++) {
    let x, y;
    do { x = (rand(1, 14) | 0) + 0.5; y = (rand(1, 14) | 0) + 0.5; } while (solid(s.map, x, y) || Math.hypot(x - s.p.x, y - s.p.y) < 5);
    s.drones.push({ x, y, hp: 2 + (s.wave > 2), cool: rand(1.5, 3), flash: 0 });
  }
}
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'ArrowLeft'], ['▲', 'KeyW'], ['▼', 'KeyS'], ['▶', 'ArrowRight'], ['Fire', 'Space'], ['Reload', 'KeyR']],
  init() {
    const s = { map: makeMaze(15, 45), p: { x: 1.5, y: 1.5, a: 0.6 }, hp: 100, ammo: 12, reload: 0, cool: 0, score: 0, wave: 0, drones: [], hurt: 0, flash: 0, t: 0 };
    spawnWave(s);
    return s;
  },
  press(s, code, api) {
    if (code === 'Space' || code === 'Fire') shoot(s, api);
    if (code === 'KeyR' && s.ammo < 12 && !s.reload) { s.reload = 1.1; api.sfx('reload'); }
  },
  click(s, x, y, b, api) {
    api.canvas.requestPointerLock?.()?.catch?.(() => {});
    shoot(s, api);
  },
  move() {},
  update(s, dt, api) {
    s.t += dt;
    s.cool -= dt; s.hurt -= dt; s.flash -= dt;
    if (s.reload && (s.reload -= dt) <= 0) { s.reload = 0; s.ammo = 12; }
    const turn = (api.held('ArrowRight') ? 1 : 0) - (api.held('ArrowLeft') ? 1 : 0);
    s.p.a += turn * 2.6 * dt;
    const f = (api.held('KeyW', 'ArrowUp') ? 1 : 0) - (api.held('KeyS', 'ArrowDown') ? 1 : 0), r = (api.held('KeyD') ? 1 : 0) - (api.held('KeyA') ? 1 : 0);
    const c = Math.cos(s.p.a), n = Math.sin(s.p.a);
    move(s.map, s.p, (c * f - n * r) * 2.8 * dt, (n * f + c * r) * 2.8 * dt);
    for (const d of s.drones) {
      d.flash -= dt;
      const dx = s.p.x - d.x, dy = s.p.y - d.y, dist = Math.hypot(dx, dy);
      const sees = cast(s.map, d.x, d.y, Math.atan2(dy, dx)).t > dist;
      if (dist > 1.6) move(s.map, d, dx / dist * dt * (sees ? 1.1 : 0.6) + Math.sin(s.t + d.hp) * dt * 0.4, dy / dist * dt * (sees ? 1.1 : 0.6) + Math.cos(s.t) * dt * 0.4);
      if (sees && (d.cool -= dt) <= 0) {
        d.cool = rand(1.6, 3);
        if (Math.random() < 0.7) { s.hp -= 7; s.hurt = 0.3; api.sfx('hurt'); }
      }
    }
    if (s.hp <= 0) api.end(s.score, false, `Reached wave ${s.wave}`);
    else if (!s.drones.length) {
      if (s.wave >= 6) api.end(s.score + s.hp * 5, true, 'All six waves cleared');
      else { s.hp = Math.min(100, s.hp + 25); spawnWave(s); api.sfx('beep'); }
    }
  },
  draw(s, g, api) {
    clear(g, '#120a24');
    g.fillStyle = '#10151f'; g.fillRect(0, H / 2, W, H / 2);
    const sprites = s.drones.map(d => ({ x: d.x, y: d.y, ref: d, draw(g, x, y, size) {
      const bob = Math.sin(s.t * 5 + d.x) * size * 0.04;
      circle(g, x, y + bob, size * 0.2, d.flash > 0 ? '#fff' : '#ff2bb4');
      circle(g, x, y + bob, size * 0.09, '#0ff0c8');
      g.fillStyle = '#8a5cff'; g.fillRect(x - size * 0.34, y + bob - size * 0.02, size * 0.68, size * 0.04);
    } }));
    s.seen = render(g, s.map, s.p, sprites, (d, side) => `hsl(${side ? 255 : 190} 70% ${Math.max(4, 48 - d * 6)}%)`);
    g.fillStyle = '#2a3040'; g.fillRect(W / 2 - 24, H - 100 + (s.cool > 0 ? 14 : 0), 48, 100);
    g.fillStyle = '#0ff0c8'; g.fillRect(W / 2 - 5, H - 108 + (s.cool > 0 ? 14 : 0), 10, 40);
    if (s.flash > 0) circle(g, W / 2, H - 116, 26, '#ffd33d');
    api.text('+', W / 2, H / 2, 28, '#fff', 'center');
    if (s.hurt > 0) { g.fillStyle = `rgba(255,20,60,${s.hurt})`; g.fillRect(0, 0, W, H); }
    api.text(`HP ${Math.max(0, s.hp)}   Ammo ${s.reload ? '…' : s.ammo}   Wave ${s.wave}/6   Score ${s.score}`, 14, 20);
  },
});
function shoot(s, api) {
  if (s.cool > 0 || s.reload) return;
  if (!s.ammo) { s.reload = 1.1; return api.sfx('reload'); }
  s.ammo--; s.cool = 0.2; s.flash = 0.06;
  api.sfx('rifle');
  // Nearest visible drone under the crosshair.
  const hit = (s.seen || []).filter(v => Math.abs(v.x - W / 2) < v.size * 0.3).sort((a, b) => a.depth - b.depth)[0];
  if (!hit) return;
  const d = hit.sprite.ref;
  d.flash = 0.12; api.sfx('hit');
  if (--d.hp <= 0) { s.drones.splice(s.drones.indexOf(d), 1); s.score += 100; api.sfx('boom', 0.4); }
}
document.addEventListener('mousemove', (e) => {
  const s = window.__game;
  if (s?.drones && document.pointerLockElement?.classList.contains('game')) s.p.a += e.movementX * 0.0025;
});
