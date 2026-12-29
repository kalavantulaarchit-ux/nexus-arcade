// Light Trails: a small server-authoritative online arena.
import { recordResult } from './db.js';

export const W = 64, H = 40;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const COLORS = ['#0ff0c8', '#ff2bd6', '#ffd000', '#4d8dff', '#ff5a36', '#9dff3d'];

export class Trails {
  constructor(onClose) {
    this.onClose = onClose;
    this.riders = [];
    this.state = 'waiting';
    this.timer = 4;
    this.interval = setInterval(() => {
      try { this.tick(); } catch (e) { console.error('trails error', e); this.close(); }
    }, 90);
  }
  get joinable() { return this.state === 'waiting' && this.riders.length < 6; }
  add(user, socket) {
    const r = { userId: user.id, name: user.username, socket, dir: 1, alive: true, cells: [] };
    this.riders.push(r);
    return r;
  }
  remove(r) {
    r.socket = null;
    r.alive = false;
    if (this.state === 'waiting') this.riders.splice(this.riders.indexOf(r), 1);
    if (!this.riders.some(x => x.socket)) this.close();
  }
  turn(r, dir) {
    if (Number.isInteger(dir) && dir >= 0 && dir < 4 && (dir + 2) % 4 !== r.moved) r.dir = dir;
  }
  start() {
    let n = 1;
    while (this.riders.length < 4) this.riders.push({ name: 'BOT ' + n++, bot: true, socket: null, alive: true, cells: [] });
    this.humans = this.riders.filter(r => !r.bot).length;
    this.grid = new Uint8Array(W * H);
    const spots = [[8, 8, 1], [W - 9, H - 9, 3], [W - 9, 8, 2], [8, H - 9, 0], [W / 2, 5, 2], [W / 2, H - 6, 0]];
    this.riders.forEach((r, i) => {
      [r.x, r.y, r.dir] = spots[i];
      r.moved = r.dir;
      r.cells = [[r.x, r.y]];
      this.grid[r.y * W + r.x] = i + 1;
    });
    this.state = 'playing';
  }
  free(x, y) { return x >= 0 && y >= 0 && x < W && y < H && !this.grid[y * W + x]; }
  botTurn(r) {
    const score = (d) => {
      let n = 0, x = r.x, y = r.y;
      while (n < 12 && this.free(x + DIRS[d][0], y + DIRS[d][1])) { x += DIRS[d][0]; y += DIRS[d][1]; n++; }
      return n;
    };
    const options = [r.dir, (r.dir + 1) % 4, (r.dir + 3) % 4];
    if (score(r.dir) < 3 || Math.random() < 0.04) r.dir = options.sort((a, b) => score(b) - score(a) + (Math.random() - 0.5))[0];
  }
  tick() {
    if (this.state === 'waiting') {
      this.timer -= 0.09;
      this.send(null);
      if (this.timer <= 0) this.start();
      return;
    }
    if (this.state === 'over') { if ((this.timer -= 0.09) <= 0) this.close(); return; }
    const alive = this.riders.filter(r => r.alive);
    for (const r of alive) {
      if (r.bot) this.botTurn(r);
      r.moved = r.dir;
      r.nx = r.x + DIRS[r.dir][0];
      r.ny = r.y + DIRS[r.dir][1];
    }
    const dead = alive.filter(r => !this.free(r.nx, r.ny) || alive.some(o => o !== r && o.nx === r.nx && o.ny === r.ny));
    for (const r of dead) r.alive = false;
    const added = [];
    this.riders.forEach((r, i) => {
      if (!r.alive) return;
      r.x = r.nx; r.y = r.ny;
      this.grid[r.y * W + r.x] = i + 1;
      r.cells.push([r.x, r.y]);
    });
    const left = this.riders.filter(r => r.alive);
    for (const r of dead) this.finish(r, left.length + 1, false);
    if (left.length <= 1) {
      this.state = 'over';
      this.timer = 4;
      if (left[0]) this.finish(left[0], 1, true);
      this.winner = left[0]?.name || null;
    }
    this.send(added);
  }
  finish(r, placement, won) {
    if (r.done || r.bot) return;
    r.done = true;
    const reward = recordResult(r.userId, { game: 'trails', placement, players: this.riders.length, humans: this.humans, won, score: r.cells.length });
    r.socket?.send({ t: 'trails.result', placement, won, ...reward });
  }
  send() {
    const riders = this.riders.map((r, i) => ({ name: r.name, color: COLORS[i], alive: r.alive, cells: r.cells }));
    for (const r of this.riders) r.socket?.send({
      t: 'trails.state', state: this.state, w: W, h: H, you: this.riders.indexOf(r),
      time: Math.ceil(this.timer), winner: this.winner, riders,
    });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.interval);
    this.onClose(this);
  }
}
