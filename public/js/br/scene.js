// Turns game state into renderer geometry.
import { terrain, rng, POIS, HALF, CELL, LEVEL, MATERIALS, WEAPONS, HEALS } from '../../shared/game.js';
import { quad, tri } from './gl.js';

export const SEA = -4;

export function staticMesh(world) {
  const out = [], r = rng(world.seed + 9), step = 4, edge = HALF + 24;
  const height = (x, z) => {
    const over = Math.min(1, Math.max(0, (Math.max(Math.abs(x), Math.abs(z)) - HALF - 2) / 16));
    return terrain(x, z) * (1 - over) + (SEA - 3) * over;
  };
  const ground = (x, z) => {
    const h = terrain(x, z), n = r() * 0.05;
    if (Math.abs(x) > HALF + 2 || Math.abs(z) > HALF + 2) return [0.8 + n, 0.71 + n, 0.47];
    for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < 25) return [0.42 + n, 0.4 + n, 0.42 + n];
    if (h < 1) return [0.76 + n, 0.68 + n, 0.45];
    if (h > 8) return [0.45 + n, 0.55 + n, 0.36];
    return [0.25 + n, 0.47 + n * 2 + Math.sin(x * 0.09) * 0.04, 0.2];
  };
  const v = (x, z) => [x, height(x, z), z];
  for (let x = -edge; x < edge; x += step) for (let z = -edge; z < edge; z += step) {
    const a = v(x, z), b = v(x, z + step), c = v(x + step, z + step), d = v(x + step, z);
    tri(out, a, b, c, ground(x + 1, z + 2)); tri(out, a, c, d, ground(x + 3, z + 1));
  }
  const addBox = (min, max, col) => {
    const [x0, y0, z0] = min, [x1, y1, z1] = max, shade = (k) => col.map(c => c * k);
    quad(out, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    quad(out, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], col);
    quad(out, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], shade(0.92));
    quad(out, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], shade(0.92));
    quad(out, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], shade(1.08));
  };
  for (const s of world.structures) {
    addBox(s.min, s.max, s.color);
    const w = s.max[0] - s.min[0], d = s.max[2] - s.min[2], h = s.max[1] - s.min[1];
    if (h < 1) { // roof: parapet and a glowing trim
      addBox([s.min[0] - 0.05, s.min[1] - 0.12, s.min[2] - 0.05], [s.max[0] + 0.05, s.min[1], s.max[2] + 0.05], [0.1, 0.85, 0.75]);
    } else if (w > 1.6 && d < 1 || d > 1.6 && w < 1) { // lit windows on walls
      const alongX = w > d, len = alongX ? w : d, floor = s.min[1] + 1;
      for (let p = 0.8; p + 0.9 < len; p += 2.2) {
        const lit = r() < 0.5 ? [1, 0.82, 0.45] : [0.35, 0.6, 0.8];
        if (alongX) addBox([s.min[0] + p, floor + 1, s.min[2] - 0.03], [s.min[0] + p + 0.9, floor + 2.1, s.max[2] + 0.03], lit);
        else addBox([s.min[0] - 0.03, floor + 1, s.min[2] + p], [s.max[0] + 0.03, floor + 2.1, s.min[2] + p + 0.9], lit);
      }
    } else if (h > 8) { // tower bands
      for (let y = s.min[1] + 3; y < s.max[1] - 1; y += 3) addBox([s.min[0] - 0.05, y, s.min[2] - 0.05], [s.max[0] + 0.05, y + 0.25, s.max[2] + 0.05], [0.95, 0.2, 0.7]);
    }
  }
  // Dirt roads from the central tower to every location, lined with lamps.
  const hub = POIS.find(p => p.x === 0 && p.z === 0);
  for (const p of POIS) {
    if (p === hub) continue;
    const len = Math.hypot(p.x, p.z), ux = p.x / len, uz = p.z / len, px = -uz * 1.7, pz = ux * 1.7;
    const at = (d, side) => { const x = ux * d + px * side, z = uz * d + pz * side; return [x, terrain(x, z) + 0.12, z]; };
    for (let d = 6; d < len - 4; d += 2) {
      const shade = 0.93 + r() * 0.12;
      quad(out, at(d, -1), at(d, 1), at(d + 2.05, 1), at(d + 2.05, -1), [0.55 * shade, 0.43 * shade, 0.29 * shade]);
    }
    for (let d = 30; d < len - 30; d += 22) {
      const [x, y, z] = at(d, d % 44 < 22 ? 1.7 : -1.7);
      addBox([x - 0.09, y - 0.3, z - 0.09], [x + 0.09, y + 3.2, z + 0.09], [0.16, 0.17, 0.22]);
      addBox([x - 0.28, y + 3.2, z - 0.28], [x + 0.28, y + 3.55, z + 0.28], [1, 0.86, 0.5]);
    }
  }
  // Rooftop vents, antennas and signs.
  for (const s of world.structures) {
    const w = s.max[0] - s.min[0], d = s.max[2] - s.min[2];
    if (s.max[1] - s.min[1] >= 1 || w < 6 || d < 6) continue;
    const x = s.min[0] + 1.2 + r() * (w - 2.8), z = s.min[2] + 1.2 + r() * (d - 2.8), y = s.max[1];
    addBox([x, y, z], [x + 1.1, y + 0.55, z + 0.9], [0.55, 0.58, 0.66]);
    if (r() < 0.6) { addBox([s.min[0] + 0.6, y, s.min[2] + 0.6], [s.min[0] + 0.7, y + 2.4, s.min[2] + 0.7], [0.2, 0.2, 0.25]); addBox([s.min[0] + 0.52, y + 2.4, s.min[2] + 0.52], [s.min[0] + 0.78, y + 2.65, s.min[2] + 0.78], [1, 0.2, 0.35]); }
    if (r() < 0.5) addBox([s.min[0] + 1.5, y, s.max[2] - 0.25], [s.max[0] - 1.5, y + 0.8, s.max[2] - 0.1], r() < 0.5 ? [1, 0.2, 0.65] : [0.1, 0.9, 0.85]);
  }
  // Decorative grass, flowers and pebbles (no collision).
  for (let i = 0; i < 2600; i++) {
    const x = (r() * 2 - 1) * HALF, z = (r() * 2 - 1) * HALF;
    if (POIS.some(p => Math.hypot(x - p.x, z - p.z) < 25)) continue;
    const y = terrain(x, z), s = 0.25 + r() * 0.35;
    const col = r() < 0.06 ? [0.95, 0.5 + r() * 0.4, 0.8] : [0.28, 0.6 + r() * 0.15, 0.2];
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + r(), dx = Math.cos(a) * 0.14, dz = Math.sin(a) * 0.14;
      tri(out, [x - dx, y, z - dz], [x + dx, y, z + dz], [x, y + s, z], col);
      tri(out, [x + dx, y, z + dz], [x - dx, y, z - dz], [x, y + s, z], col);
    }
  }
  return out;
}

