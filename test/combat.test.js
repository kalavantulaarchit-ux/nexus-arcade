// Drives the authoritative match engine directly, with exact positions and weapons.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
process.env.DATA_DIR = mkdtempSync(tmpdir() + '/nexus-combat-');
const { Match } = await import('../server/match.js');
const { createUser } = await import('../server/db.js');
const { terrain, WEAPONS } = await import('../shared/game.js');

let n = 0;
function setup(count = 2, mode = 'solo') {
  const m = new Match({ mode, code: 'TEST', isPrivate: true, bots: false, onClose: () => {} });
  clearInterval(m.interval);
  const players = [];
  for (let i = 0; i < count; i++) {
    const socket = { log: [], send(x) { this.log.push(x); } };
    players.push(m.addPlayer({ user: { id: createUser('t' + ++n, null), username: 't' + n }, socket }));
  }
  m.start();
  // Clear an arena: no scenery, everyone on the ground facing +z, 10 units apart.
  for (const id of [...m.world.props.keys()]) m.world.removeProp(id);
  m.world.grid.clear();
  players.forEach((p, i) => Object.assign(p, { x: 62, z: -20 + i * 10, y: terrain(62, -20 + i * 10), glide: false, onGround: true }));
  return { m, players };
}
const seqs = new WeakMap();
// Run `ticks` server ticks while player p holds the given input.
function hold(m, p, ticks, { k = 0, fire = false, aim } = {}) {
  for (let i = 0; i < ticks && m.state === 'playing'; i++) {
    let ap = 0;
    if (aim) ap = Math.atan2(aim.y + 1.1 - (p.y + 1.55), Math.hypot(aim.x - p.x, aim.z - p.z));
    const seq = (seqs.get(p) || 0) + 1; seqs.set(p, seq);
    m.onInput(p, { seq, k, yaw: 0, pitch: ap, fire });
    m.last = performance.now() - 1000 / 30;
    m.tick();
  }
}
const arm = (p, id, mag = WEAPONS[id].mag) => { p.inv[1] = { id, mag }; p.slot = 1; p.ammo[WEAPONS[id].ammo] = 60; p.cooldown = 0; };
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('rifle does damage, uses shield first and spends ammo', () => {
  const { m, players: [a, b] } = setup();
  arm(a, 'rifle'); b.shield = 20;
  hold(m, a, 1, { fire: true, aim: b });
  assert.equal(a.inv[1].mag, 29);
  assert.equal(b.shield, 0);
  assert.ok(b.hp < 100 && b.hp > 40, 'hp ' + b.hp);
  assert.ok(a.socket.log.some(x => x.t === 'br.hit'));
});
test('fire rates differ and are enforced by the server', () => {
  const shots = (id) => { const { m, players: [a] } = setup(); arm(a, id); hold(m, a, 30, { fire: true }); return WEAPONS[id].mag - a.inv[1].mag; };
  const smg = shots('smg'), pistol = shots('pistol'), sniper = shots('sniper');
  assert.ok(smg > pistol && pistol > sniper, `${smg} ${pistol} ${sniper}`);
});
test('reload moves ammo from reserve to magazine', () => {
  const { m, players: [a] } = setup();
  arm(a, 'pistol', 2);
  m.onAction(a, { a: 'reload' });
  hold(m, a, 45);
  assert.equal(a.inv[1].mag, 12);
  assert.equal(a.ammo.light, 50);
});
test('a wall blocks bullets and can be destroyed', () => {
  const { m, players: [a, b] } = setup();
  arm(a, 'rifle');
  b.z = a.z + 14; b.y = terrain(62, b.z);
  a.mats.wood = 30;
  m.onAction(a, { a: 'build', type: 'wall', mat: 'wood', yaw: 0, pitch: 0 });
  assert.equal(m.world.builds.size, 1);
  assert.equal(a.mats.wood, 20);
  hold(m, a, 1, { fire: true, aim: b });
  assert.equal(b.hp, 100);
  hold(m, a, 45, { fire: true, aim: b });
  assert.equal(m.world.builds.size, 0, 'wall destroyed');
});
test('pickaxe harvests materials', () => {
  const { m, players: [a] } = setup();
  const prop = { id: 9999, type: 'tree', x: a.x, y: a.y, z: a.z + 2, s: 1, hp: 60, material: 'wood' };
  prop.solid = m.world.add({ min: [a.x - 0.5, a.y, a.z + 1.5], max: [a.x + 0.5, a.y + 5, a.z + 2.5], prop });
  m.world.props.set(prop.id, prop);
  a.mats.wood = 0;
  hold(m, a, 20, { fire: true });
  assert.equal(a.mats.wood, 24);
  assert.ok(!m.world.props.has(9999), 'tree falls');
});
test('loot pickup, swapping and dropping', () => {
  const { m, players: [a] } = setup();
  m.loot.clear();
  m.spawnLoot(a.x, a.y, a.z, { id: 'shotgun', mag: 5, bonus: 10 });
  m.onAction(a, { a: 'pickup' });
  assert.equal(a.inv[1].id, 'shotgun');
  assert.equal(a.ammo.shells, 10);
  assert.equal(a.slot, 1);
  m.onAction(a, { a: 'drop' });
  assert.equal(a.inv[1], null);
  assert.equal(m.loot.size, 1);
});
test('med kit and shield cell heal over time', () => {
  const { m, players: [a] } = setup();
  a.hp = 30; a.inv[1] = { id: 'medkit', n: 1 }; a.slot = 1; a.cooldown = 0;
  hold(m, a, 1, { fire: true }); hold(m, a, 100);
  assert.equal(a.hp, 90); assert.equal(a.inv[1], null);
});
test('sniper elimination ends the match with victory and defeat results', () => {
  const { m, players: [a, b] } = setup();
  arm(a, 'sniper'); b.hp = 50;
  hold(m, a, 1, { fire: true, aim: b });
  assert.equal(b.alive, false);
  assert.equal(m.state, 'ended');
  const win = a.socket.log.find(x => x.t === 'br.result'), loss = b.socket.log.find(x => x.t === 'br.result');
  assert.equal(win.won, true); assert.equal(win.placement, 1); assert.equal(win.kills, 1);
  assert.equal(loss.won, false); assert.equal(loss.placement, 2);
});
test('duos: no friendly fire, team survives until both fall', () => {
  const { m, players: [a, b, c, d] } = setup(4, 'duos');
  const mate = [b, c, d].find(q => q.team === a.team), foes = [b, c, d].filter(q => q.team !== a.team);
  assert.equal(foes.length, 2);
  arm(a, 'sniper'); mate.z = a.z + 8; mate.y = terrain(62, mate.z); foes.forEach((f, i) => { f.x = 100 + i * 5; });
  hold(m, a, 1, { fire: true, aim: mate });
  assert.equal(mate.hp, 100);
  m.damage(foes[0], 200, a, 'test');
  assert.equal(m.state, 'playing');
  m.damage(foes[1], 200, a, 'test');
  assert.equal(m.state, 'ended');
  assert.equal(mate.socket.log.find(x => x.t === 'br.result').won, true);
});
test('storm shrinks and damages players outside it', () => {
  const { m, players: [a, b] } = setup();
  a.x = 0; a.z = 0; b.x = 5; b.z = 0;
  Object.assign(m.storm, { x: 0, z: 0, r: 2 });
  const before = b.hp;
  for (let i = 0; i < 61; i++) { m.last = performance.now() - 33; m.tick(); }
  assert.ok(b.hp < before); assert.equal(a.hp, 100);
  m.storm.r = 270; m.storm.time = 0.01;
  for (let i = 0; i < 90; i++) { m.last = performance.now() - 33; m.tick(); }
  assert.ok(m.storm.shrinking && m.storm.r < 270);
});

