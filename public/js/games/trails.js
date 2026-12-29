// Online arena: the server runs the game, this only sends turns and draws.
import { arcade, W, H, clear } from './arcade.js';
import { send, on, connect } from '../net.js';

const DIR = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
export default (stage, ctx) => {
  let latest = null, result = null, api_ = null, off = [];
  connect();
  const join = () => { latest = result = null; send({ t: 'trails.join' }); };
  const stop = arcade(stage, { ...ctx, submit: async () => result ? `+${result.xp} XP` : '' }, {
    pad: [['◀', 'ArrowLeft'], ['▲', 'ArrowUp'], ['▼', 'ArrowDown'], ['▶', 'ArrowRight']],
    swipe: true,
    init(api) { api_ = api; join(); return { get latest() { return latest; } }; },
    press(s, code) { if (code in DIR) send({ t: 'trails.turn', dir: DIR[code] }); },
    draw(s, g, api) {
      clear(g, '#070914');
      if (!latest) return api.text('Connecting…', W / 2, H / 2, 22, '#fff', 'center');
      const cw = W / latest.w, ch = H / latest.h;
      g.strokeStyle = '#ffffff0d'; g.lineWidth = 1;
      for (let x = 0; x <= W; x += cw * 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      for (let y = 0; y <= H; y += ch * 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      latest.riders.forEach((r, i) => {
        g.globalAlpha = r.alive ? 1 : 0.3; g.fillStyle = r.color;
        for (const [x, y] of r.cells) g.fillRect(x * cw + 1, y * ch + 1, cw - 2, ch - 2);
        const head = r.cells.at(-1);
        if (head) { g.fillStyle = '#fff'; g.fillRect(head[0] * cw, head[1] * ch, cw, ch); api.text(i === latest.you ? 'YOU' : r.name, head[0] * cw, head[1] * ch - 10, 12, r.color, 'center'); }
        else api.text(`${r.name}${i === latest.you ? ' (you)' : ''}`, W / 2, 150 + i * 28, 18, r.color, 'center');
      });
      g.globalAlpha = 1;
      if (latest.state === 'waiting') api.text(`Waiting for riders… starting in ${Math.max(0, latest.time)}`, W / 2, 110, 22, '#fff', 'center');
    },
  });
  off = [
    on('trails.state', (m) => { latest = m; }),
    on('trails.result', (m) => { result = m; api_.end(latest?.riders[latest.you]?.cells.length || 0, m.won, `Placed #${m.placement}`); }),
    on('close', () => { latest = null; }),
    on('open', () => join()),
  ];
  return () => { off.forEach(f => f()); send({ t: 'trails.leave' }); stop(); };
};
