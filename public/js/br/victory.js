// The victory cinematic: timeline, camera, titles, quality control and clean-up.
import { BlackHole } from './blackhole.js';
import { norm, cross } from './gl.js';
import { cosmic, sfx } from '../audio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const span = (t, a, b) => ease((t - a) / (b - a));
const REVEAL = 17.5;         // seconds after the win when the titles arrive
const CUTS = [4.2, 9, 12.6, 15.6];   // the screen dips to black on each cut

// The directed shots, after the in-game pull-away. az/el orbit the hole; `side` slides it off-centre.
const mix = (a, b, k) => a + (b - a) * k;
function shot(t) {
  const k = (a, b) => ease((t - a) / (b - a)), line = (a, b) => Math.max(0, (t - a) / (b - a));
  if (t < CUTS[1]) { const s = line(CUTS[0], CUTS[1]);     // wide: something tears open among the stars
    return { dist: mix(46, 33, s), az: mix(-.55, -.25, s), el: mix(.3, .17, s), zoom: .52, roll: -.08, lift: 0, side: 0, shake: .004 }; }
  if (t < CUTS[2]) { const s = line(CUTS[1], CUTS[2]);     // low pass, skimming the disc
    return { dist: mix(13, 10.5, s), az: mix(.85, 1.55, s), el: mix(.085, .05, s), zoom: .66, roll: -.3 + .06 * s, lift: 0, side: 2.6, shake: .006 }; }
  if (t < CUTS[3]) { const s = line(CUTS[2], CUTS[3]);     // looking down on the whole system
    return { dist: mix(28, 24, s), az: mix(-1.15, -.8, s), el: mix(.66, .5, s), zoom: .5, roll: .14, lift: 0, side: 0, shake: 0 }; }
  const d = k(CUTS[3], REVEAL + 5);                        // the long final dolly, hole riding above the titles
  return { dist: mix(30, 19, d), az: mix(.28, -.05, d), el: mix(.14, .098, d), zoom: .47, roll: mix(-.17, -.1, d), lift: .31, side: 0, shake: 0 };
}
const ORDER = ['low', 'medium', 'high'];

const saved = () => { try { return localStorage.getItem('victoryQuality') || 'auto'; } catch { return 'auto'; } };