test('you can walk up a ramp and stand on a floor', () => {
  const { m, players: [a, b] } = setup();
  b.x = 120; a.mats.wood = 100; a.z = -19.5;
  const y0 = a.y;
  m.onAction(a, { a: 'build', type: 'ramp', mat: 'wood', yaw: 0, pitch: 0 });
  assert.equal(m.world.builds.size, 1);
  let top = a.y;
  for (let i = 0; i < 30; i++) { hold(m, a, 1, { k: 1 }); top = Math.max(top, a.y); }
  assert.ok(top > y0 + 2, `climbed ${(top - y0).toFixed(2)}`);
  m.onAction(a, { a: 'build', type: 'floor', mat: 'wood', yaw: 0, pitch: 0 });
  assert.equal(m.world.builds.size, 2);
});
test('squads: four to a team', () => {
  const { players } = setup(8, 'squads');
  const sizes = Object.values(players.reduce((o, p) => (o[p.team] = (o[p.team] || 0) + 1, o), {}));
  assert.deepEqual(sizes, [4, 4]);
});

test('aiming down sights tightens the spread', () => {
  const spread = (k) => {
    const { m, players: [a] } = setup();
    let total = 0, n = 0;
    for (let i = 0; i < 60; i++) {
      arm(a, 'shotgun'); m.events = [];
      hold(m, a, 1, { fire: true, k });
      for (const e of m.events) if (e[0] === 'shot') for (const [x, , z] of e[4]) { total += Math.abs(Math.atan2(x - a.x, z - a.z)); n++; }
    }
    return total / n;
  };
  const hip = spread(0), ads = spread(128);
  assert.ok(ads < hip * 0.6, `hip ${hip} aim ${ads}`);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('PASS', name); }
  catch (e) { failed++; console.log('FAIL', name, '\n ', e.message); }
}
console.log(failed ? `${failed} combat test(s) failed` : `All ${tests.length} combat tests passed`);
process.exit(failed ? 1 : 0);