export function drawProps(R, world, eye, shakes, now) {
  for (const p of world.props.values()) {
    if (Math.hypot(p.x - eye[0], p.z - eye[2]) > 260) continue;
    const s = p.s, shake = (shakes.get(p.id) || 0) > now ? Math.sin(now * 60) * 0.12 : 0, x = p.x + shake;
    if (p.type === 'tree') {
      const hue = (p.id % 5) * 0.025, sway = Math.sin(now * 1.4 + p.id) * 0.07 * s;
      R.add('cyl', x, p.y + 1.3 * s, p.z, 0.55 * s, 2.8 * s, 0.55 * s, [0.42, 0.28, 0.17]);
      if (p.id % 3) for (let i = 0; i < 3; i++) R.add('cone', x + sway * (i + 1) / 2, p.y + (2.6 + i) * s, p.z, (2.8 - i * 0.7) * s, 1.9 * s, (2.8 - i * 0.7) * s, [0.1 + hue, 0.4 + i * 0.06, 0.26], p.id + i);
      else {
        R.add('ball', x + sway, p.y + 3.4 * s, p.z, 2.8 * s, 2.5 * s, 2.8 * s, [0.3 + hue, 0.58, 0.2], p.id);
        R.add('ball', x + 0.7 * s + sway * 1.6, p.y + 4.3 * s, p.z, 1.7 * s, 1.6 * s, 1.7 * s, [0.4 + hue, 0.66, 0.22], p.id);
      }
    } else if (p.type === 'rock') {
      R.add('ball', x, p.y + 0.5 * s, p.z, 2.4 * s, 2 * s, 2.1 * s, [0.52, 0.53, 0.6], p.id);
      R.add('ball', x + 0.8 * s, p.y + 0.2 * s, p.z + 0.5 * s, 1.2 * s, 1 * s, 1.2 * s, [0.44, 0.45, 0.52], p.id * 2);
    } else {
      R.add('box', x, p.y + 0.55 * s, p.z, 2.6 * s, 0.9 * s, 1.5 * s, [0.2, 0.52, 0.6], p.id, 0, 0.08);
      R.add('box', x, p.y + 1.15 * s, p.z, 1.3 * s, 0.6 * s, 1.35 * s, [0.75, 0.35, 0.2], p.id);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const c = Math.cos(p.id), n = Math.sin(p.id), lx = a * 0.85 * s, lz = b * 0.75 * s;
        R.add('cyl', x + c * lx + n * lz, p.y + 0.35 * s, p.z - n * lx + c * lz, 0.7 * s, 0.35 * s, 0.7 * s, [0.08, 0.08, 0.1], p.id, Math.PI / 2);
      }
    }
  }
}

