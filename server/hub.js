// Presence, chat, parties and matchmaking.
import { randomInt } from 'node:crypto';
import { Match } from './match.js';
import { Trails } from './trails.js';
import { get } from './db.js';
import { limit } from './api.js';
import { MAX_PLAYERS } from '../shared/game.js';

const code = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');

export class Hub {
  constructor() {
    this.clients = new Map();   // userId -> Set of client
    this.parties = new Map();   // code -> {code, leader, members:Set<userId>}
    this.matches = new Set();
    this.arenas = new Set();
    this.history = [];
  }

  sendTo(userId, msg) { for (const c of this.clients.get(userId) || []) c.socket.send(msg); }
  status(userId) {
    const set = this.clients.get(userId);
    if (!set) return 'offline';
    return [...set].some(c => c.match) ? 'in a match' : 'online';
  }
  partyOf(userId) { return [...this.parties.values()].find(p => p.members.has(userId)); }

  connect(socket, user) {
    const client = { socket, user, match: null, player: null, arena: null, rider: null };
    if (!this.clients.has(user.id)) this.clients.set(user.id, new Set());
    this.clients.get(user.id).add(client);
    socket.on('message', (text) => {
      try {
        const m = JSON.parse(text);
        if (!m || typeof m.t !== 'string') return;
        if (m.t !== 'br.input' && !limit('ws:' + user.id, 60, 2000)) return;
        this.handle(client, m);
      } catch (e) {
        console.error('bad message', e.message);
      }
    });
    socket.on('close', () => this.disconnect(client));
    socket.send({ t: 'hello', chat: this.history });
    this.sendParty(user.id);
  }

  disconnect(client) {
    this.leaveMatch(client);
    this.leaveArena(client);
    const set = this.clients.get(client.user.id);
    set?.delete(client);
    if (set && !set.size) {
      this.clients.delete(client.user.id);
      // Short grace period so a page reload does not break the party.
      setTimeout(() => { if (!this.clients.has(client.user.id)) this.leaveParty(client.user.id); }, 8000).unref();
    }
  }

  sendParty(userId) {
    const p = this.partyOf(userId);
    this.sendTo(userId, {
      t: 'party', party: p && {
        code: p.code, leader: p.leader === userId,
        members: [...p.members].map(id => get('SELECT username FROM users WHERE id=?', id)?.username),
      },
    });
  }
  updateParty(p) { for (const id of p.members) this.sendParty(id); }

  leaveParty(userId) {
    const p = this.partyOf(userId);
    if (!p) return;
    p.members.delete(userId);
    if (p.leader === userId) p.leader = p.members.values().next().value;
    if (!p.members.size) this.parties.delete(p.code);
    else this.updateParty(p);
    this.sendParty(userId);
  }

  joinMatch(client, match) {
    if (client.match === match) return;
    this.leaveMatch(client);
    if (!match.joinable) return client.socket.send({ t: 'error', message: 'That match has already started or is full' });
    if ([...match.players.values()].some(p => p.userId === client.user.id)) return client.socket.send({ t: 'error', message: 'This account is already in that lobby. Use another account.' });
    client.match = match;
    client.player = match.addPlayer({ user: client.user, socket: client.socket, party: this.partyOf(client.user.id)?.code });
    client.player.client = client;
  }
  leaveMatch(client) {
    const { match, player } = client;
    if (!match) return;
    client.match = client.player = null;
    match.removePlayer(player);
  }
  leaveArena(client) {
    const { arena, rider } = client;
    if (!arena) return;
    client.arena = client.rider = null;
    arena.remove(rider);
  }

  newMatch(options) {
    const match = new Match({ ...options, code: code(), onClose: (m) => {
      this.matches.delete(m);
      for (const p of m.players.values()) if (p.client?.match === m) { p.client.match = p.client.player = null; p.socket?.send({ t: 'br.closed' }); }
    } });
    this.matches.add(match);
    return match;
  }

