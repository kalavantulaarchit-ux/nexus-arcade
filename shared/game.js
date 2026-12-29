// Rules shared by server (authoritative) and client (prediction + rendering).
export const TICK = 30;
export const DT = 1 / TICK;
export const HALF = 190;        // playable area is [-HALF, HALF]
export const CELL = 4;          // build grid width
export const LEVEL = 3.2;       // build height
export const RADIUS = 0.45;
export const STEP = 0.65;
export const MAX_PLAYERS = 24;

export const KEY = { F: 1, B: 2, L: 4, R: 8, JUMP: 16, SPRINT: 32, CROUCH: 64, AIM: 128 };
export const AIM_SPREAD = 0.35;   // aiming down sights tightens the shot

export const WEAPONS = {
  pickaxe: { name: 'Pickaxe', dmg: 20, rate: 0.45, range: 3.2, spread: 0, pellets: 1, color: [0.75, 0.75, 0.8] },
  pistol:  { name: 'Sidearm', dmg: 24, rate: 0.28, range: 90,  spread: 0.018, pellets: 1, mag: 12, reload: 1.3, ammo: 'light',  color: [0.6, 0.65, 0.7] },
  smg:     { name: 'Hornet SMG', dmg: 16, rate: 0.09, range: 70, spread: 0.045, pellets: 1, mag: 30, reload: 2.0, ammo: 'light', color: [0.2, 0.9, 0.9] },
  rifle:   { name: 'Vanguard AR', dmg: 31, rate: 0.17, range: 180, spread: 0.016, pellets: 1, mag: 30, reload: 2.3, ammo: 'medium', color: [0.95, 0.6, 0.15] },
  shotgun: { name: 'Breaker', dmg: 13, rate: 0.95, range: 34,  spread: 0.07, pellets: 8, mag: 5,  reload: 2.8, ammo: 'shells', color: [0.9, 0.2, 0.35] },
  sniper:  { name: 'Longshot', dmg: 105, rate: 1.6, range: 300, spread: 0.002, pellets: 1, mag: 1, reload: 2.4, ammo: 'heavy', color: [0.65, 0.35, 1.0] },
};
export const HEALS = {
  medkit: { name: 'Med Kit', time: 3.0, hp: 60, shield: 0, stack: 3, color: [0.3, 1.0, 0.4] },
  cell:   { name: 'Shield Cell', time: 2.0, hp: 0, shield: 50, stack: 4, color: [0.25, 0.55, 1.0] },
};
export const MATERIALS = {
  wood:  { hp: 150, color: [0.66, 0.46, 0.26] },
  stone: { hp: 260, color: [0.55, 0.57, 0.62] },
  metal: { hp: 380, color: [0.35, 0.55, 0.65] },
};
export const BUILD_COST = 10;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const POIS = [
  { name: 'Copper Yard', x: -110, z: -100, h: 1 },
  { name: 'Mistvale', x: 105, z: -115, h: 3 },
  { name: 'Pinewatch', x: -115, z: 100, h: 7 },
  { name: 'Neon Harbor', x: 115, z: 100, h: 0.5 },
  { name: 'Sunspire', x: 0, z: 0, h: 5 },
  { name: 'Old Quarry', x: 10, z: 140, h: 2 },
];

export function terrain(x, z) {
  let h = 4 + 3.2 * Math.sin(x * 0.033) * Math.cos(z * 0.027) + 2.4 * Math.sin((x + z) * 0.019 + 1.7)
    + 1.2 * Math.sin(x * 0.081 - z * 0.063);
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < 46) {
      const t = Math.min(1, Math.max(0, (46 - d) / 18));
      h += (p.h - h) * t * t * (3 - 2 * t);
    }
  }
  return h;
}

export const box = (x0, y0, z0, x1, y1, z1, extra = {}) => ({ min: [x0, y0, z0], max: [x1, y1, z1], ...extra });