export function drawPiece(R, b, shape = 'box') {
  const base = MATERIALS[b.mat].color, k = 0.6 + 0.4 * Math.max(0, b.hp / b.max), c = shape === 'ghost' ? [0.3, 0.9, 1] : base.map(v => v * k);
  const x = b.gx * CELL, z = b.gz * CELL, glow = shape === 'ghost' ? 1 : 0, trim = c.map(v => v * 0.6);
  if (b.type === 'ramp') {
    const len = Math.hypot(CELL, LEVEL), a = Math.atan2(LEVEL, CELL), yaw = b.rot * Math.PI / 2;
    R.add(shape, x + 2, b.base + LEVEL / 2 - 0.08, z + 2, CELL - 0.05, 0.2, len, c, yaw, -a, 0, glow);
    if (shape === 'box') for (let i = -2; i <= 2; i++)
      R.add('box', x + 2 + Math.sin(yaw) * i * 0.75, b.base + LEVEL / 2 + i * 0.6 + 0.04, z + 2 + Math.cos(yaw) * i * 0.75, CELL - 0.1, 0.07, 0.18, trim, yaw, -a);
  } else if (b.type === 'floor') {
    R.add(shape, x + 2, b.base - 0.15, z + 2, CELL, 0.28, CELL, c, 0, 0, 0, glow);
    if (shape === 'box') R.add('box', x + 2, b.base - 0.14, z + 2, CELL - 0.5, 0.31, 0.2, trim);
  } else {
    const wx = b.rot ? x + CELL : x + 2, wz = b.rot ? z + 2 : z + CELL, yaw = b.rot ? Math.PI / 2 : 0;
    R.add(shape, wx, b.base + LEVEL / 2, wz, CELL, LEVEL, 0.3, c, yaw, 0, 0, glow);
    if (shape === 'box') {
      for (const dy of [0.12, LEVEL / 2, LEVEL - 0.12]) R.add('box', wx, b.base + dy, wz, CELL + 0.02, 0.14, 0.38, trim, yaw);
      R.add('box', wx, b.base + LEVEL / 2, wz, 0.14, LEVEL * 1.2, 0.36, trim, yaw, 0, 0.9);
    }
  }
}

