// Battle royale client: lobby, input, prediction, camera, HUD.
import { World, stepPlayer, rayWorld, rayBox, lookDir, buildTarget, DT, HALF, POIS, KEY, WEAPONS, HEALS, BUILD_COST, MATERIALS } from '../../shared/game.js';
import { Renderer, norm, cross } from './gl.js';
import { staticMesh, SEA, drawProps, drawPiece, drawPlayer, drawLoot, drawStorm } from './scene.js';
import { playVictory } from './victory.js';
import { send, on, connect } from '../net.js';
import { sfx } from '../audio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export default function dropzone(host) {
  const offs = [];
  let stopMatch = null;
  host.innerHTML = `<div class="br-menu panel">
    <h2>Dropzone: Last Light</h2><p class="muted">Server-authoritative battle royale. Up to 24 players.</p>
    <div class="br-setup">
      <div class="row">${['solo', 'duos', 'squads'].map((m, i) => `<button class="chip ${i ? '' : 'on'}" data-mode="${m}">${m}</button>`).join('')}</div>
      <label class="check"><input type="checkbox" id="bots" checked> Fill empty slots with bots</label>
      <div class="row"><button class="btn big" data-act="play">Quick match</button><button class="btn ghost" data-act="private">Private lobby</button></div>
      <div class="row"><input id="code" maxlength="5" placeholder="Lobby code"><button class="btn ghost" data-act="join">Join lobby</button></div>
      <button class="link" data-act="preview">Preview the victory screen</button>
    </div>
    <div class="br-lobby" hidden></div></div>`;
  const setup = host.querySelector('.br-setup'), lobbyBox = host.querySelector('.br-lobby');
  let mode = 'solo', preview = null;
  const endPreview = () => { preview?.destroy(); preview = null; };
  host.querySelector('.br-menu').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mode) { mode = b.dataset.mode; host.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b)); }
    const bots = host.querySelector('#bots').checked, act = b.dataset.act;
    if (act === 'play') send({ t: 'br.play', mode, bots });
    if (act === 'private') send({ t: 'br.play', mode, bots, private: true });
    if (act === 'preview') {
      try {
        preview = playVictory(document.body, { name: 'Your name', badge: 'Preview', stats: [['Eliminations', '—'], ['Survived', '—'], ['Players', '—'], ['XP earned', '—']], onExit: endPreview });
      } catch (err) { console.error(err); b.textContent = 'Your browser cannot show this effect'; }
    }
    if (act === 'join') send({ t: 'br.join', code: host.querySelector('#code').value });
    if (act === 'start') send({ t: 'br.start' });
    if (act === 'leave') { send({ t: 'br.leave' }); lobbyBox.hidden = true; lobbyBox.innerHTML = ''; setup.hidden = false; }
    if (act === 'copy') navigator.clipboard?.writeText(b.dataset.code).then(() => { b.textContent = 'Copied'; }, () => {});
  });
  connect();
  offs.push(on('br.lobby', (m) => {
    setup.hidden = true; lobbyBox.hidden = false;
    lobbyBox.innerHTML = `<h3>${m.private ? 'Private' : 'Public'} ${esc(m.mode)} lobby
      <span class="code">${esc(m.code)}</span> <button class="chip" data-act="copy" data-code="${esc(m.code)}">Copy code</button></h3>
      <p class="muted">${m.state === 'countdown' ? `Dropping in ${m.time}…` : m.time ? `Starting in ${m.time}s` : m.private ? 'Share the code, then the host starts.' : 'Waiting for players, or the host can start now.'}</p>
      <ul class="roster">${m.players.map(p => `<li>${esc(p.name)}${p.id === m.you ? ' <b>(you)</b>' : ''}</li>`).join('')}</ul>
      <div class="row">${m.host && m.state === 'lobby' ? '<button class="btn" data-act="start">Start match</button>' : ''}<button class="btn ghost" data-act="leave">Leave</button></div>`;
    if (m.state === 'countdown') sfx('beep');
  }));
  offs.push(on('br.start', (m) => {
    stopMatch?.();
    endPreview();
    try { stopMatch = runMatch(m, () => { send({ t: 'br.leave' }); stopMatch(); stopMatch = null; lobbyBox.hidden = true; lobbyBox.innerHTML = ''; setup.hidden = false; }); }
    catch (e) { console.error(e); send({ t: 'br.leave' }); lobbyBox.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
  }));
  offs.push(on('close', () => {
    if (stopMatch) { stopMatch(); stopMatch = null; }
    lobbyBox.hidden = true; lobbyBox.innerHTML = ''; setup.hidden = false;
  }));
  send({ t: 'br.sync' });   // fetch the lobby if we were added to one before this screen loaded
  return () => { offs.forEach(f => f()); endPreview(); send({ t: 'br.leave' }); stopMatch?.(); };
}