  // The leader (or a lone player) pulls their whole party into a match.
  enter(client, match) {
    const party = this.partyOf(client.user.id);
    this.joinMatch(client, match);
    if (!party || party.leader !== client.user.id || client.match !== match) return;
    for (const id of party.members) {
      if (id === client.user.id) continue;
      const other = [...(this.clients.get(id) || [])][0];
      if (other && !other.match && match.joinable) {
        other.socket.send({ t: 'br.summon' });
        this.joinMatch(other, match);
      }
    }
  }

  handle(client, m) {
    const { user, socket } = client;
    const error = (message) => socket.send({ t: 'error', message });
    switch (m.t) {
      case 'chat': {
        const text = String(m.text || '').trim().slice(0, 200);
        if (!text) return;
        if (!limit('chat:' + user.id, 6, 8000)) return error('You are sending messages too fast');
        const msg = { t: 'chat', scope: m.scope === 'party' ? 'party' : 'global', from: user.username, text, ts: Date.now() };
        if (msg.scope === 'party') {
          const p = this.partyOf(user.id);
          if (!p) return error('Join a party first');
          for (const id of p.members) this.sendTo(id, msg);
        } else {
          this.history.push(msg);
          if (this.history.length > 40) this.history.shift();
          for (const id of this.clients.keys()) this.sendTo(id, msg);
        }
        return;
      }
      case 'party.create': {
        this.leaveParty(user.id);
        const p = { code: code(), leader: user.id, members: new Set([user.id]) };
        this.parties.set(p.code, p);
        return this.updateParty(p);
      }
      case 'party.join': {
        const p = this.parties.get(String(m.code || '').toUpperCase().trim());
        if (!p) return error('No party with that code');
        if (p.members.size >= 4 && !p.members.has(user.id)) return error('That party is full');
        if (!p.members.has(user.id)) this.leaveParty(user.id);
        p.members.add(user.id);
        return this.updateParty(p);
      }
      case 'party.leave': return this.leaveParty(user.id);
      case 'party.invite': {
        const id = Number(m.id);
        const friends = get('SELECT 1 FROM friends WHERE accepted=1 AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))', user.id, id, id, user.id);
        if (!friends || !this.clients.has(id)) return error('That friend is not online');
        let p = this.partyOf(user.id);
        if (!p) { this.handle(client, { t: 'party.create' }); p = this.partyOf(user.id); }
        this.sendTo(id, { t: 'party.invite', from: user.username, code: p.code });
        return socket.send({ t: 'toast', message: 'Invite sent' });
      }
      case 'br.play': {
        const party = this.partyOf(user.id);
        if (party && party.leader !== user.id) return error('Only the party leader can start matchmaking');
        const mode = ['solo', 'duos', 'squads'].includes(m.mode) ? m.mode : 'solo';
        const size = party?.members.size || 1;
        let match = !m.private && [...this.matches].find(x => !x.private && x.mode === mode && x.fillBots === !!m.bots
          && x.joinable && x.players.size + size <= MAX_PLAYERS);
        match ||= this.newMatch({ mode, isPrivate: !!m.private, bots: !!m.bots });
        return this.enter(client, match);
      }
      case 'br.join': {
        const match = [...this.matches].find(x => x.code === String(m.code || '').toUpperCase().trim());
        return match ? this.enter(client, match) : error('No lobby with that code');
      }
      case 'br.sync': return client.match?.broadcastLobby();
      case 'br.start': return client.match?.requestStart(client.player);
      case 'br.leave': return this.leaveMatch(client);
      case 'br.input': return client.match?.onInput(client.player, m);
      case 'br.act': return client.match?.onAction(client.player, m);
      case 'trails.join': {
        this.leaveArena(client);
        let arena = [...this.arenas].find(a => a.joinable);
        if (!arena) {
          arena = new Trails((a) => this.arenas.delete(a));
          this.arenas.add(arena);
        }
        client.arena = arena;
        client.rider = arena.add(user, socket);
        return;
      }
      case 'trails.turn': return client.arena?.turn(client.rider, m.dir);
      case 'trails.leave': return this.leaveArena(client);
    }
  }
}
