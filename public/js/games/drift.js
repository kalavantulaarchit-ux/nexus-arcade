import { arcade, W, H, clear, circle } from './arcade.js';

const PTS = [[300, 300], [900, 220], [1500, 330], [1700, 800], [1350, 1100], [1000, 850], [700, 1150], [250, 950], [150, 600]];
// Smooth closed track (Catmull-Rom).
const TRACK = PTS.flatMap((_, i) => Array.from({ length: 20 }, (_, j) => {
  const t = j / 20, [a, b, c, d] = [-1, 0, 1, 2].map(o => PTS[(i + o + PTS.length) % PTS.length]);
  return [0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3));
}));
const N = TRACK.length, LAPS = 3, WIDTH = 130;
const nearest = (c) => {
  let best = 0, bd = 1e12;
  TRACK.forEach(([x, y], i) => { const d = (x - c.x) ** 2 + (y - c.y) ** 2; if (d < bd) { bd = d; best = i; } });
  return [best, Math.sqrt(bd)];
};
// Progress only counts for small forward or backward steps, so cutting across does not pay.
function track(c) {
  const [i, off] = nearest(c);
  let d = i - c.i;
  if (d > N / 2) d -= N; if (d < -N / 2) d += N;
  if (Math.abs(d) < 14) { c.prog += d; c.i = i; }
  return off;
}
const car = (x, y, a, color, extra = {}) => ({ x, y, a, v: 0, i: 0, prog: 0, color, ...extra });
export default (stage, ctx) => arcade(stage, ctx, {
  pad: [['◀', 'ArrowLeft'], ['Brake', 'ArrowDown'], ['Gas', 'ArrowUp'], ['▶', 'ArrowRight']],
  init() {
    const a = Math.atan2(TRACK[1][1] - TRACK[0][1], TRACK[1][0] - TRACK[0][0]), nx = -Math.sin(a), ny = Math.cos(a);
    const at = (side, back) => [TRACK[0][0] + nx * side - Math.cos(a) * back, TRACK[0][1] + ny * side - Math.sin(a) * back];
    return { me: car(...at(-30, 0), a, '#0ff0c8'), t: -3, place: null,
      rivals: [['#ff2bb4', 318, 30, 0], ['#ffd33d', 334, -30, 60], ['#8a5cff', 350, 30, 60]].map(([c, top, side, back]) => car(...at(side, back), a, c, { top, side })), finished: [] };
  },
  update(s, dt, api) {
    const before = Math.ceil(-s.t);
    s.t += dt;
    if (s.t < 0) { if (Math.ceil(-s.t) !== before) api.sfx('beep'); return; }
    const me = s.me;
    const gas = api.held('ArrowUp', 'KeyW'), brake = api.held('ArrowDown', 'KeyS');
    me.v += (gas ? 260 : 0) * dt - (brake ? 420 : 0) * dt - me.v * 0.6 * dt;
    me.v = Math.max(-80, me.v);
    me.a += ((api.held('ArrowRight', 'KeyD') ? 1 : 0) - (api.held('ArrowLeft', 'KeyA') ? 1 : 0)) * 2.7 * dt * Math.min(1, Math.abs(me.v) / 120) * Math.sign(me.v || 1);
    me.x += Math.cos(me.a) * me.v * dt; me.y += Math.sin(me.a) * me.v * dt;
    if (track(me) > WIDTH / 2) me.v *= Math.pow(0.18, dt);
    for (const r of s.rivals) {
      const [tx, ty] = TRACK[(r.i + 7) % N], n = TRACK[(r.i + 8) % N], l = Math.hypot(n[0] - tx, n[1] - ty) || 1;
      const want = Math.atan2(ty + (n[0] - tx) / l * r.side - r.y, tx - (n[1] - ty) / l * r.side - r.x);
      r.a += Math.atan2(Math.sin(want - r.a), Math.cos(want - r.a)) * Math.min(1, 5 * dt);
      r.v += (r.top - r.v) * dt;
      r.x += Math.cos(r.a) * r.v * dt; r.y += Math.sin(r.a) * r.v * dt;
      track(r);
      if (r.prog >= LAPS * N && !s.finished.includes(r)) s.finished.push(r);
      const d = Math.hypot(r.x - me.x, r.y - me.y);
      if (d < 26 && d > 0) { me.x += (me.x - r.x) / d * (26 - d); me.y += (me.y - r.y) / d * (26 - d); me.v *= 0.97; }
    }
    if (me.prog >= LAPS * N) {
      const place = s.finished.length + 1;
      api.end(Math.max(100, 6000 - s.t * 60) + (4 - place) * 500, place === 1, `Finished #${place} in ${s.t.toFixed(1)}s`);
    }
  },
  draw(s, g, api) {
    clear(g, '#12351f');
    g.save();
    g.translate(W / 2 - s.me.x, H / 2 - s.me.y);
    g.lineJoin = g.lineCap = 'round';
    const path = () => { g.beginPath(); TRACK.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); };
    for (let x = 0; x < 2200; x += 160) for (let y = 0; y < 1500; y += 160) circle(g, x + (y % 320) / 4, y, 14, '#0d2a18');
    path(); g.strokeStyle = '#e8eaf0'; g.lineWidth = WIDTH + 12; g.stroke();
    g.setLineDash([26, 26]); g.strokeStyle = '#e0334a'; g.stroke(); g.setLineDash([]);
    path(); g.strokeStyle = '#2b2e39'; g.lineWidth = WIDTH; g.stroke();
    g.setLineDash([18, 24]); g.lineWidth = 3; g.strokeStyle = '#fff5'; g.stroke(); g.setLineDash([]);
    g.save(); g.translate(...TRACK[0]); g.rotate(s.rivals[0] ? Math.atan2(TRACK[1][1] - TRACK[0][1], TRACK[1][0] - TRACK[0][0]) : 0);
    for (let i = -8; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#fff' : '#000'; g.fillRect(j * 8, i * 8, 8, 8); }
    g.restore();
    for (const c of [...s.rivals, s.me]) {
      g.save(); g.translate(c.x, c.y); g.rotate(c.a);
      g.fillStyle = '#0006'; g.fillRect(-16, -8, 36, 22);
      g.fillStyle = '#111'; for (const [x, y] of [[-14, -13], [9, -13], [-14, 8], [9, 8]]) g.fillRect(x, y, 9, 5);
      g.fillStyle = c.color; g.fillRect(-18, -10, 36, 20);
      g.fillStyle = '#0a1520'; g.fillRect(0, -7, 8, 14);
      g.restore();
    }
    g.restore();
    const place = 1 + s.rivals.filter(r => r.prog > s.me.prog).length;
    api.text(`Lap ${Math.min(LAPS, Math.max(1, Math.floor(s.me.prog / N) + 1))}/${LAPS}   Position ${place}/4   ${Math.abs(s.me.v) * 0.6 | 0} km/h`, 14, 20);
    if (s.t < 0.8) api.text(s.t < 0 ? String(Math.ceil(-s.t)) : 'GO!', W / 2, H / 2 - 80, 64, '#fff', 'center');
  },
});