export function playVictory(parent, { name, stats, badge, onExit, extra = '' }) {
  const root = document.createElement('div');
  root.className = 'victory';
  root.innerHTML = `<canvas></canvas><div class="v-shade"></div><div class="v-veil"></div><div class="v-lb top"></div><div class="v-lb bottom"></div>
    <div class="v-title">${badge ? `<small class="v-badge">${esc(badge)}</small>` : ''}
      <h1 aria-label="Victory">${[...'VICTORY'].map((c, i) => `<span style="--i:${i}">${c}</span>`).join('')}</h1>
      <h2>Last player standing</h2><div class="v-rule"></div>
      <p class="v-name">${esc(name)}</p>
      <dl>${stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${extra ? `<p class="v-extra">${esc(extra)}</p>` : ''}
    </div>
    <div class="v-bar"><label>Graphics <select>${['auto', ...ORDER].map(q => `<option value="${q}">${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select></label>
      <button class="chip" data-v="skip">Skip &rsaquo;</button><button class="chip" data-v="replay">Replay</button><button class="btn" data-v="exit">Back to lobby</button></div>`;
  const canvas = root.querySelector('canvas'), select = root.querySelector('select'), veil = root.querySelector('.v-veil');
  let choice = saved();
  if (!['auto', ...ORDER].includes(choice)) choice = 'auto';
  select.value = choice;
  parent.appendChild(root);
  let hole;
  try { hole = new BlackHole(canvas, choice === 'auto' ? 'medium' : choice); }
  catch (e) { root.remove(); throw e; }

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t = calm ? REVEAL : 0, sim = 0, last = performance.now(), raf, slow = 0, samples = 0, revealed = false, drawn = 0, sound = cosmic(), frozen = false, frames = 0;

  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const wall = Math.min(.1, (now - last) / 1000);
    if (t > REVEAL + 8 && now - drawn < 32) return;       // 30 fps is plenty once the sequence has settled
    last = now; drawn = now;
    if (!frozen) t += wall;
    // slow motion as the titles arrive
    const speed = 1 - .72 * span(t, REVEAL - 1, REVEAL) + .32 * span(t, REVEAL + 2.5, REVEAL + 6);
    sim += frozen ? 0 : wall * speed * (calm ? .35 : 1);

    canvas.style.opacity = t < 3.7 ? 0 : 1;
    veil.style.opacity = t < 3.4 ? 0 : Math.max(0, ...CUTS.map(c => ease(1.25 - Math.abs(t - c) / .4)));
    if (t >= REVEAL && !revealed) { revealed = true; root.classList.add('reveal'); sfx('win', .5); }
    root.classList.toggle('done', t >= REVEAL + 3 || (calm && t >= REVEAL));
    if (t < 3.4) return;

    const mass = span(t, 4.5, 8.2), disc = span(t, 5.2, 8.9);
    const drift = calm ? 0 : sim, c0 = shot(calm ? Math.max(t, REVEAL) : t);
    const az = c0.az + Math.sin(drift * .045) * .05, el = c0.el + Math.sin(drift * .06) * .012, dist = c0.dist + Math.sin(drift * .09) * .4;
    const pos = [Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist];
    const shake = calm ? 0 : c0.shake + .016 * span(t, 4.8, 6.5) * (1 - span(t, 7.5, 9)) + .02 * Math.exp(-Math.pow((t - REVEAL) * 3, 2));
    const jitter = () => Math.sin(now * .031 + Math.random()) * shake;
    const flat = norm([-pos[2], 0, pos[0]]);                  // sideways, for off-centre framing
    const f = norm(pos.map((v, i) => -v + flat[i] * c0.side + (i < 2 ? jitter() * dist : 0)));
    let r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    const c = Math.cos(c0.roll), s = Math.sin(c0.roll);
    [r, u] = [r.map((v, i) => v * c + u[i] * s), u.map((v, i) => v * c - r[i] * s)];
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    const zoom = c0.zoom * Math.max(1, 1.45 / aspect);
    const short = c0.lift && canvas.clientHeight < 520;    // little room: raise the hole above the titles
    const lift = c0.lift + (aspect < .8 ? .08 : 0) + (short ? .2 : 0);
    hole.render({
      time: 40 + sim, mass, disc, stars: span(t, 3.8, 5.5) * (1 + .25 * mass), camPos: pos, camR: r, camU: u, camF: f, zoom, lift,
      flash: .2 * Math.exp(-Math.pow((t - REVEAL) * 2.2, 2)),
    });
    frames++;
    // Auto quality: if the first frames are slow, step down.
    if (choice === 'auto' && samples < 40 && t > 4.4) {
      slow += wall; samples++;
      if (samples >= 12 && slow / samples > .04) {
        const i = ORDER.indexOf(hole.quality);
        if (i > 0) { hole.setQuality(ORDER[i - 1]); slow = 0; samples = 0; } else samples = 40;
      }
    }
  };

  const restart = (from) => {
    t = from; revealed = from >= REVEAL; root.classList.toggle('reveal', revealed);
    sound?.(); sound = from ? null : cosmic();
  };
  root.addEventListener('click', (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'skip' && t < REVEAL) restart(REVEAL);
    if (v === 'replay') { restart(3.9); sound ||= cosmic(); }
    if (v === 'exit') onExit();
  });
  select.addEventListener('change', () => {
    choice = select.value;
    try { localStorage.setItem('victoryQuality', choice); } catch { /* private mode */ }
    samples = slow = 0;
    hole.setQuality(choice === 'auto' ? 'medium' : choice);
  });
  const key = (e) => { if (e.code === 'Escape' && t < REVEAL) restart(REVEAL); };
  addEventListener('keydown', key);
  raf = requestAnimationFrame(frame);

  // used by the automated browser test
  window.__victory = { seek(v) { restart(v); frozen = true; }, get time() { return t; }, get quality() { return hole.quality; }, get frames() { return frames; }, get hdr() { return hole.hdr; } };

  return {
    get covering() { return t > 4.2; },
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', key);
      sound?.();
      hole.destroy();
      root.remove();
      delete window.__victory;
    },
  };
}
