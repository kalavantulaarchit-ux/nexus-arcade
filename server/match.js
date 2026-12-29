// Server-authoritative battle royale match.
import { randomInt } from 'node:crypto';
import { World, stepPlayer, rayWorld, rayBox, lookDir, buildTarget, buildKey, terrain, DT, HALF, MAX_PLAYERS,
  WEAPONS, HEALS, MATERIALS, BUILD_COST, KEY, AIM_SPREAD } from '../shared/game.js';
import { recordResult } from './db.js';

const TEAM_SIZE = { solo: 1, duos: 2, squads: 4 };
const LOBBY_SECONDS = Number(process.env.LOBBY_SECONDS) || 20;
const BOT_GRACE = Number(process.env.BOT_GRACE ?? 30);
const BOT_DAMAGE = 0.5;
const COUNTDOWN = Number(process.env.COUNTDOWN_SECONDS ?? 5);
// Each phase: seconds waiting, seconds shrinking, next radius, damage per second outside.
const STORM = [[45, 40, 120, 1], [30, 30, 70, 2], [25, 25, 35, 4], [20, 20, 12, 7], [10, 25, 0, 10]];
const BOT_NAMES = ['Ash', 'Bolt', 'Cinder', 'Dune', 'Echo', 'Flint', 'Gale', 'Hex', 'Ion', 'Juno', 'Kite', 'Lumen', 'Moss', 'Nova', 'Onyx', 'Pike', 'Quill', 'Rook', 'Sable', 'Tarn', 'Umbra', 'Vex', 'Wren', 'Zed'];
const round = (v) => Math.round(v * 100) / 100;

export class Match {
  constructor({ mode, code, isPrivate, bots, onClose }) {
    this.mode = TEAM_SIZE[mode] ? mode : 'solo';
    this.teamSize = TEAM_SIZE[this.mode];
    this.code = code;
    this.private = isPrivate;
    this.fillBots = bots;
    this.onClose = onClose;
    this.state = 'lobby';
    this.players = new Map();
    this.nextPid = 1;
    this.timer = 0;
    this.tickCount = 0;
    this.events = [];
    this.host = null;
    this.interval = setInterval(() => {
      try { this.tick(); } catch (e) { console.error('match error', e); this.close(); }
    }, 1000 * DT);
  }

  get humans() { return [...this.players.values()].filter(p => !p.bot && p.socket); }
  get joinable() { return this.state === 'lobby' && this.players.size < MAX_PLAYERS; }

  addPlayer({ user, socket, party, bot, name }) {
    const p = {
      id: this.nextPid++, userId: user?.id ?? null, name: name || user.username, socket, party, bot: !!bot, team: 0,
      x: 0, y: 0, z: 0, vy: 0, onGround: false, glide: true, crouch: false, yaw: 0, pitch: 0,
      hp: 100, shield: 0, alive: true, kills: 0, placement: null,
      inv: [{ id: 'pickaxe' }, null, null, null, null, null], slot: 0,
      ammo: { light: 0, medium: 0, shells: 0, heavy: 0 }, mats: { wood: 30, stone: 0, metal: 0 },
      queue: [], budget: 0, seq: 0, input: { k: 0, yaw: 0, pitch: 0, fire: false },
      cooldown: 0, reload: 0, using: 0, history: [], ai: bot ? { think: 0, target: null } : null,
    };
    this.players.set(p.id, p);
    if (!bot && !this.host) this.host = p.id;
    this.broadcastLobby();
    return p;
  }

  removePlayer(p) {
    p.socket = null;
    if (this.state === 'lobby' || this.state === 'countdown') {
      this.players.delete(p.id);
      if (this.host === p.id) this.host = this.humans[0]?.id ?? null;
      this.broadcastLobby();
    } else if (p.alive && this.state === 'playing') this.kill(p, null, 'left the match');
    if (!this.humans.length) this.close();
  }

  send(msg) { for (const p of this.players.values()) p.socket?.send(msg); }

  broadcastLobby() {
    if (this.state !== 'lobby' && this.state !== 'countdown') return;
    for (const p of this.humans) p.socket.send({
      t: 'br.lobby', code: this.code, mode: this.mode, private: this.private, bots: this.fillBots,
      host: this.host === p.id, you: p.id, state: this.state, time: Math.ceil(this.timer),
      players: [...this.players.values()].map(q => ({ id: q.id, name: q.name, bot: q.bot })),
    });
  }