export class World {
  constructor(seed) {
    this.seed = seed;
    this.grid = new Map();
    this.ramps = new Map();   // id -> build piece
    this.builds = new Map();  // id -> build piece
    this.buildKeys = new Map();
    this.props = new Map();
    this.structures = [];     // static boxes for rendering: {min,max,color}
    this.lootSpots = [];
    this.generate();
  }
  cellsOf(s) {
    const keys = [];
    for (let i = Math.floor(s.min[0] / 8); i <= Math.floor(s.max[0] / 8); i++)
      for (let j = Math.floor(s.min[2] / 8); j <= Math.floor(s.max[2] / 8); j++) keys.push(i + ',' + j);
    return keys;
  }
  add(s) {
    for (const k of this.cellsOf(s)) {
      if (!this.grid.has(k)) this.grid.set(k, new Set());
      this.grid.get(k).add(s);
    }
    return s;
  }
  remove(s) { for (const k of this.cellsOf(s)) this.grid.get(k)?.delete(s); }
  query(x0, z0, x1, z1) {
    const out = new Set();
    for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++)
      for (let j = Math.floor(z0 / 8); j <= Math.floor(z1 / 8); j++)
        for (const s of this.grid.get(i + ',' + j) || []) out.add(s);
    return out;
  }

  generate() {
    const r = rng(this.seed);
    const wallColors = [[0.72, 0.68, 0.62], [0.35, 0.42, 0.55], [0.62, 0.34, 0.28], [0.3, 0.5, 0.45], [0.5, 0.4, 0.6]];
    const solid = (min, max, color) => { const s = box(...min, ...max); this.structures.push({ ...s, color }); this.add(s); };
    for (const poi of POIS) {
      const offsets = [[-16, -14], [14, -16], [-15, 15], [16, 13], [0, 0]];
      for (const [ox, oz] of offsets) {
        if (r() < 0.12) continue;
        const cx = poi.x + ox + (r() - 0.5) * 4, cz = poi.z + oz + (r() - 0.5) * 4;
        const w = 4 + Math.floor(r() * 3), d = 4 + Math.floor(r() * 3), t = 0.2;
        const y = terrain(cx, cz), top = y + 3.4, color = wallColors[Math.floor(r() * wallColors.length)];
        const door = Math.floor(r() * 4);
        // side: 0 north(+z) 1 south 2 east(+x) 3 west
        const sides = [[cx - w, cz + d, cx + w, cz + d], [cx - w, cz - d, cx + w, cz - d],
          [cx + w, cz - d, cx + w, cz + d], [cx - w, cz - d, cx - w, cz + d]];
        sides.forEach(([ax, az, bx, bz], i) => {
          const seg = (p0, p1, q0, q1) => solid([p0 - t, y - 1, q0 - t], [p1 + t, top, q1 + t], color);
          if (i !== door) return seg(ax, bx, az, bz);
          if (az === bz) { seg(ax, cx - 1.3, az, bz); seg(cx + 1.3, bx, az, bz); }
          else { seg(ax, bx, az, cz - 1.3); seg(ax, bx, cz + 1.3, bz); }
        });
        solid([cx - w - 0.5, top, cz - d - 0.5], [cx + w + 0.5, top + 0.3, cz + d + 0.5], [0.17, 0.18, 0.24]);
        this.lootSpots.push([cx - w / 2, y, cz - d / 2], [cx + w / 2, y, cz + d / 2]);
      }
    }
    // A landmark tower in the centre.
    const ty = terrain(0, 24);
    solid([-3, ty - 1, 21], [3, ty + 16, 27], [0.25, 0.27, 0.36]);
    solid([-4, ty + 16, 20], [4, ty + 16.5, 28], [0.1, 0.9, 0.8]);

    let id = 0;
    const scatter = (type, count, material, hp) => {
      for (let n = 0, tries = 0; n < count && tries < count * 6; tries++) {
        const x = (r() * 2 - 1) * (HALF - 4), z = (r() * 2 - 1) * (HALF - 4);
        if (POIS.some(p => Math.hypot(x - p.x, z - p.z) < 27)) continue;
        const y = terrain(x, z), s = 0.8 + r() * 0.7;
        const half = type === 'tree' ? 0.45 * s : type === 'rock' ? 1.1 * s : 1.3 * s;
        const height = type === 'tree' ? 5 * s : type === 'rock' ? 1.6 * s : 1.5 * s;
        const prop = { id: id++, type, x, y, z, s, hp, material };
        prop.solid = this.add(box(x - half, y - 0.5, z - half, x + half, y + height, z + half, { prop }));
        this.props.set(prop.id, prop);
        n++;
      }
    };
    scatter('tree', 340, 'wood', 120);
    scatter('rock', 110, 'stone', 160);
    scatter('wreck', 60, 'metal', 180);
    for (let n = 0; n < 90; n++) {
      const x = (r() * 2 - 1) * (HALF - 15), z = (r() * 2 - 1) * (HALF - 15);
      this.lootSpots.push([x, terrain(x, z), z]);
    }
  }

  removeProp(id) {
    const p = this.props.get(id);
    if (p) { this.remove(p.solid); this.props.delete(id); }
  }

  // ---- building ----
  addBuild(b) {
    if (b.type === 'ramp') this.ramps.set(b.id, b);
    else {
      const x0 = b.gx * CELL, z0 = b.gz * CELL, t = 0.18;
      let s;
      if (b.type === 'floor') s = box(x0, b.base - 0.3, z0, x0 + CELL, b.base, z0 + CELL);
      else if (b.rot === 0) s = box(x0, b.base, z0 + CELL - t, x0 + CELL, b.base + LEVEL, z0 + CELL + t); // +z edge
      else s = box(x0 + CELL - t, b.base, z0, x0 + CELL + t, b.base + LEVEL, z0 + CELL);                  // +x edge
      s.build = b;
      b.solid = this.add(s);
    }
    this.builds.set(b.id, b);
    this.buildKeys.set(buildKey(b), b.id);
  }
  removeBuild(id) {
    const b = this.builds.get(id);
    if (!b) return;
    if (b.solid) this.remove(b.solid);
    this.ramps.delete(id);
    this.builds.delete(id);
    this.buildKeys.delete(buildKey(b));
  }

  // Ramp surface height at (x,z), or null outside its footprint.
  rampHeight(b, x, z) {
    const u = x / CELL - b.gx, v = z / CELL - b.gz;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const t = [v, u, 1 - v, 1 - u][b.rot];   // rot: rises toward +z, +x, -z, -x
    return b.base + LEVEL * t;
  }

  groundAt(x, z, limit) {
    let g = terrain(x, z);
    const r = RADIUS * 0.8;
    for (const s of this.query(x - r, z - r, x + r, z + r)) {
      if (s.max[1] <= limit && s.max[1] > g && x + r > s.min[0] && x - r < s.max[0] && z + r > s.min[2] && z - r < s.max[2]) g = s.max[1];
    }
    for (const b of this.ramps.values()) {
      const h = this.rampHeight(b, x, z);
      if (h !== null && h <= limit && h > g) g = h;
    }
    return g;
  }

  blocked(x, y, z, height) {
    for (const s of this.query(x - RADIUS, z - RADIUS, x + RADIUS, z + RADIUS)) {
      if (x + RADIUS > s.min[0] && x - RADIUS < s.max[0] && z + RADIUS > s.min[2] && z - RADIUS < s.max[2]
        && y + height > s.min[1] && y + STEP < s.max[1]) return true;
    }
    for (const b of this.ramps.values()) {
      const h = this.rampHeight(b, x, z);
      if (h !== null && h > y + STEP && h < y + height) return true;
    }
    return false;
  }
}