function runMatch(start, exit) {
  const el = document.createElement('div');
  el.className = 'br';
  el.innerHTML = `<canvas class="br-view"></canvas>
    <div class="hud">
      <div id="scope" hidden></div><div class="crosshair">+</div><div class="hitmark"></div><div class="hurt"></div>
      <div class="topbar"><span id="alive"></span><span id="kills"></span><span id="storm"></span></div>
      <canvas id="map" width="170" height="170"></canvas><div id="feed"></div><div id="note"></div><div id="prompt"></div>
      <div id="vitals"><div class="bar shield"><i></i><b></b></div><div class="bar health"><i></i><b></b></div></div>
      <div id="mats"></div><div id="ammo"></div><div id="slots"></div>
      <div class="hudbtns"><button class="chip" data-h="help">Controls</button><button class="chip" data-h="full">Fullscreen</button><button class="chip" data-h="exit">Leave match</button></div>
      <div id="help" class="panel" hidden><h3>Controls</h3><p>Click the view to capture the mouse (Esc releases it).</p>
        <p><b>WASD</b> move · <b>Shift</b> sprint · <b>Space</b> jump · <b>C</b> crouch<br><b>Left click</b> shoot / use · <b>Hold right click</b> (or Z) aim · <b>1–6</b> or wheel: weapons<br>
        <b>E</b> pick up · <b>R</b> reload · <b>G</b> drop<br><b>Q</b> wall · <b>F</b> floor · <b>V</b> ramp · <b>T</b> material · click to place</p></div>
      <div id="spectate" hidden></div><div id="result" class="panel" hidden></div>
    </div>
    <div class="touch"><div class="stick"><i></i></div><div class="tbtns">${[['fire', 'Fire'], ['jump', 'Jump'], ['use', 'Take'], ['reload', 'Reload'], ['wall', 'Wall'], ['ramp', 'Ramp'], ['floor', 'Floor'], ['mat', 'Material'], ['drop', 'Drop'], ['aim', 'Aim']].map(([k, n]) => `<button data-touch="${k}">${n}</button>`).join('')}</div></div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const canvas = $('.br-view'), mapCv = $('#map');
  let R;
  try { R = new Renderer(canvas); } catch (e) { el.remove(); throw e; }
  const world = new World(start.seed);
  R.setStatic(staticMesh(world));
  R.setWater(SEA, 700);
  const loot = new Map(start.loot.map(l => [l.lid, l]));
  const roster = new Map(start.roster.map(p => [p.id, p]));
  const meId = start.you, myTeam = roster.get(meId).team;

  const pred = { x: start.x, y: start.y, z: start.z, vy: 0, onGround: false, glide: true, crouch: false };
  let yaw = start.yaw, pitch = -0.25, seq = 0, pending = [], you = null, storm = null, alive = start.roster.length;
  let remote = new Map(), snaps = [], over = false, spectate = null, building = null, matIndex = 0, shakeHurt = 0, recoil = 0, stepPhase = 0;
  const keys = new Set(), tracers = [], sparks = [], shakes = new Map(), anim = new Map();
  let aimHeld = false, firing = false, fireLatch = false, jumpLatch = false, touchMove = [0, 0];
  const mats = Object.keys(MATERIALS);
  let camEye = [pred.x, pred.y + 3, pred.z], camFwd = lookDir(yaw, pitch);
  let cine = null, victory = null;           // set when this player wins
  const startedAt = performance.now();

  const note = (text) => { const n = $('#note'); n.textContent = text; n.classList.add('show'); clearTimeout(n.t); n.t = setTimeout(() => n.classList.remove('show'), 2200); };
  note(matchMedia('(pointer:coarse)').matches ? 'Gliding in. Steer with the stick, land, then find a weapon.' : 'Gliding in. Steer with WASD, land, then find a weapon.');
  const near = (p, max) => Math.max(0, 1 - Math.hypot(p[0] - camEye[0], p[2] - camEye[2]) / max);

  // ---- server messages ----
  const offs = [];
  offs.push(on('br.state', (m) => {
    const now = performance.now();
    snaps.push({ now, map: new Map(m.players.map(p => [p[0], p])) });
    if (snaps.length > 20) snaps.shift();
    const prev = you;
    you = m.you; storm = storm && storm.shrinking !== m.storm.shrinking && m.storm.shrinking ? (sfx('warn'), note('The storm is closing in!'), m.storm) : m.storm;
    alive = m.alive;
    if (you.alive) {
      // Reconcile: take the server state, then replay inputs it has not processed yet.
      Object.assign(pred, { x: you.x, y: you.y, z: you.z, vy: you.vy, onGround: you.onGround, glide: you.glide });
      pending = pending.filter(i => i.seq > you.seq);
      for (const i of pending) stepPlayer(pred, i, DT, world);
    }
    if (prev) {
      const count = (s) => s.inv.filter(Boolean).length + Object.values(s.ammo).reduce((a, b) => a + b, 0);
      if (count(you) > count(prev) && !prev.reload) sfx('pickup');
      if (you.reload && !prev.reload) sfx('reload');
      if (you.using && !prev.using) sfx('heal', 0.4);
    }
    for (const e of m.events) handleEvent(e);
  }));
  function handleEvent(e) {
    if (e[0] === 'shot') {
      const [, pid, weapon, from, ends] = e;
      sfx(weapon, pid === meId ? 0.7 : near(from, 130) * 0.6);
      anim.set(pid, { ...anim.get(pid), recoil: weapon === 'pickaxe' ? 0.18 : 0.22 });
      if (pid === meId) recoil = 0.22;
      if (weapon !== 'pickaxe') for (const end of ends) tracers.push({ from, end, t: 0.09, color: WEAPONS[weapon].color });
      for (const end of ends) sparks.push({ p: end, t: 0.25, color: [1, 0.85, 0.4] });
    } else if (e[0] === 'kill') {
      const [, by, victim, cause] = e;
      const row = document.createElement('div');
      row.innerHTML = by ? `<b>${esc(by)}</b> <span>${esc(cause)}</span> <b>${esc(victim)}</b>` : `<b>${esc(victim)}</b> <span>${cause === 'the storm' ? 'was lost to the storm' : esc(cause)}</span>`;
      $('#feed').prepend(row);
      while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
      setTimeout(() => row.remove(), 7000);
    } else if (e[0] === 'loot') loot.set(e[1].lid, e[1]);
    else if (e[0] === 'unloot') loot.delete(e[1]);
    else if (e[0] === 'unprop') { const p = world.props.get(e[1]); if (p) for (let i = 0; i < 6; i++) sparks.push({ p: [p.x + Math.random() - 0.5, p.y + Math.random() * 3, p.z + Math.random() - 0.5], t: 0.5, color: MATERIALS[p.material].color }); world.removeProp(e[1]); }
    else if (e[0] === 'build') {
      const b = { ...e[1], hp: MATERIALS[e[1].mat].hp, max: MATERIALS[e[1].mat].hp, born: performance.now() };
      world.addBuild(b);
      sfx('build', near([b.gx * 4, 0, b.gz * 4], 70) * 0.7);
    } else if (e[0] === 'unbuild') world.removeBuild(e[1]);
  }
  offs.push(on('br.hit', (m) => {
    sfx(m.head ? 'head' : 'hit');
    const h = $('.hitmark'); h.textContent = m.amount; h.classList.toggle('head', m.head);
    h.classList.remove('show'); void h.offsetWidth; h.classList.add('show');
  }));
  offs.push(on('br.hurt', () => { sfx('hurt', 0.5); shakeHurt = 0.3; const h = $('.hurt'); h.classList.remove('show'); void h.offsetWidth; h.classList.add('show'); }));
  offs.push(on('br.note', (m) => note(m.message)));
  offs.push(on('br.result', (m) => {
    over = true; building = null;
    document.exitPointerLock?.();
    if (m.won && startVictory(m)) return;
    sfx(m.won ? 'win' : 'lose');
    const r = $('#result');
    r.hidden = false;
    r.innerHTML = `<h2 class="${m.won ? 'win' : 'lose'}">${m.won ? 'VICTORY' : 'ELIMINATED'}</h2>
      <p>Placed <b>#${m.placement}</b> of ${m.teams} · <b>${m.kills}</b> eliminations · <b>+${m.xp || 0} XP</b></p>
      ${m.earned?.length ? `<p>Unlocked: ${m.earned.map(esc).join(', ')}</p>` : ''}
      <div class="row">${m.won ? '' : '<button class="btn ghost" data-h="watch">Spectate</button>'}<button class="btn" data-h="exit">Back to lobby</button></div>`;
  }));

  function startVictory(m) {
    const secs = Math.round((performance.now() - startedAt) / 1000);
    try {
      victory = playVictory(el, {
        name: roster.get(meId).name,
        stats: [['Eliminations', m.kills], ['Survived', `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`], [start.mode === 'solo' ? 'Players' : 'Teams', m.teams], ['XP earned', '+' + (m.xp || 0)]],
        extra: m.earned?.length ? 'Unlocked: ' + m.earned.join(', ') : '',
        onExit: exit,
      });
    } catch (err) { console.error(err); return false; }   // fall back to the plain result panel
    cine = { at: performance.now(), yaw };
    $('#result').hidden = true;
    el.classList.add('cine');
    keys.clear(); firing = aimHeld = false;
    return true;
  }

  // ---- input ----
  // Aiming needs a gun in hand, feet out of the glider and no build mode.
  const aiming = () => aimHeld && !building && !!you?.alive && !pred.glide && !!WEAPONS[you.inv[you.slot]?.id]?.mag && !you.reload;
  const scoped = () => aiming() && you.inv[you.slot].id === 'sniper';
  const act = (a, extra) => send({ t: 'br.act', a, ...extra });
  const setBuild = (type) => { if (you && !you.alive) return; building = building === type ? null : type; if (building) note(`${building} (${mats[matIndex]}): click to place, ${BUILD_COST} material`); };
  function primary() {
    if (!you?.alive) return cycleSpectate();
    if (building) act('build', { type: building, mat: mats[matIndex], yaw, pitch });
    else firing = fireLatch = true;
  }
  function cycleSpectate() {
    const ids = snaps.length ? [...snaps.at(-1).map.keys()] : [];
    if (ids.length) spectate = ids[(ids.indexOf(spectate) + 1) % ids.length];
  }
  const onKey = (e) => {
    if (e.target.matches?.('input, textarea')) return;
    if (e.type === 'keyup') { keys.delete(e.code); if (e.code === 'KeyZ') aimHeld = false; return; }
    keys.add(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space') jumpLatch = true;   // a quick tap must not fall between two ticks
    if (/^Digit[1-6]$/.test(e.code)) { building = null; act('slot', { slot: +e.code.slice(5) - 1 }); }
    if (e.code === 'KeyE') act('pickup');
    if (e.code === 'KeyZ') aimHeld = true;
    if (e.code === 'KeyR') act('reload');
    if (e.code === 'KeyG') act('drop');
    if (e.code === 'KeyQ') setBuild('wall');
    if (e.code === 'KeyF') setBuild('floor');
    if (e.code === 'KeyV') setBuild('ramp');
    if (e.code === 'KeyT') { matIndex = (matIndex + 1) % mats.length; note('Material: ' + mats[matIndex]); }
    if (e.code === 'Enter' || e.code === 'KeyX') primary();
  };
  const onKeyUp = (e) => { onKey(e); if (e.code === 'KeyX' || e.code === 'Enter') firing = false; };
  const look = (dx, dy) => {
    const k = scoped() ? 0.0007 : aiming() ? 0.0015 : 0.0025;   // finer control when zoomed
    yaw -= dx * k; pitch = Math.max(-1.3, Math.min(1.3, pitch - dy * k));
  };
  const onMouse = (e) => { if (document.pointerLockElement === canvas || (drag && e.buttons)) look(e.movementX, e.movementY); };
  let drag = false;
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) {
      e.preventDefault();
      aimHeld = true;
      if (document.pointerLockElement !== canvas) { drag = true; canvas.requestPointerLock?.()?.catch?.(() => {}); }
      return;
    }
    if (e.button !== 0) return;
    if (document.pointerLockElement === canvas) return primary();
    drag = true;
    const p = canvas.requestPointerLock?.();
    p?.catch?.(() => primary());
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (you) { building = null; act('slot', { slot: (you.slot + (e.deltaY > 0 ? 1 : 5)) % 6 }); } }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  const onUp = (e) => {
    if (e.button === 2) aimHeld = false; else firing = false;
    if (!e.buttons) drag = false;
  };
  const onBlur = () => { keys.clear(); firing = false; aimHeld = false; };
  addEventListener('keydown', onKey); addEventListener('keyup', onKeyUp);
  addEventListener('mousemove', onMouse); addEventListener('mouseup', onUp); addEventListener('blur', onBlur);
  document.activeElement?.blur?.();
  el.addEventListener('click', (e) => {
    const h = e.target.closest('[data-h]')?.dataset.h;
    if (h === 'exit') exit();
    if (h === 'help') $('#help').hidden = !$('#help').hidden;
    if (h === 'full') (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch?.(() => {});
    if (h === 'watch') { $('#result').hidden = true; cycleSpectate(); }
    const slot = e.target.closest('[data-slot]');
    if (slot) { building = null; act('slot', { slot: +slot.dataset.slot }); }
    e.target.closest('button')?.blur();
  });
  // Touch: left stick moves, dragging elsewhere looks.
  const stick = $('.stick');
  const touches = new Map();
  el.addEventListener('touchstart', (e) => {
    for (const t of e.changedTouches) {
      const btn = t.target.closest('[data-touch]')?.dataset.touch;
      if (btn) {
        e.preventDefault();
        if (btn === 'fire') primary();
        else if (btn === 'jump') { keys.add('Space'); jumpLatch = true; }
        else if (btn === 'use') act('pickup');
        else if (btn === 'reload') act('reload');
        else if (btn === 'drop') act('drop');
        else if (btn === 'aim') aimHeld = !aimHeld;   // tap on, tap off
        else if (btn === 'mat') { matIndex = (matIndex + 1) % mats.length; note('Material: ' + mats[matIndex]); }
        else setBuild(btn);
        touches.set(t.identifier, { btn });
      } else if (t.target === stick || t.target.parentNode === stick) touches.set(t.identifier, { stick: true, x: t.clientX, y: t.clientY });
      else if (t.target === canvas) touches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }
  }, { passive: false });
  el.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      const s = touches.get(t.identifier);
      if (!s || s.btn) continue;
      e.preventDefault();
      if (s.stick) {
        touchMove = [Math.max(-1, Math.min(1, (t.clientX - s.x) / 40)), Math.max(-1, Math.min(1, (t.clientY - s.y) / 40))];
        stick.firstChild.style.transform = `translate(${touchMove[0] * 30}px,${touchMove[1] * 30}px)`;
      } else { look((t.clientX - s.x) * 1.8, (t.clientY - s.y) * 1.8); s.x = t.clientX; s.y = t.clientY; }
    }
  }, { passive: false });
  const touchEnd = (e) => {
    for (const t of e.changedTouches) {
      const s = touches.get(t.identifier);
      if (s?.stick) { touchMove = [0, 0]; stick.firstChild.style.transform = ''; }
      if (s?.btn === 'fire') firing = false;
      if (s?.btn === 'jump') keys.delete('Space');
      touches.delete(t.identifier);
    }
  };
  el.addEventListener('touchend', touchEnd); el.addEventListener('touchcancel', touchEnd);

  // ---- fixed-rate input + prediction ----
  function sendInput() {
    if (!you?.alive) return;
    let k = 0;
    const held = (...c) => c.some(x => keys.has(x));
    if (held('KeyW', 'ArrowUp') || touchMove[1] < -0.3) k |= KEY.F;
    if (held('KeyS', 'ArrowDown') || touchMove[1] > 0.3) k |= KEY.B;
    if (held('KeyA') || touchMove[0] < -0.3) k |= KEY.L;
    if (held('KeyD') || touchMove[0] > 0.3) k |= KEY.R;
    if (held('Space') || jumpLatch) k |= KEY.JUMP;
    jumpLatch = false;
    if (held('ShiftLeft', 'ShiftRight') || touchMove[1] < -0.9) k |= KEY.SPRINT;
    if (held('KeyC')) k |= KEY.CROUCH;
    if (aiming()) k |= KEY.AIM;
    // Aim from the character's eyes at whatever is under the crosshair.
    const range = 250;
    let t = rayWorld(world, camEye, camFwd, range).t;
    const eye = [pred.x, pred.y + (pred.crouch ? 1 : 1.55), pred.z];
    for (const [id, p] of remote) {
      if (id === meId || roster.get(id)?.team === myTeam) continue;
      const hit = rayBox(camEye, camFwd, [p.x - 0.5, p.y, p.z - 0.5], [p.x + 0.5, p.y + 1.85, p.z + 0.5]);
      if (hit !== null && hit < t) t = hit;
    }
    // Ignore things between the camera and the character.
    const minT = Math.hypot(eye[0] - camEye[0], eye[1] - camEye[1], eye[2] - camEye[2]) + 0.5;
    const target = camEye.map((v, i) => v + camFwd[i] * Math.max(minT, t));
    const d = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const input = { t: 'br.input', seq: ++seq, k, yaw, pitch, fire: (firing || fireLatch) && !building,
      ay: Math.atan2(d[0], d[2]), ap: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
    fireLatch = false;
    send(input);
    pending.push(input);
    if (pending.length > 90) pending.shift();
    const wasGround = pred.onGround, x = pred.x, z = pred.z;
    stepPlayer(pred, input, DT, world);
    if (!wasGround && pred.onGround) sfx('land', 0.35);
    if (wasGround && !pred.onGround && pred.vy > 0) sfx('jump', 0.3);
    if (pred.onGround) {
      const before = Math.floor(stepPhase / 2.3);
      stepPhase += Math.hypot(pred.x - x, pred.z - z);
      if (Math.floor(stepPhase / 2.3) !== before) sfx('step', pred.crouch ? 0.08 : 0.28);
    }
  }

  // Others are drawn 100 ms in the past, blended between snapshots.
  function interpolate(now) {
    const at = now - 100;
    let a = snaps[0], b = snaps.at(-1);
    for (let i = 1; i < snaps.length; i++) if (snaps[i].now >= at) { a = snaps[i - 1]; b = snaps[i]; break; }
    const out = new Map();
    if (!b) return out;
    const k = Math.max(0, Math.min(1, (at - a.now) / (b.now - a.now || 1)));
    for (const [id, q] of b.map) {
      const p = a.map.get(id) || q, lerp = (i) => p[i] + (q[i] - p[i]) * k;
      let dy = q[4] - p[4]; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
      out.set(id, { id, x: lerp(1), y: lerp(2), z: lerp(3), yaw: p[4] + dy * k, pitch: lerp(5), crouch: q[6] & 1, glide: q[6] & 2, weapon: q[7], hp: q[8] });
    }
    return out;
  }

  // ---- frame ----
  // Input runs on its own 30 Hz clock so a low frame rate does not slow the player down.
  let ticked = performance.now(), acc = 0;
  const ticker = setInterval(() => {
    const t = performance.now();
    acc = Math.min(0.25, acc + (t - ticked) / 1000);
    ticked = t;
    while (acc >= DT) { sendInput(); acc -= DT; }
  }, 1000 / 60);
  let raf, last = performance.now(), hudAt = 0, frames = 0, zoom = 0, fov = 1.12;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    frames++;
    const dt = Math.min(0.1, (now - last) / 1000), time = now / 1000;
    last = now;
    if (keys.has('ArrowLeft')) look(-900 * dt, 0);
    if (keys.has('ArrowRight')) look(900 * dt, 0);
    if (keys.has('KeyI')) look(0, -500 * dt);
    if (keys.has('KeyK')) look(0, 500 * dt);
    remote = interpolate(now);

    const dead = you && !you.alive;
    let focus = pred;
    if (dead) {
      if (!remote.has(spectate)) spectate = [...remote.keys()].find(id => roster.get(id).team === myTeam) ?? [...remote.keys()][0];
      focus = remote.get(spectate) || pred;
      $('#spectate').hidden = !remote.has(spectate) || !$('#result').hidden;
      $('#spectate').textContent = `Spectating ${roster.get(spectate)?.name || ''} — click for next player`;
    }
    camFwd = lookDir(yaw, pitch);
    const right = norm(cross(camFwd, [0, 1, 0]));
    const ads = !dead && aiming(), sniping = !dead && scoped();
    zoom += ((ads ? 1 : 0) - zoom) * Math.min(1, dt * 14);
    const side = sniping ? 0 : 0.75 + zoom * 0.25;
    const head = [focus.x + right[0] * side, focus.y + (sniping ? (focus.crouch ? 1 : 1.55) : focus.crouch ? 1.45 + zoom * 0.2 : 1.95 + zoom * 0.15), focus.z + right[2] * side];
    const dist = sniping ? 0 : focus.glide ? 8 : 4.6 - zoom * 1.6, back = camFwd.map(v => -v);
    const clear = Math.max(sniping ? 0 : 0.6, rayWorld(world, head, back, dist).t - 0.3);
    camEye = head.map((v, i) => v + back[i] * Math.min(dist, clear));
    let cosmos = 0;
    if (cine) {
      const t = (now - cine.at) / 1000, k = Math.min(1, t / 4.2), e = k * k * (3 - 2 * k);
      const a = cine.yaw + Math.PI * 0.15 + e * 1.4, radius = 5 + e * 30;
      const target = [focus.x, focus.y + 1.2 + e * 5, focus.z];
      camEye = [focus.x - Math.sin(a) * radius, focus.y + 2.2 + e * e * 26, focus.z - Math.cos(a) * radius];
      camFwd = norm(target.map((v, i) => v - camEye[i]));
      cosmos = Math.min(1, Math.max(0, (t - 0.6) / 2.6));
    }
    shakeHurt = Math.max(0, shakeHurt - dt);
    recoil = Math.max(0, recoil - dt * 1.4);
    const eye = camEye.map(v => v + (Math.random() - 0.5) * shakeHurt * 0.4);

    R.begin();
    drawProps(R, world, eye, shakes, time);
    for (const b of world.builds.values()) drawPiece(R, b);
    drawLoot(R, loot, eye, time);
    const draw = (id, p) => {
      const a = anim.get(id) || { phase: 0, recoil: 0 };
      const speed = Math.hypot(p.x - (a.x ?? p.x), p.z - (a.z ?? p.z)) / (dt || 1);
      a.speed = (a.speed || 0) * 0.8 + speed * 0.2;
      a.phase += dt * (a.speed > 0.6 ? a.speed * 1.5 : 6);
      a.recoil = Math.max(0, (a.recoil || 0) - dt * 1.4);
      a.air = a.y !== undefined && Math.abs(p.y - a.y) / (dt || 1) > 3;
      Object.assign(a, { x: p.x, y: p.y, z: p.z });
      anim.set(id, a);
      drawPlayer(R, { ...p, team: roster.get(id).team, phase: a.phase, moving: a.speed > 0.6, recoil: a.recoil, air: a.air });
    };
    for (const [id, p] of remote) if (id !== meId) draw(id, p);
    if (!dead && (cine || !sniping)) draw(meId, { ...pred, yaw, pitch, weapon: you?.inv[you.slot]?.id || 'pickaxe' });
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i], d = tr.end.map((v, j) => v - tr.from[j]), len = Math.hypot(...d);
      R.add('box', ...tr.from.map((v, j) => v + d[j] / 2), 0.035, 0.035, len, tr.color, Math.atan2(d[0], d[2]), -Math.asin(d[1] / (len || 1)), 0, 1);
      if ((tr.t -= dt) <= 0) tracers.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], size = s.t * 0.7;
      R.add('box', s.p[0], s.p[1], s.p[2], size, size, size, s.color, s.t * 20, s.t * 15, 0, 0.8);
      if ((s.t -= dt) <= 0) sparks.splice(i, 1);
    }
    if (building && !dead && !cine) drawPiece(R, { ...buildTarget(pred, yaw, pitch, building), mat: mats[matIndex], hp: 1, max: 1 }, 'ghost');
    if (storm && !cine) drawStorm(R, storm, eye, time);
    $('#scope').hidden = !sniping;
    $('.crosshair').hidden = sniping;
    fov = sniping ? 0.3 : 1.12 - zoom * 0.42 + (keys.has('ShiftLeft') && !dead && !ads ? 0.12 : 0);
    // once the black hole covers the screen, stop paying for the world behind it
    if (!victory?.covering) R.render({ eye, fwd: camFwd, time, fov: cine ? 1.05 : fov, cosmos });
    if (now - hudAt > 90) { hudAt = now; hud(); }
  }

  function hud() {
    if (!you) return;
    $('#alive').textContent = `${alive} alive`;
    $('#kills').textContent = `${you.kills} elims`;
    const outside = storm && Math.hypot(pred.x - storm.x, pred.z - storm.z) > storm.r;
    $('#storm').textContent = storm ? `${storm.shrinking ? 'Storm closing' : 'Storm shrinks in'} ${storm.time}s${outside && you.alive ? ' · YOU ARE IN THE STORM' : ''}` : '';
    $('#storm').classList.toggle('danger', !!outside && you.alive);
    for (const [sel, v] of [['.shield', you.shield], ['.health', you.hp]]) { $(sel + ' i').style.width = Math.max(0, v) + '%'; $(sel + ' b').textContent = Math.ceil(Math.max(0, v)); }
    $('#mats').innerHTML = mats.map((m, i) => `<span class="${i === matIndex ? 'on' : ''}">${m} <b>${you.mats[m]}</b></span>`).join('');
    const item = you.inv[you.slot], w = item && WEAPONS[item.id];
    $('#ammo').textContent = building ? `BUILD: ${building.toUpperCase()}` : you.reload ? 'Reloading…' : you.using ? 'Using…' : w?.mag ? `${item.mag} / ${you.ammo[w.ammo]}` : '';
    const slots = you.inv.map((s, i) => {
      const def = s && (WEAPONS[s.id] || HEALS[s.id]);
      return `<button data-slot="${i}" class="${i === you.slot && !building ? 'on' : ''}" ${def ? `style="--tier:rgb(${def.color.map(c => c * 255 | 0)})"` : ''}>
        <small>${i + 1}</small><span>${def ? def.name : ''}</span><em>${s?.n ?? (def?.mag ? s.mag : '')}</em></button>`;
    }).join('');
    if ($('#slots').dataset.html !== slots) { $('#slots').dataset.html = slots; $('#slots').innerHTML = slots; }
    let prompt = '';
    if (you.alive) for (const l of loot.values()) if (Math.hypot(l.x - pred.x, l.y - pred.y, l.z - pred.z) < 3 && l.item.id !== 'ammo') { prompt = `E — pick up ${(WEAPONS[l.item.id] || HEALS[l.item.id]).name}`; break; }
    $('#prompt').textContent = prompt;
    drawMap();
  }
  function drawMap() {
    const g = mapCv.getContext('2d'), s = 170 / (HALF * 2), X = (x) => 170 - (x + HALF) * s, Y = (z) => 170 - (z + HALF) * s; // north (+z) up
    g.clearRect(0, 0, 170, 170);
    g.fillStyle = '#16351f'; g.fillRect(0, 0, 170, 170);
    g.font = '8px sans-serif'; g.textAlign = 'center';
    for (const p of POIS) { g.fillStyle = '#ffffff33'; g.fillRect(X(p.x) - 8, Y(p.z) - 8, 16, 16); g.fillStyle = '#cfd'; g.fillText(p.name, X(p.x), Y(p.z) + 17); }
    const circle = (c, color, w) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); g.arc(X(c.x), Y(c.z), c.r * s, 0, 7); g.stroke(); };
    if (storm) { circle(storm, '#b46bff', 2.5); circle(storm.next, '#ffffffaa', 1); }
    for (const [id, p] of remote) if (id !== meId && roster.get(id).team === myTeam) { g.fillStyle = '#3df'; g.fillRect(X(p.x) - 2, Y(p.z) - 2, 5, 5); }
    g.save(); g.translate(X(pred.x), Y(pred.z)); g.rotate(-yaw);
    g.fillStyle = '#ff0'; g.beginPath(); g.moveTo(0, -6); g.lineTo(4, 4); g.lineTo(-4, 4); g.fill(); g.restore();
  }
  raf = requestAnimationFrame(frame);

  // Small hook used by the automated browser test.
  window.__br = { get fov() { return fov; }, face(a, b = pitch) { yaw = a; pitch = b; }, get frames() { return frames; }, get you() { return you; }, get pos() { return { ...pred }; }, get alive() { return alive; }, get remote() { return remote; }, world, loot };

  return () => {
    cancelAnimationFrame(raf);
    victory?.destroy();
    clearInterval(ticker);
    offs.forEach(f => f());
    removeEventListener('keydown', onKey); removeEventListener('keyup', onKeyUp);
    removeEventListener('mousemove', onMouse); removeEventListener('mouseup', onUp); removeEventListener('blur', onBlur);
    document.exitPointerLock?.();
    R.destroy();
    el.remove();
    delete window.__br;
  };
}