const TEAM = [[0.1, 0.85, 0.75], [0.95, 0.25, 0.6], [1, 0.7, 0.1], [0.3, 0.5, 1], [1, 0.35, 0.2], [0.55, 0.9, 0.2], [0.7, 0.4, 1], [0.9, 0.9, 0.95]];

export function drawWeapon(R, id, x, y, z, yaw, pitch) {
  const col = WEAPONS[id]?.color || HEALS[id]?.color;
  if (!col) return;
  const f = (d, up) => [x + Math.sin(yaw) * Math.cos(pitch) * d, y + Math.sin(pitch) * d + up, z + Math.cos(yaw) * Math.cos(pitch) * d];
  const box = (d, up, w, h, l, c, glow) => { const p = f(d, up); R.add('box', ...p, w, h, l, c, yaw, -pitch, 0, glow); };
  if (id === 'pickaxe') { box(0.2, 0, 0.08, 0.08, 0.9, [0.4, 0.28, 0.18]); box(0.62, 0, 0.1, 0.55, 0.12, col); return; }
  if (HEALS[id]) { box(0.15, 0, 0.3, 0.3, 0.3, col, 0.4); return; }
  const len = { pistol: 0.35, smg: 0.6, rifle: 0.95, shotgun: 0.85, sniper: 1.3 }[id];
  box(len / 2, 0, 0.13, 0.17, len, [0.14, 0.15, 0.19]);
  box(len / 2, 0.095, 0.14, 0.03, len * 0.8, col, 0.6);
  box(len * 0.3, -0.14, 0.09, 0.2, 0.12, [0.1, 0.1, 0.13]);
  if (id === 'sniper') box(len * 0.45, 0.17, 0.09, 0.09, 0.35, [0.08, 0.08, 0.1]);
}

// a: {x,y,z,yaw,pitch,team,crouch,glide,weapon,phase,moving,recoil,air}
export function drawPlayer(R, a) {
  const color = TEAM[(a.team - 1) % TEAM.length], dark = [0.16, 0.17, 0.24], skin = [0.95, 0.72, 0.55];
  const s = Math.sin(a.yaw), c = Math.cos(a.yaw), low = a.crouch ? 0.38 : 0;
  const at = (lx, ly, lz) => [a.x + c * lx + s * lz, a.y + ly, a.z - s * lx + c * lz];
  const part = (shape, lx, ly, lz, w, h, d, col, pitch = 0, glow = 0) => R.add(shape, ...at(lx, ly, lz), w, h, d, col, a.yaw, pitch, 0, glow);
  // limb hanging from a pivot and swinging forwards/back
  const limb = (lx, ly, lz, len, w, swing, col) => part('box', lx, ly - Math.cos(swing) * len / 2, lz - Math.sin(swing) * len / 2, w, len, w, col, swing);
  const walk = a.air ? 0.5 : a.moving ? Math.sin(a.phase) * 0.75 : 0;
  const bob = a.moving && !a.air ? Math.abs(Math.cos(a.phase)) * 0.06 : Math.sin(a.phase * 0.15) * 0.012;
  for (const side of [-1, 1]) {
    limb(side * 0.16, 0.88 - low, 0, 0.88 - low, 0.24, walk * side + (a.crouch ? -0.35 : 0), dark);
    part('box', side * 0.16, 0.08, 0.05 - Math.sin(walk * side) * (0.88 - low), 0.27, 0.16, 0.36, [0.09, 0.09, 0.12]);
  }
  const lean = a.crouch ? 0.3 : a.moving ? 0.08 : 0;
  part('box', 0, 1.2 - low + bob, 0, 0.58, 0.66, 0.34, color, lean);
  part('box', 0, 0.9 - low + bob, 0, 0.5, 0.14, 0.32, dark);
  part('box', 0, 1.22 - low + bob, -0.25, 0.4, 0.46, 0.18, dark);                    // backpack
  part('box', 0, 1.3 - low + bob, 0.18, 0.3, 0.07, 0.02, [0.9, 1, 1], lean, 1);     // chest light
  const head = 1.73 - low + bob;
  part('box', 0, head, 0.02, 0.38, 0.36, 0.36, skin);
  part('box', 0, head + 0.15, -0.01, 0.43, 0.16, 0.42, color);                      // helmet
  part('box', 0, head + 0.02, 0.21, 0.32, 0.09, 0.03, [0.2, 0.95, 1], 0, 1);        // visor
  // arms: right arm aims with the weapon
  const aim = -Math.PI / 2 - a.pitch * 0.9;
  const swing = a.weapon === 'pickaxe' ? -0.5 - (a.recoil || 0) * 8 : aim + (a.recoil || 0);
  limb(-0.4, 1.46 - low + bob, 0, 0.62, 0.17, swing, color);
  limb(0.4, 1.46 - low + bob, 0, 0.62, 0.17, a.weapon === 'pickaxe' ? walk : aim * 0.82, color);
  const hand = at(-0.34, 1.46 - low + bob - Math.cos(swing) * 0.6, -Math.sin(swing) * 0.6);
  drawWeapon(R, a.weapon || 'pickaxe', ...hand, a.yaw, a.pitch - (a.recoil || 0));
  if (a.recoil > 0.1 && WEAPONS[a.weapon]?.mag) {
    const reach = { pistol: 0.45, smg: 0.7, rifle: 1.05, shotgun: 0.95, sniper: 1.4 }[a.weapon], cp = Math.cos(a.pitch);
    const tip = [hand[0] + Math.sin(a.yaw) * cp * reach, hand[1] + Math.sin(a.pitch) * reach, hand[2] + Math.cos(a.yaw) * cp * reach];
    R.add('ball', ...tip, 0.3, 0.3, 0.3, [1, 0.8, 0.3], a.recoil * 40, 0, 0, 1);
    for (const roll of [0, 1.57]) R.add('box', ...tip, 0.62, 0.07, 0.07, [1, 0.95, 0.7], a.yaw, 0, roll + a.recoil * 20, 1);
  }
  if (a.glide) {
    for (const side of [-1, 1]) {
      R.add('box', ...at(side * 1.1, 2.75, 0), 2.2, 0.08, 1.2, color, a.yaw, 0, -side * 0.22, 0.25);
      R.add('box', ...at(side * 0.55, 2.2, 0), 0.04, 1.1, 0.04, dark, a.yaw, 0, side * 0.9);
    }
  }
}