export function buildKey(b) {
  return `${b.type}:${b.gx}:${b.gz}:${Math.round(b.base / 0.8)}:${b.type === 'wall' ? b.rot : ''}`;
}

// Where a piece would go for a player at p looking along yaw/pitch.
export function buildTarget(p, yaw, pitch, type) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : (fz > 0 ? 0 : 2);
  const dx = [0, 1, 0, -1][dir], dz = [1, 0, -1, 0][dir];
  let base = Math.round(p.y / 0.8) * 0.8;
  let gx = Math.floor(p.x / CELL), gz = Math.floor(p.z / CELL);
  let rot = 0;
  if (type === 'wall') {
    if (dir === 1 || dir === 3) rot = 1;
    if (dir === 2) gz -= 1;
    if (dir === 3) gx -= 1;
  } else if (type === 'ramp') {
    rot = dir;
    // If the player is near the far edge of their cell the ramp starts in the next one.
    const along = dir === 0 ? p.z / CELL - gz : dir === 2 ? 1 - (p.z / CELL - gz) : dir === 1 ? p.x / CELL - gx : 1 - (p.x / CELL - gx);
    if (along > 0.3) { gx += dx; gz += dz; }
  } else if (pitch > 0.35) {
    base += LEVEL;
  } else {
    gx += dx; gz += dz;
  }
  return { type, gx, gz, base, rot };
}