  requestStart(p) {
    if (this.state !== 'lobby' || p.id !== this.host) return;
    if (!this.fillBots && this.players.size < 2) return p.socket.send({ t: 'error', message: 'Need at least 2 players, or turn bots on' });
    this.beginCountdown();
  }

  beginCountdown() {
    this.state = 'countdown';
    this.timer = COUNTDOWN;
    this.broadcastLobby();
  }

  assignTeams() {
    // Party members are kept together, then gaps are filled.
    const groups = new Map();
    for (const p of this.players.values()) {
      const key = p.party || 'p' + p.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    const teams = [];
    for (const group of [...groups.values()].sort((a, b) => b.length - a.length)) {
      for (let i = 0; i < group.length; i += this.teamSize) {
        const chunk = group.slice(i, i + this.teamSize);
        const team = teams.find(t => t.length + chunk.length <= this.teamSize);
        if (team) team.push(...chunk); else teams.push(chunk);
      }
    }
    teams.forEach((t, i) => t.forEach(p => { p.team = i + 1; }));
    // Never let everyone share one team.
    if (teams.length === 1 && this.players.size > 1) teams[0].slice(Math.ceil(teams[0].length / 2)).forEach(p => { p.team = 2; });
  }

  start() {
    if (this.fillBots) {
      const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      const target = Math.min(MAX_PLAYERS, Math.max(Number(process.env.BOT_TARGET) || 16, this.players.size + 4));
      while (this.players.size < target) this.addPlayer({ bot: true, name: 'BOT ' + names.pop() });
    }
    this.assignTeams();
    this.world = new World(randomInt(1, 2 ** 31));
    this.total = this.players.size;
    this.startHumans = this.humans.length;
    this.nextLoot = 1;
    this.nextBuild = 1;
    this.loot = new Map();
    for (const [x, y, z] of this.world.lootSpots) this.spawnLoot(x, y, z);

    const spawns = new Map();
    for (const p of this.players.values()) {
      if (!spawns.has(p.team)) {
        const a = Math.random() * Math.PI * 2, r = 30 + Math.random() * 130;
        spawns.set(p.team, [Math.cos(a) * r, Math.sin(a) * r]);
      }
      const [sx, sz] = spawns.get(p.team);
      p.x = sx + (Math.random() - 0.5) * 6;
      p.z = sz + (Math.random() - 0.5) * 6;
      p.y = terrain(p.x, p.z) + 45;
      p.yaw = Math.atan2(-p.x, -p.z);
      if (p.bot) { p.inv[1] = { id: Math.random() < 0.5 ? 'pistol' : 'smg', mag: 12 }; p.ammo.light = 90; }
    }
    this.storm = { x: 0, z: 0, r: 270, phase: 0, time: STORM[0][0], shrinking: false, from: null, to: null };
    this.pickCircle();
    this.state = 'playing';
    this.startTick = this.tickCount;
    this.events = [];
    const roster = [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, bot: p.bot }));
    for (const p of this.humans) p.socket.send({
      t: 'br.start', seed: this.world.seed, you: p.id, mode: this.mode, roster,
      loot: [...this.loot.values()], x: p.x, y: p.y, z: p.z, yaw: p.yaw,
    });
  }

  spawnLoot(x, y, z, item) {
    if (!item) {
      const roll = Math.random();
      if (roll < 0.5) {
        const id = ['pistol', 'smg', 'smg', 'rifle', 'rifle', 'shotgun', 'shotgun', 'sniper'][randomInt(8)];
        item = { id, mag: WEAPONS[id].mag, bonus: WEAPONS[id].mag * 2 };
      } else if (roll < 0.68) item = { id: 'ammo', ammo: ['light', 'medium', 'shells', 'heavy'][randomInt(4)], n: 30 };
      else item = { id: Math.random() < 0.5 ? 'medkit' : 'cell', n: 1 };
      if (item.ammo === 'shells') item.n = 10;
      if (item.ammo === 'heavy') item.n = 5;
    }
    const l = { lid: this.nextLoot++, x: round(x + (Math.random() - 0.5)), y: round(y), z: round(z + (Math.random() - 0.5)), item };
    this.loot.set(l.lid, l);
    return l;
  }

  takeLoot(p, l) {
    const item = l.item;
    if (item.id === 'ammo') p.ammo[item.ammo] += item.n;
    else if (HEALS[item.id]) {
      const have = p.inv.find(s => s?.id === item.id && s.n < HEALS[item.id].stack);
      if (have) have.n += item.n;
      else {
        const i = p.inv.indexOf(null);
        if (i < 0) return false;
        p.inv[i] = { id: item.id, n: item.n };
      }
    } else {
      let i = p.inv.indexOf(null);
      if (i < 0) {
        if (p.slot === 0) return false;
        i = p.slot;
        this.drop(p, i);
      }
      p.inv[i] = { id: item.id, mag: item.mag };
      p.ammo[WEAPONS[item.id].ammo] += item.bonus || 0;
      if (p.slot === 0) this.select(p, i);
    }
    this.loot.delete(l.lid);
    this.events.push(['unloot', l.lid]);
    return true;
  }

  drop(p, i) {
    const s = p.inv[i];
    if (!s || i === 0) return;
    p.inv[i] = null;
    const l = this.spawnLoot(p.x + Math.sin(p.yaw) * 2, p.y, p.z + Math.cos(p.yaw) * 2, { ...s });
    this.events.push(['loot', l]);
    p.reload = 0; p.using = 0;
  }

  select(p, i) {
    if (!Number.isInteger(i) || i < 0 || i > 5 || i === p.slot) return;
    p.slot = i; p.reload = 0; p.using = 0; p.cooldown = Math.max(p.cooldown, 0.25);
  }

  onInput(p, m) {
    if (this.state !== 'playing' || !p.alive) return;
    if (![m.seq, m.k, m.yaw, m.pitch].every(Number.isFinite)) return;
    if (p.queue.length < 30) p.queue.push({ seq: m.seq, k: m.k & 255, yaw: m.yaw, pitch: Math.max(-1.5, Math.min(1.5, m.pitch)), fire: !!m.fire,
      ay: Number.isFinite(m.ay) ? m.ay : m.yaw, ap: Number.isFinite(m.ap) ? Math.max(-1.5, Math.min(1.5, m.ap)) : m.pitch });
  }

  onAction(p, m) {
    if (this.state !== 'playing' || !p.alive) return;
    if (m.a === 'slot') this.select(p, m.slot);
    else if (m.a === 'reload') this.startReload(p);
    else if (m.a === 'drop') this.drop(p, p.slot);
    else if (m.a === 'pickup') {
      let best = null, bd = 3;
      for (const l of this.loot.values()) {
        const d = Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z);
        if (d < bd) { bd = d; best = l; }
      }
      if (best && !this.takeLoot(p, best)) p.socket?.send({ t: 'br.note', message: 'Inventory full: select a slot to swap' });
    } else if (m.a === 'build') this.build(p, m);
  }

  build(p, m) {
    if (!['wall', 'floor', 'ramp'].includes(m.type) || !MATERIALS[m.mat] || !Number.isFinite(m.yaw) || !Number.isFinite(m.pitch) || p.glide) return;
    if (p.mats[m.mat] < BUILD_COST) return p.socket?.send({ t: 'br.note', message: `Not enough ${m.mat}. Use the pickaxe on the map.` });
    const t = buildTarget(p, m.yaw, m.pitch, m.type);
    if (this.world.buildKeys.has(buildKey(t)) || this.world.builds.size >= 600) return;
    const max = MATERIALS[m.mat].hp;
    const b = { ...t, id: this.nextBuild++, mat: m.mat, hp: max, max };
    this.world.addBuild(b);
    // Don't let anyone be sealed inside a new solid piece.
    if (b.solid) {
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const s = b.solid;
        if (q.x + 0.4 > s.min[0] && q.x - 0.4 < s.max[0] && q.z + 0.4 > s.min[2] && q.z - 0.4 < s.max[2]
          && q.y + 1.6 > s.min[1] && q.y + 0.65 < s.max[1]) return this.world.removeBuild(b.id);
      }
    }
    p.mats[m.mat] -= BUILD_COST;
    this.events.push(['build', { id: b.id, type: b.type, gx: b.gx, gz: b.gz, base: b.base, rot: b.rot, mat: b.mat }]);
  }

  startReload(p) {
    const s = p.inv[p.slot], w = s && WEAPONS[s.id];
    if (!w?.mag || p.reload > 0 || s.mag >= w.mag || p.ammo[w.ammo] <= 0) return;
    p.reload = w.reload;
  }

  fire(p, lag) {
    const s = p.inv[p.slot];
    if (!s || p.cooldown > 0 || p.glide) return;
    if (HEALS[s.id]) {
      const h = HEALS[s.id];
      if (!p.using && ((h.hp && p.hp < 100) || (h.shield && p.shield < 100))) p.using = h.time;
      return;
    }
    const w = WEAPONS[s.id];
    if (w.mag) {
      if (p.reload > 0) return;
      if (s.mag <= 0) return this.startReload(p);
      s.mag--;
    }
    p.cooldown = w.rate;
    const eye = [p.x, p.y + (p.crouch ? 1.0 : 1.55), p.z];
    const ends = [];
    const spread = w.spread * (p.input.k & KEY.AIM ? AIM_SPREAD : 1);
    const damage = new Map();
    for (let i = 0; i < w.pellets; i++) {
      const d = lookDir((p.input.ay ?? p.yaw) + (Math.random() - 0.5) * 2 * spread, (p.input.ap ?? p.pitch) + (Math.random() - 0.5) * 2 * spread);
      const hit = rayWorld(this.world, eye, d, w.range);
      let t = hit.t, victim = null, head = false;
      for (const q of this.players.values()) {
        if (q === p || !q.alive || q.team === p.team) continue;
        const at = q.history.length ? q.history[Math.max(0, q.history.length - 1 - lag)] : q;
        const h = q.crouch ? 1.2 : 1.85;
        const tp = rayBox(eye, d, [at.x - 0.5, at.y, at.z - 0.5], [at.x + 0.5, at.y + h, at.z + 0.5]);
        if (tp !== null && tp < t) { t = tp; victim = q; head = eye[1] + d[1] * tp > at.y + h - 0.4; }
      }
      ends.push([round(eye[0] + d[0] * t), round(eye[1] + d[1] * t), round(eye[2] + d[2] * t)]);
      if (victim) {
        const e = damage.get(victim) || { n: 0, head: false };
        e.n += w.dmg * (head && w.mag ? 1.5 : 1); e.head ||= head;
        damage.set(victim, e);
      } else if (hit.build && hit.t < w.range) this.damageBuild(hit.build, w.dmg);
      else if (hit.prop && hit.t < w.range && s.id === 'pickaxe') this.harvest(p, hit.prop);
    }
    this.events.push(['shot', p.id, s.id, [round(eye[0]), round(eye[1] - 0.3), round(eye[2])], ends.slice(0, 8)]);
    for (const [victim, e] of damage) {
      const amount = Math.round(e.n * (p.bot ? BOT_DAMAGE : 1));
      p.socket?.send({ t: 'br.hit', amount, head: e.head });
      this.damage(victim, amount, p, w.name);
    }
  }

  damageBuild(b, dmg) {
    b.hp -= dmg;
    if (b.hp <= 0) { this.world.removeBuild(b.id); this.events.push(['unbuild', b.id]); }
  }

  harvest(p, prop) {
    p.mats[prop.material] = Math.min(999, p.mats[prop.material] + 12);
    prop.hp -= 30;
    if (prop.hp <= 0) { this.world.removeProp(prop.id); this.events.push(['unprop', prop.id]); }
  }

  damage(p, amount, from, cause, ignoreShield = false) {
    if (!p.alive || this.state !== 'playing') return;
    if (!ignoreShield) {
      const absorbed = Math.min(p.shield, amount);
      p.shield -= absorbed; amount -= absorbed;
    }
    p.hp -= amount;
    if (p.ai && from) p.ai.target = from.id;
    p.socket?.send({ t: 'br.hurt', from: from ? [round(from.x), round(from.z)] : null });
    if (p.hp <= 0) this.kill(p, from, cause);
  }

  kill(p, by, cause) {
    p.alive = false; p.hp = 0;
    const aliveTeams = new Set([...this.players.values()].filter(q => q.alive).map(q => q.team));
    // A team is placed when its last member falls.
    if (!aliveTeams.has(p.team)) {
      const place = aliveTeams.size + 1;
      for (const q of this.players.values()) if (q.team === p.team) q.placement = place;
    }
    if (by) by.kills++;
    this.events.push(['kill', by?.name || null, p.name, cause, p.id, by?.id || null]);
    for (let i = 1; i < p.inv.length; i++) if (p.inv[i]) {
      const l = this.spawnLoot(p.x + (Math.random() - 0.5) * 2, p.y, p.z + (Math.random() - 0.5) * 2, { ...p.inv[i] });
      this.events.push(['loot', l]);
    }
    p.inv = [p.inv[0], null, null, null, null, null];
    if (!aliveTeams.has(p.team)) for (const q of this.players.values()) if (q.team === p.team) this.finish(q);
    if (aliveTeams.size <= 1 && this.total > 1) this.end([...aliveTeams][0]);
    else if (aliveTeams.size === 0) this.end(null);
  }

  // Send the result screen and persist it, exactly once per human.
  finish(p) {
    if (p.done || p.bot) return;
    p.done = true;
    const teams = new Set([...this.players.values()].map(q => q.team)).size;
    const won = p.placement === 1;
    const reward = recordResult(p.userId, { game: 'dropzone', mode: this.mode, placement: p.placement, players: teams, humans: this.startHumans, kills: p.kills, won });
    p.socket?.send({ t: 'br.result', won, placement: p.placement, teams, kills: p.kills, ...reward });
  }

  end(winner) {
    this.state = 'ended';
    for (const p of this.players.values()) {
      if (p.team === winner) p.placement = 1;
      this.finish(p);
    }
    this.events.push(['end', [...this.players.values()].filter(p => p.team === winner).map(p => p.name)]);
    this.flush();
    this.timer = 15;
  }

  pickCircle() {
    const s = this.storm, next = STORM[s.phase][2];
    const room = Math.max(0, Math.min(s.r, HALF) - next) * 0.8, a = Math.random() * Math.PI * 2, d = Math.random() * room;
    s.from = { x: s.x, z: s.z, r: s.r };
    s.to = { x: s.x + Math.cos(a) * d, z: s.z + Math.sin(a) * d, r: next };
  }

  stepStorm() {
    const s = this.storm;
    s.time -= DT;
    if (s.shrinking) {
      const total = STORM[s.phase][1], k = 1 - Math.max(0, s.time) / total;
      for (const key of ['x', 'z', 'r']) s[key] = s.from[key] + (s.to[key] - s.from[key]) * k;
    }
    if (s.time <= 0) {
      if (!s.shrinking) { s.shrinking = true; s.time = STORM[s.phase][1]; }
      else if (s.phase < STORM.length - 1) { s.shrinking = false; s.phase++; s.time = STORM[s.phase][0]; this.pickCircle(); }
      else s.time = 0;
    }
    if (this.tickCount % 30 === 0) {
      const dps = STORM[s.phase][3];
      for (const p of this.players.values())
        if (p.alive && !p.glide && Math.hypot(p.x - s.x, p.z - s.z) > s.r) this.damage(p, dps, null, 'the storm', true);
    }
  }

  botThink(p) {
    const ai = p.ai;
    if (--ai.think <= 0) {
      ai.think = 8 + randomInt(12);
      let best = null, bd = 45;
      for (const q of this.players.values()) {
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (q.alive && q.team !== p.team && !q.glide && d < bd) { best = q; bd = d; }
      }
      ai.target = best?.id ?? null;
      const s = this.storm, outside = Math.hypot(p.x - s.to.x, p.z - s.to.z) > s.to.r * 0.8;
      if (outside) ai.goal = [s.to.x, s.to.z];
      else if (!ai.goal || Math.hypot(ai.goal[0] - p.x, ai.goal[1] - p.z) < 3 || Math.random() < 0.05)
        ai.goal = [p.x + (Math.random() - 0.5) * 60, p.z + (Math.random() - 0.5) * 60];
    }
    const q = this.players.get(ai.target);
    const input = { seq: 0, k: KEY.F, yaw: p.yaw, pitch: 0, fire: false };
    if (q?.alive) {
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      input.yaw = Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.12;
      input.pitch = Math.atan2(q.y + 1 - (p.y + 1.55), d) + (Math.random() - 0.5) * 0.07;
      input.k = d > 18 ? KEY.F : (p.id + Math.floor(this.tickCount / 40)) % 2 ? KEY.L : KEY.R;
      const grace = (this.tickCount - this.startTick) * DT < BOT_GRACE;
      input.fire = !grace && d < 30 && (this.tickCount + p.id * 17) % 90 < 24;
    } else {
      input.yaw = Math.atan2(ai.goal[0] - p.x, ai.goal[1] - p.z);
      const ahead = [p.x + Math.sin(input.yaw), p.z + Math.cos(input.yaw)];
      if (this.world.blocked(ahead[0], p.y, ahead[1], 1.8)) { input.k |= KEY.JUMP; input.yaw += 1.2; }
    }
    const s = p.inv[p.slot];
    if (p.slot !== 1 && p.inv[1]) this.select(p, 1);
    else if (s?.mag === 0) this.startReload(p);
    if (p.ammo.light < 10) p.ammo.light = 40;
    return input;
  }

  stepOne(p, input) {
    p.input = input; p.yaw = input.yaw; p.pitch = input.pitch;
    stepPlayer(p, input, p.bot ? DT * 0.75 : DT, this.world);
    if (input.fire) this.fire(p, p.bot ? 0 : 4);
  }

  tick() {
    const now = performance.now();
    // Real elapsed time, so a slightly slow server timer does not queue up client inputs.
    this.elapsed = this.last ? Math.min(0.25, (now - this.last) / 1000) : DT;
    this.last = now;
    this.tickCount++;
    if (this.state === 'lobby') {
      if (!this.private && this.humans.length >= 2) {
        if (!this.timer) this.timer = LOBBY_SECONDS;
        this.timer = Math.max(0, this.timer - DT);
        if (this.tickCount % 30 === 0) this.broadcastLobby();
        if (this.timer === 0) this.beginCountdown();
      } else this.timer = 0;
      return;
    }
    if (this.state === 'countdown') {
      this.timer -= DT;
      if (this.timer <= 0) this.start();
      else if (this.tickCount % 30 === 0) this.broadcastLobby();
      return;
    }
    if (this.state === 'ended') {
      this.timer -= DT;
      if (this.timer <= 0) this.close();
      return;
    }

    for (const p of this.players.values()) {
      if (!p.alive) continue;
      p.cooldown = Math.max(0, p.cooldown - DT);
      if (p.reload > 0 && (p.reload -= DT) <= 0) {
        const s = p.inv[p.slot], w = WEAPONS[s.id], n = Math.min(w.mag - s.mag, p.ammo[w.ammo]);
        s.mag += n; p.ammo[w.ammo] -= n; p.reload = 0;
      }
      if (p.using > 0 && (p.using -= DT) <= 0) {
        const s = p.inv[p.slot], h = HEALS[s.id];
        p.hp = Math.min(100, p.hp + h.hp); p.shield = Math.min(100, p.shield + h.shield);
        if (--s.n <= 0) p.inv[p.slot] = null;
        p.using = 0;
      }
      if (p.bot) this.stepOne(p, this.botThink(p));
      else {
        // One input per 1/30 s of real time: extra inputs cannot make a client move faster.
        p.budget = Math.min(6, p.budget + this.elapsed / DT);
        while (p.queue.length && p.budget >= 1 && p.alive && this.state === 'playing') {
          const input = p.queue.shift();
          p.budget--;
          p.seq = input.seq;
          this.stepOne(p, input);
        }
        // Auto-collect ammo.
        for (const l of this.loot.values())
          if (l.item.id === 'ammo' && Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) < 1.8) this.takeLoot(p, l);
      }
      if (this.state !== 'playing') return;
    }
    this.stepStorm();
    if (this.state !== 'playing') return;
    for (const p of this.players.values()) {
      p.history.push({ x: p.x, y: p.y, z: p.z });
      if (p.history.length > 10) p.history.shift();
    }
    if (this.tickCount % 2 === 0) this.flush();
  }

  flush() {
    const list = [...this.players.values()];
    const others = list.filter(p => p.alive).map(p => [p.id, round(p.x), round(p.y), round(p.z), round(p.yaw), round(p.pitch),
      (p.crouch ? 1 : 0) | (p.glide ? 2 : 0), p.inv[p.slot]?.id || '', p.hp, p.shield]);
    const s = this.storm;
    const storm = { x: round(s.x), z: round(s.z), r: round(s.r), time: Math.ceil(s.time), shrinking: s.shrinking, next: s.to };
    const alive = others.length;
    for (const p of list) {
      if (!p.socket) continue;
      p.socket.send({
        t: 'br.state', storm, alive, players: others, events: this.events,
        you: { alive: p.alive, seq: p.seq, x: p.x, y: p.y, z: p.z, vy: p.vy, onGround: p.onGround, glide: p.glide,
          hp: p.hp, shield: p.shield, inv: p.inv, slot: p.slot, ammo: p.ammo, mats: p.mats, kills: p.kills,
          reload: round(p.reload), using: round(p.using) },
      });
    }
    this.events = [];
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.interval);
    this.onClose(this);
  }
}