export function drawLoot(R, loot, eye, time) {
  for (const l of loot.values()) {
    if (Math.hypot(l.x - eye[0], l.z - eye[2]) > 90) continue;
    const id = l.item.id, y = l.y + 0.55 + Math.sin(time * 2 + l.lid) * 0.1, spin = time * 1.4 + l.lid;
    const col = WEAPONS[id]?.color || HEALS[id]?.color || [1, 0.85, 0.2];
    R.add('cyl', l.x, l.y + 0.04, l.z, 0.9, 0.06, 0.9, col, 0, 0, 0, 0.7);
    if (WEAPONS[id]) drawWeapon(R, id, l.x - Math.sin(spin) * 0.4, y, l.z - Math.cos(spin) * 0.4, spin, 0);
    else R.add('box', l.x, y, l.z, 0.35, 0.35, 0.35, col, spin, 0.5, 0.5, 0.45);
    R.add('ghost', l.x, l.y + 1.6, l.z, 0.1, 3.2, 0.1, col, 0, 0, 0, 1);
  }
}

export function drawStorm(R, storm, eye, time) {
  const n = 120, len = 2 * Math.PI * storm.r / n;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, x = storm.x + Math.sin(a) * storm.r, z = storm.z + Math.cos(a) * storm.r;
    if (Math.hypot(x - eye[0], z - eye[2]) > 320) continue;
    R.add('ghost', x, 30, z, len * 1.01, 70, 0.2, [0.55, 0.2, 1], a, 0, 0, 1);
    if (i % 2 === 0) R.add('ghost', x, (time * 9 + i * 7) % 50, z, len, 0.7, 0.4, [0.9, 0.55, 1], a, 0, 0, 1);
  }
}
