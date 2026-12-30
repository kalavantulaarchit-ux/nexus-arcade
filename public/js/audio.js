// All sound effects are synthesised, so there are no audio files to load.
let ctx, master, noiseBuf;
let muted = false;
try { muted = localStorage.getItem('muted') === '1'; } catch { /* private mode */ }

export const isMuted = () => muted;
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem('muted', v ? '1' : '0'); } catch { /* ignore */ }
}
function ready() {
  if (muted) return false;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.35; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}
function env(node, vol, dur, delay) {
  const g = ctx.createGain(), t = ctx.currentTime + delay;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  node.connect(g); g.connect(master);
  node.start(t); node.stop(t + dur + 0.02);
}
function tone(freq, to, dur, type = 'square', vol = 0.3, delay = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, to), ctx.currentTime + delay + dur);
  env(o, vol, dur, delay);
}
function noise(freq, dur, vol, type = 'lowpass') {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = noiseBuf; f.type = type; f.frequency.value = freq;
  s.connect(f);
  const g = ctx.createGain(), t = ctx.currentTime;
  g.gain.setValueAtTime(Math.max(0.0002, vol), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5); s.stop(t + dur);
}
const SOUNDS = {
  pistol: v => { noise(2600, 0.12, v); tone(320, 80, 0.1, 'square', v * 0.4); },
  smg: v => { noise(3200, 0.07, v * 0.8); tone(420, 120, 0.05, 'square', v * 0.3); },
  rifle: v => { noise(1900, 0.17, v); tone(220, 55, 0.14, 'sawtooth', v * 0.5); },
  shotgun: v => { noise(1100, 0.35, v * 1.2); tone(130, 40, 0.25, 'sawtooth', v * 0.6); },
  sniper: v => { noise(1500, 0.5, v * 1.2); tone(600, 40, 0.45, 'sawtooth', v * 0.6); },
  pickaxe: v => noise(700, 0.12, v * 0.6, 'bandpass'),
  step: v => noise(380, 0.07, v * 0.5),
  jump: v => tone(200, 380, 0.14, 'sine', v * 0.5),
  land: v => noise(240, 0.14, v),
  hit: v => tone(1100, 900, 0.07, 'square', v * 0.4),
  head: v => { tone(1500, 1300, 0.08, 'square', v * 0.4); tone(2100, 1900, 0.1, 'square', v * 0.3, 0.05); },
  hurt: v => tone(180, 70, 0.22, 'sawtooth', v * 0.7),
  pickup: v => { tone(520, 540, 0.07, 'triangle', v); tone(780, 800, 0.09, 'triangle', v, 0.06); },
  build: v => { noise(900, 0.16, v, 'bandpass'); tone(150, 100, 0.14, 'triangle', v * 0.7); },
  reload: v => { noise(3000, 0.05, v * 0.5, 'highpass'); tone(300, 500, 0.06, 'square', v * 0.2, 0.15); },
  heal: v => tone(400, 900, 0.4, 'sine', v * 0.6),
  beep: v => tone(660, 660, 0.12, 'sine', v),
  warn: v => { tone(440, 440, 0.25, 'sawtooth', v * 0.4); tone(330, 330, 0.35, 'sawtooth', v * 0.4, 0.28); },
  win: v => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, 0.3, 'triangle', v, i * 0.14)),
  lose: v => [392, 330, 262].forEach((f, i) => tone(f, f * 0.97, 0.35, 'triangle', v, i * 0.2)),
  boom: v => { noise(500, 0.45, v); tone(110, 30, 0.4, 'sine', v); },
  point: v => tone(700, 1000, 0.08, 'triangle', v * 0.5),
};
export function sfx(name, volume = 0.6) {
  if (volume > 0.02 && ready()) SOUNDS[name]?.(Math.min(1, volume));
}

// A deep swelling drone for the victory cinematic. Returns a function that fades it out.
export function cosmic() {
  if (!ready()) return () => {};
  const t = ctx.currentTime, out = ctx.createGain(), filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(90, t);
  filter.frequency.exponentialRampToValueAtTime(900, t + 9);
  filter.frequency.exponentialRampToValueAtTime(320, t + 20);
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.5, t + 8);
  out.gain.exponentialRampToValueAtTime(0.12, t + 18);
  out.gain.exponentialRampToValueAtTime(0.0001, t + 40);
  filter.connect(out); out.connect(master);
  const voices = [[36.7, 'sawtooth', 0.5], [37.1, 'sawtooth', 0.4], [55, 'sine', 0.6], [110.4, 'triangle', 0.22], [164.8, 'sine', 0.12], [220.7, 'sine', 0.07]].map(([f, type, v]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f; g.gain.value = v;
    o.connect(g); g.connect(filter); o.start(t); o.stop(t + 41);
    return o;
  });
  return () => {
    const now = ctx.currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), now);
    out.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
    for (const o of voices) try { o.stop(now + 0.7); } catch { /* already stopped */ }
  };
}
