// Shared shell for the canvas games: loop, keyboard, pointer, touch pad and game-over screen.
export const W = 800, H = 500;

export function arcade(stage, ctx, spec) {
  stage.innerHTML = `<div class="stage"><canvas class="game" width="${W}" height="${H}" tabindex="0"></canvas></div>
    <div class="pad">${(spec.pad || []).map(([label, code]) => `<button data-code="${code}">${label}</button>`).join('')}</div>`;
  const canvas = stage.querySelector('canvas'), g = canvas.getContext('2d');
  const keys = new Set();
  let raf, last = performance.now(), state, done;
  const api = {
    g, keys, canvas,
    held: (...codes) => codes.some(c => keys.has(c)),
    sfx: ctx.sfx,
    text(str, x, y, size = 18, color = '#fff', align = 'left') {
      g.fillStyle = color; g.font = `700 ${size}px system-ui`; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(str, x, y);
    },
    async end(score, won, message) {
      if (done) return;
      done = true;
      ctx.sfx(won ? 'win' : 'lose');
      const box = document.createElement('div');
      box.className = 'overlay';
      box.innerHTML = `<h2>${won ? 'You win!' : 'Game over'}</h2><p></p><p class="muted">Saving score…</p><button class="btn">Play again</button>`;
      box.querySelector('p').textContent = `${message ? message + ' · ' : ''}Score ${Math.round(score)}`;
      box.querySelector('button').onclick = () => { box.remove(); reset(); };
      stage.querySelector('.stage').appendChild(box);
      box.querySelector('.muted').textContent = await ctx.submit(score, won);
    },
  };
  function reset() { done = false; keys.clear(); state = spec.init(api); canvas.focus({ preventScroll: true }); window.__game = state; }
  const press = (code) => { if (!done) { keys.add(code); spec.press?.(state, code, api); } };
  const typing = (e) => e.target.matches?.('input, textarea');
  const down = (e) => {
    if (typing(e)) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) press(e.code);
  };
  const up = (e) => keys.delete(e.code);
  const blur = () => keys.clear();
  addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur);
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
  let swipe = null, holdTimer = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (done) return;
    const [x, y] = at(e);
    swipe = [x, y];
    canvas.focus({ preventScroll: true });
    if (spec.longPress && e.pointerType === 'touch') holdTimer = setTimeout(() => { holdTimer = null; swipe = null; spec.click?.(state, x, y, 2, api); }, 450);
    else spec.click?.(state, x, y, e.button, api);
  });
  canvas.addEventListener('pointerup', (e) => {
    const [x, y] = at(e);
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; spec.click?.(state, x, y, 0, api); }
    if (swipe && spec.swipe) {
      const dx = x - swipe[0], dy = y - swipe[1];
      if (Math.hypot(dx, dy) > 30) press(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : (dy > 0 ? 'ArrowDown' : 'ArrowUp'));
      keys.delete('ArrowRight'); keys.delete('ArrowLeft'); keys.delete('ArrowUp'); keys.delete('ArrowDown');
    }
    swipe = null;
  });
  canvas.addEventListener('pointermove', (e) => { spec.move?.(state, ...at(e)); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  for (const b of stage.querySelectorAll('.pad button')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); press(b.dataset.code); });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => keys.delete(b.dataset.code));
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!done) spec.update?.(state, dt, api);
    spec.draw(state, g, api);
  }
  reset();
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur);
    done = true;
    delete window.__game;
  };
}
export const rand = (a, b) => a + Math.random() * (b - a);
export const clear = (g, color = '#07080d') => { g.fillStyle = color; g.fillRect(0, 0, W, H); };
export const circle = (g, x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
