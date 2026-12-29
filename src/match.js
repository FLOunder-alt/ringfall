// One Durable Object per match: lobby, 10 Hz simulation, then it shuts itself down.
import { DurableObject } from 'cloudflare:workers';
import { Sim } from './sim.js';
import { BOT_NAMES } from './bots.js';

const TICK = 100;            // ms
const PLAYERS = 16;          // people plus bots
const PUBLIC_COUNTDOWN = 8;  // seconds
const LOBBY_LIMIT = 300;     // seconds before an unstarted private lobby is closed
const SILENT_LIMIT = 30;     // seconds without a message before a player is dropped

export class MatchRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.reset();
  }

  reset() {
    clearInterval(this.timer);
    this.timer = null;
    this.sim = null;
    this.state = 'lobby';
    this.clients = new Map();   // socket -> { id, name, seen, count }
    this.nextId = 1;
    this.countdown = PUBLIC_COUNTDOWN;
    this.waited = 0;
    this.bots = true;
    this.name = '';
    this.isPublic = false;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const room = url.searchParams.get('name_of_room') || '';
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();

    if (this.state !== 'lobby' || this.clients.size >= PLAYERS) {
      server.send(JSON.stringify({ t: 'busy', why: this.state === 'lobby' ? 'That room is full.' : 'A match is already running in that room.' }));
      server.close(1000, 'busy');
      return new Response(null, { status: 101, webSocket: client });
    }

    this.name = room;
    this.isPublic = room.startsWith('public-');
    this.clients.set(server, { id: null, name: '', seen: Date.now(), count: 0, window: 0 });
    server.addEventListener('message', (e) => this.onMessage(server, e.data));
    server.addEventListener('close', () => this.leave(server));
    server.addEventListener('error', () => this.leave(server));
    if (!this.timer) this.timer = setInterval(() => this.lobbyTick(), 1000);
    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, msg) {
    try {
      ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
    } catch {
      // The socket is already closing; its close event will clean up.
    }
  }

  onMessage(ws, data) {
    const c = this.clients.get(ws);
    if (!c || typeof data !== 'string' || data.length > 2000) return;
    const now = Date.now();
    // Flood guard: a normal client sends about 10 messages a second.
    if (now - c.window >= 1000) {
      c.window = now;
      c.count = 0;
    }
    if (++c.count > 30) return;
    c.seen = now;

    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join' && c.id === null) {
      c.id = this.nextId++;
      c.name = String(m.name || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 16) || `Player${c.id}`;
      this.sendLobby();
    } else if (m.t === 'start' && this.state === 'lobby' && !this.isPublic && c.id === this.host()) {
      this.bots = m.bots !== false;
      this.start();
    } else if (m.t === 'u' && this.state === 'running') {
      const fix = this.sim.applyInput(c.id, m);
      if (fix) this.send(ws, { t: 'fix', p: fix });
    }
  }

  joined() {
    return [...this.clients.values()].filter((c) => c.id !== null);
  }

  host() {
    return Math.min(...this.joined().map((c) => c.id));
  }

  sendLobby() {
    const list = this.joined();
    for (const [ws, c] of this.clients) {
      if (c.id === null) continue;
      this.send(ws, {
        t: 'lobby',
        names: list.map((x) => x.name),
        pub: this.isPublic,
        host: c.id === this.host(),
        count: this.isPublic ? this.countdown : null,
      });
    }
  }

  lobbyTick() {
    if (this.state !== 'lobby' || !this.joined().length) return;
    this.waited++;
    if (this.isPublic) {
      this.countdown--;
      if (this.countdown <= 0) return this.start();
      this.sendLobby();
    } else if (this.waited > LOBBY_LIMIT) {
      for (const ws of this.clients.keys()) ws.close(1000, 'lobby timed out');
      this.reset();
    }
  }

  start() {
    clearInterval(this.timer);
    this.state = 'running';
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const sim = (this.sim = new Sim(seed));
    const people = this.joined();
    for (const c of people) {
      sim.addPlayer(c.id, c.name);
      c.seen = Date.now();
    }
    // With bots switched off, a lone player still gets opponents.
    if (this.bots || people.length < 2) {
      const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      for (let i = people.length; i < PLAYERS; i++) sim.addPlayer(this.nextId++, names[i % names.length], true);
    }
    const roster = [...sim.players.values()].map((p) => [p.id, p.name, p.bot ? 1 : 0]);
    for (const [ws, c] of this.clients) {
      if (c.id === null) {
        ws.close(1000, 'match started');
        this.clients.delete(ws);
        continue;
      }
      const p = sim.players.get(c.id);
      this.send(ws, { t: 'start', seed, you: c.id, players: roster, spawn: [p.x, p.y, p.z, p.yaw] });
    }
    if (this.isPublic) this.ctx.waitUntil(this.env.DIRECTORY.getByName('main').started(this.name));
    this.timer = setInterval(() => this.tick(), TICK);
  }

  tick() {
    const sim = this.sim;
    if (!sim) return;
    const now = Date.now();
    for (const [ws, c] of this.clients) {
      if (now - c.seen > SILENT_LIMIT * 1000) {
        ws.close(1000, 'idle');
        this.leave(ws);
      }
    }
    if (!this.sim) return;
    sim.tick(TICK / 1000);
    this.broadcast();
    if (sim.over) this.finish();
  }

  broadcast() {
    const sim = this.sim;
    const events = sim.drainEvents();
    const common = sim.publicState();
    const shared = events.filter((e) => e.e !== 'loot' && e.e !== 'chip');
    for (const [ws, c] of this.clients) {
      const mine = events.filter((e) => (e.e === 'loot' && e.to === c.id) || (e.e === 'chip' && e.by === c.id));
      this.send(ws, { t: 's', ...common, ev: shared.concat(mine), me: sim.privateState(c.id) });
    }
  }

  finish() {
    const sim = this.sim;
    this.state = 'over';
    clearInterval(this.timer);
    this.timer = null;
    const winner = sim.winner;
    const results = [];
    for (const [ws, c] of this.clients) {
      const p = sim.players.get(c.id);
      if (!p) continue;
      results.push({ name: p.name, kills: p.kills, won: winner === p });
      this.send(ws, { t: 'over', winner: winner ? winner.name : null, won: winner === p, place: p.place || 1, kills: p.kills });
    }
    this.save(results);
    for (const ws of this.clients.keys()) ws.close(1000, 'match over');
    this.reset();
  }

  save(results) {
    if (results.length) this.ctx.waitUntil(this.env.DIRECTORY.getByName('main').record(results));
  }

  leave(ws) {
    const c = this.clients.get(ws);
    if (!c) return;
    this.clients.delete(ws);
    if (this.state === 'running' && c.id !== null) {
      const p = this.sim.players.get(c.id);
      // Leaving early still counts as a match played.
      if (p) this.save([{ name: p.name, kills: p.kills, won: false }]);
      this.sim.remove(c.id);
    }
    if (!this.clients.size) return this.reset();
    if (this.state === 'lobby') this.sendLobby();
    else if (this.sim?.over) this.finish();
  }
}
