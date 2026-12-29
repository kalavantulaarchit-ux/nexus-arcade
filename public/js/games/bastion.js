import { arcade, W, H, clear, circle } from './arcade.js';

const C = 50, COLS = 16, ROWS = 10, WAVES = 8;
const ROUTE = [[-1, 2], [3, 2], [3, 7], [7, 7], [7, 3], [11, 3], [11, 8], [14, 8], [14, 4], [16, 4]].map(([x, y]) => [x * C + C / 2, y * C + C / 2]);
const PATH = new Set();
for (let i = 1; i < ROUTE.length; i++) {
  const [ax, ay] = ROUTE[i - 1], [bx, by] = ROUTE[i], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / C;
  for (let k = 0; k <= n; k++) PATH.add(`${Math.floor((ax + (bx - ax) * k / n) / C)},${Math.floor((ay + (by - ay) * k / n) / C)}`);
}
const TYPES = [
  { name: 'Pulse', cost: 50, dmg: 14, rate: 0.45, range: 125, color: '#0ff0c8' },
  { name: 'Frost', cost: 70, dmg: 6, rate: 0.7, range: 110, color: '#4d9dff', slow: 1.4 },
  { name: 'Mortar', cost: 110, dmg: 40, rate: 1.5, range: 165, color: '#ff8a2b', splash: 60 },
];
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['Pulse', 'Digit1'], ['Frost', 'Digit2'], ['Mortar', 'Digit3'], ['Next wave', 'Space']],
  init: () => ({ gold: 160, lives: 15, wave: 0, queue: 0, spawn: 0, foes: [], towers: new Map(), shots: [], pick: 0, score: 0, rest: 12, hover: null, t: 0 }),
  press(s, code) {
    if (/^Digit[123]$/.test(code)) s.pick = +code[5] - 1;
    if (code === 'Space' && !s.queue) s.rest = Math.min(s.rest, 0.01);
  },
  move(s, x, y) { s.hover = [x / C | 0, y / C | 0]; },
  click(s, x, y, b, api) {
    if (y > H - 34 && x < 390) { s.pick = Math.min(2, x / 130 | 0); return; }
    if (y > H - 34 && x > W - 160) return this.press(s, 'Space');
    const cx = x / C | 0, cy = y / C | 0, key = `${cx},${cy}`, t = s.towers.get(key);
    if (t) {
      const cost = TYPES[t.type].cost * t.level;
      if (t.level < 3 && s.gold >= cost) { s.gold -= cost; t.level++; api.sfx('build'); }
    } else if (!PATH.has(key) && s.gold >= TYPES[s.pick].cost) {
      s.gold -= TYPES[s.pick].cost;
      s.towers.set(key, { x: cx * C + C / 2, y: cy * C + C / 2, type: s.pick, level: 1, cool: 0 });
      api.sfx('build');
    }
  },
  update(s, dt, api) {
    s.t += dt;
    if (!s.queue && !s.foes.length) {
      if (s.wave >= WAVES) return api.end(s.score + s.lives * 100, true, 'The line held');
      if ((s.rest -= dt) <= 0) { s.wave++; s.queue = 6 + s.wave * 2; s.rest = 8; api.sfx('warn', 0.3); }
    }
    if (s.queue && (s.spawn -= dt) <= 0) {
      s.queue--; s.spawn = 0.7;
      const boss = s.wave % 4 === 0 && s.queue === 0, hp = (30 + s.wave * s.wave * 7) * (boss ? 7 : 1);
      s.foes.push({ x: ROUTE[0][0], y: ROUTE[0][1], leg: 1, hp, max: hp, slow: 0, boss, dist: 0 });
    }
    for (let i = s.foes.length - 1; i >= 0; i--) {
      const f = s.foes[i], [tx, ty] = ROUTE[f.leg], d = Math.hypot(tx - f.x, ty - f.y);
      const v = (f.boss ? 40 : 60 + s.wave * 3) * (f.slow > 0 ? 0.45 : 1) * dt;
      f.slow -= dt; f.dist += v;
      if (d <= v) { f.x = tx; f.y = ty; if (++f.leg >= ROUTE.length) { s.foes.splice(i, 1); s.lives -= f.boss ? 5 : 1; api.sfx('hurt'); } }
      else { f.x += (tx - f.x) / d * v; f.y += (ty - f.y) / d * v; }
    }
    for (const t of s.towers.values()) {
      const k = TYPES[t.type];
      if ((t.cool -= dt) > 0) continue;
      const target = s.foes.filter(f => Math.hypot(f.x - t.x, f.y - t.y) < k.range + t.level * 10).sort((a, b) => b.dist - a.dist)[0];
      if (!target) continue;
      t.cool = k.rate;
      s.shots.push({ a: [t.x, t.y], b: [target.x, target.y], life: 0.1, color: k.color, splash: k.splash });
      for (const f of k.splash ? s.foes.filter(f => Math.hypot(f.x - target.x, f.y - target.y) < k.splash) : [target]) { f.hp -= k.dmg * t.level; if (k.slow) f.slow = k.slow; }
      api.sfx(k.splash ? 'boom' : 'pistol', 0.12);
    }
    for (let i = s.foes.length - 1; i >= 0; i--) if (s.foes[i].hp <= 0) { s.gold += s.foes[i].boss ? 80 : 8; s.score += s.foes[i].boss ? 500 : 50; s.foes.splice(i, 1); }
    s.shots = s.shots.filter(x => (x.life -= dt) > 0);
    if (s.lives <= 0) api.end(s.score, false, `Fell on wave ${s.wave}`);
  },
  draw(s, g, api) {
    clear(g, '#0c1f1a');
    for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) { g.fillStyle = PATH.has(`${x},${y}`) ? '#4a3d5c' : (x + y) % 2 ? '#10281f' : '#122d23'; g.fillRect(x * C, y * C, C, C); }
    for (const t of s.towers.values()) {
      circle(g, t.x, t.y, 19, '#1b2233'); circle(g, t.x, t.y, 8 + t.level * 3, TYPES[t.type].color);
      for (let i = 0; i < t.level; i++) circle(g, t.x - 10 + i * 10, t.y + 19, 3, '#fff');
    }
    if (s.hover) { const t = s.towers.get(s.hover.join()); const [hx, hy] = s.hover; g.strokeStyle = '#fff7'; g.lineWidth = 2; g.strokeRect(hx * C + 1, hy * C + 1, C - 2, C - 2);
      if (t) { g.beginPath(); g.arc(t.x, t.y, TYPES[t.type].range + t.level * 10, 0, 7); g.stroke(); api.text(t.level < 3 ? `Upgrade ${TYPES[t.type].cost * t.level}g` : 'Max level', t.x, t.y - 30, 13, '#fff', 'center'); } }
    for (const f of s.foes) { circle(g, f.x, f.y, f.boss ? 19 : 11, f.slow > 0 ? '#7fc4ff' : '#ff3d77'); g.fillStyle = '#000'; g.fillRect(f.x - 14, f.y - 22, 28, 4); g.fillStyle = '#3dff8b'; g.fillRect(f.x - 14, f.y - 22, 28 * Math.max(0, f.hp / f.max), 4); }
    for (const x of s.shots) { g.strokeStyle = x.color; g.lineWidth = 3; g.beginPath(); g.moveTo(...x.a); g.lineTo(...x.b); g.stroke(); if (x.splash) { g.globalAlpha = 0.35; circle(g, x.b[0], x.b[1], x.splash, x.color); g.globalAlpha = 1; } }
    TYPES.forEach((k, i) => { g.fillStyle = s.pick === i ? '#2b3550' : '#000b'; g.fillRect(i * 130, H - 34, 126, 34); api.text(`${i + 1} ${k.name} ${k.cost}g`, i * 130 + 10, H - 17, 14, k.color); });
    if (!s.queue && !s.foes.length) { g.fillStyle = '#000b'; g.fillRect(W - 160, H - 34, 160, 34); api.text(`Next wave ▶ ${Math.ceil(s.rest)}`, W - 80, H - 17, 14, '#fff', 'center'); }
    api.text(`Gold ${s.gold}   Lives ${Math.max(0, s.lives)}   Wave ${s.wave}/${WAVES}`, 14, 18);
  },
});