export function stepPlayer(p, input, dt, world) {
  const k = input.k | 0;
  p.crouch = !!(k & KEY.CROUCH) && !p.glide;
  const height = p.crouch ? 1.2 : 1.8;
  const f = (k & KEY.F ? 1 : 0) - (k & KEY.B ? 1 : 0);
  const s = (k & KEY.R ? 1 : 0) - (k & KEY.L ? 1 : 0);
  let speed = p.glide ? 16 : p.crouch ? 3 : k & KEY.AIM ? 3.5 : (k & KEY.SPRINT && f > 0) ? 9.5 : 6;
  const len = Math.hypot(f, s) || 1;
  const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
  const vx = (sin * f - cos * s) / len * speed, vz = (cos * f + sin * s) / len * speed;

  for (const [axis, v] of [['x', vx], ['z', vz]]) {
    if (!v) continue;
    const next = Math.max(-HALF, Math.min(HALF, p[axis] + v * dt));
    const x = axis === 'x' ? next : p.x, z = axis === 'z' ? next : p.z;
    if (!world.blocked(x, p.y, z, height)) p[axis] = next;
  }

  if ((k & KEY.JUMP) && p.onGround) { p.vy = 8.2; p.onGround = false; }
  p.vy -= 22 * dt;
  if (p.glide) p.vy = Math.max(p.vy, -13);
  let ny = p.y + p.vy * dt;
  if (p.vy > 0 && world.blocked(p.x, ny, p.z, height) && !world.blocked(p.x, p.y, p.z, height)) { ny = p.y; p.vy = 0; }
  const ground = world.groundAt(p.x, p.z, p.y + STEP);
  const snap = p.onGround && p.vy <= 0 && ny - ground < 0.5;
  if (ny <= ground || snap) { ny = ground; p.vy = 0; p.onGround = true; p.glide = false; }
  else p.onGround = false;
  p.y = ny;
}

export function lookDir(yaw, pitch) {
  return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
}

export function rayBox(o, d, min, max) {
  let t0 = 0, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const inv = 1 / (d[i] || 1e-9);
    let a = (min[i] - o[i]) * inv, b = (max[i] - o[i]) * inv;
    if (a > b) [a, b] = [b, a];
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return null;
  }
  return t0;
}

// First thing a ray hits in the world (not players).
export function rayWorld(world, o, d, range) {
  let best = { t: range, solid: null, build: null, prop: null };
  const end = [o[0] + d[0] * range, o[2] + d[2] * range];
  for (const s of world.query(Math.min(o[0], end[0]), Math.min(o[2], end[1]), Math.max(o[0], end[0]), Math.max(o[2], end[1]))) {
    const t = rayBox(o, d, s.min, s.max);
    if (t !== null && t < best.t) best = { t, solid: s, build: s.build || null, prop: s.prop || null };
  }
  for (const b of world.ramps.values()) {
    const h = (t) => {
      const u = (o[0] + d[0] * t) / CELL - b.gx, v = (o[2] + d[2] * t) / CELL - b.gz;
      return o[1] + d[1] * t - (b.base + LEVEL * [v, u, 1 - v, 1 - u][b.rot]);
    };
    const a = h(0), slope = h(1) - a;
    if (!slope) continue;
    const t = -a / slope;
    if (t > 0 && t < best.t && world.rampHeight(b, o[0] + d[0] * t, o[2] + d[2] * t) !== null) best = { t, solid: null, build: b, prop: null };
  }
  for (let t = 1; t < best.t; t += 1) {
    if (o[1] + d[1] * t < terrain(o[0] + d[0] * t, o[2] + d[2] * t)) { best = { t, solid: null, build: null, prop: null }; break; }
  }
  return best;
}
