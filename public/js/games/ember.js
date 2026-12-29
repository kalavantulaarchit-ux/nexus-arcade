import { arcade, W, H, rand, clear, circle } from './arcade.js';

const DAY = 30, NIGHT = 24, NIGHTS = 3, FIRE = { x: 400, y: 250 };
const tree = () => { let x, y; do { x = rand(30, W - 30); y = rand(60, H - 30); } while (Math.hypot(x - FIRE.x, y - FIRE.y) < 120); return { x, y, hp: 3 }; };
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'KeyA'], ['▲', 'KeyW'], ['▼', 'KeyS'], ['▶', 'KeyD'], ['Chop', 'Space'], ['Feed', 'KeyE']],
  init: () => ({ p: { x: 400, y: 310, a: 0 }, hp: 100, wood: 3, fuel: 70, t: 0, night: 0, trees: Array.from({ length: 22 }, tree), wolves: [], swing: 0, kills: 0, spawn: 0 }),
  press(s, code, api) {
    if (code === 'KeyE' && s.wood > 0 && Math.hypot(s.p.x - FIRE.x, s.p.y - FIRE.y) < 70) { s.wood--; s.fuel = Math.min(100, s.fuel + 14); api.sfx('heal'); }
    if (code !== 'Space' || s.swing > 0) return;
    s.swing = 0.3; api.sfx('pickaxe');
    const wolf = s.wolves.find(w => Math.hypot(w.x - s.p.x, w.y - s.p.y) < 55);
    if (wolf) { api.sfx('hit'); if (--wolf.hp <= 0) { s.wolves.splice(s.wolves.indexOf(wolf), 1); s.kills++; } return; }
    const t = s.trees.find(t => Math.hypot(t.x - s.p.x, t.y - s.p.y) < 45);
    if (t) { s.wood += 1; api.sfx('point'); if (--t.hp <= 0) { s.trees.splice(s.trees.indexOf(t), 1); s.trees.push(tree()); } }
  },
  click(s, x, y, b, api) { this.press(s, Math.hypot(x - FIRE.x, y - FIRE.y) < 50 ? 'KeyE' : 'Space', api); },
  update(s, dt, api) {
    const p = s.p;
    s.t += dt; s.swing -= dt;
    const cycle = s.t % (DAY + NIGHT), isNight = cycle > DAY, night = Math.floor(s.t / (DAY + NIGHT));
    const dx = (api.held('KeyD', 'ArrowRight') ? 1 : 0) - (api.held('KeyA', 'ArrowLeft') ? 1 : 0), dy = (api.held('KeyS', 'ArrowDown') ? 1 : 0) - (api.held('KeyW', 'ArrowUp') ? 1 : 0);
    const l = Math.hypot(dx, dy) || 1;
    p.x = Math.max(12, Math.min(W - 12, p.x + dx / l * 170 * dt)); p.y = Math.max(40, Math.min(H - 12, p.y + dy / l * 170 * dt));
    s.fuel = Math.max(0, s.fuel - (isNight ? 2.4 : 0.8) * dt);
    if (isNight && (s.spawn -= dt) <= 0) {
      s.spawn = Math.max(1.2, 4 - night);
      s.wolves.push({ x: Math.random() < 0.5 ? -20 : W + 20, y: rand(0, H), hp: 2, bite: 0 });
    }
    const light = 60 + s.fuel * 1.3;
    for (let i = s.wolves.length - 1; i >= 0; i--) {
      const w = s.wolves[i], d = Math.hypot(p.x - w.x, p.y - w.y) || 1;
      if (!isNight) { s.wolves.splice(i, 1); continue; }
      const safe = Math.hypot(w.x - FIRE.x, w.y - FIRE.y) < light * 0.55;
      const [tx, ty, dir] = safe ? [FIRE.x, FIRE.y, -1] : [p.x, p.y, 1];
      const td = Math.hypot(tx - w.x, ty - w.y) || 1;
      w.x += (tx - w.x) / td * dir * 85 * dt; w.y += (ty - w.y) / td * dir * 85 * dt;
      w.bite -= dt;
      if (d < 24 && w.bite <= 0) { w.bite = 1; s.hp -= 12; api.sfx('hurt'); }
    }
    if (s.fuel <= 0 && isNight) s.hp -= 9 * dt;
    else if (!isNight) s.hp = Math.min(100, s.hp + 2 * dt);
    if (night !== s.night) { s.night = night; api.sfx('beep'); }
    const score = s.t * 8 + s.kills * 100;
    if (s.hp <= 0) api.end(score, false, `Survived ${night} night(s)`);
    else if (night >= NIGHTS) api.end(score + 1000, true, 'Dawn of day four');
  },
  draw(s, g, api) {
    clear(g, '#1d3a26');
    for (const t of s.trees) { g.fillStyle = '#5a3a20'; g.fillRect(t.x - 4, t.y - 4, 8, 18); circle(g, t.x, t.y - 10, 18, '#2f7a3f'); circle(g, t.x - 6, t.y - 15, 9, '#3f9a4f'); }
    const flame = 8 + s.fuel * 0.16 + Math.sin(s.t * 14) * 2;
    for (let i = 0; i < 7; i++) circle(g, FIRE.x + Math.cos(i) * 20, FIRE.y + Math.sin(i * 0.9) * 14 + 6, 6, '#666c7a');
    if (s.fuel > 0) { circle(g, FIRE.x, FIRE.y, flame, '#ff6a18'); circle(g, FIRE.x, FIRE.y - 3, flame * 0.55, '#ffd33d'); }
    for (const w of s.wolves) { circle(g, w.x, w.y, 13, '#4a4f5e'); circle(g, w.x - 4, w.y - 4, 2.5, '#ff3355'); circle(g, w.x + 4, w.y - 4, 2.5, '#ff3355'); }
    const p = s.p;
    circle(g, p.x, p.y, 12, '#0ff0c8'); circle(g, p.x, p.y - 12, 7, '#f0b890');
    if (s.swing > 0) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, 28, s.swing * 14, s.swing * 14 + 2); g.stroke(); }
    const cycle = s.t % (DAY + NIGHT), dark = cycle > DAY ? Math.min(0.92, (cycle - DAY) / 3) : Math.max(0, 1 - cycle / 3) * (s.night ? 0.92 : 0);
    if (dark) {
      const r = 60 + s.fuel * 1.3 + Math.sin(s.t * 11) * 4, grad = g.createRadialGradient(FIRE.x, FIRE.y, r * 0.4, FIRE.x, FIRE.y, r * 1.5);
      grad.addColorStop(0, 'rgba(3,5,16,0)'); grad.addColorStop(1, `rgba(3,5,16,${dark})`);
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
    }
    api.text(`HP ${Math.max(0, s.hp | 0)}   Wood ${s.wood}   Fire ${s.fuel | 0}%   ${cycle > DAY ? 'Night' : 'Day'} ${s.night + 1}/${NIGHTS}   ${Math.ceil(cycle > DAY ? DAY + NIGHT - cycle : DAY - cycle)}s`, 14, 20);
    if (s.t < 8) api.text('Chop trees (Space), feed the fire (E), survive three nights.', W / 2, H - 20, 16, '#fff', 'center');
  },
});
