// The authoritative match: health, inventory, loot, building, the storm ("the ring") and who wins.
// Plain JavaScript with no Cloudflare APIs, so it can be tested with Node.
import {
  generateWorld, rng, clamp, rayBox, stepBody, groundHeight,
  BUILD_COST, EYE, HALF, CELL, LEVEL, DROP_HEIGHT,
} from '../public/shared/world.js';
import { WEAPONS, CONSUMABLES, AMMO, HELD, SLOTS, isGun, damageOf, reloadOf, chestLoot, ammoPack } from '../public/shared/items.js';
import { thinkBot } from './bots.js';

// [seconds waiting, seconds shrinking, end radius, damage per second]
export const RING_STAGES = [
  [60, 45, 210, 1],
  [40, 35, 115, 3],
  [30, 30, 58, 5],
  [25, 25, 22, 8],
  [20, 25, 0, 12],
];
const START_RADIUS = 490;

const r2 = (n) => Math.round(n * 100) / 100;

export class Sim {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.rand = rng(this.seed ^ 0x9e3779b9);
    this.world = generateWorld(this.seed);
    this.players = new Map();
    this.rockets = [];
    this.nextRocket = 1;
    this.time = 0;
    this.events = [];
    this.over = false;
    this.winner = null;
    this.ring = { x: 0, z: 0, r: START_RADIUS, nx: 0, nz: 0, nr: START_RADIUS, stage: -1, shrinking: false, left: 0, fromX: 0, fromZ: 0, fromR: START_RADIUS };
    this.nextStage();
  }

  addPlayer(id, name, bot = false) {
    const angle = this.rand() * Math.PI * 2, dist = 40 + this.rand() * 230;
    const p = {
      id, name, bot,
      x: clamp(Math.cos(angle) * dist, -HALF + 20, HALF - 20), y: DROP_HEIGHT, z: clamp(Math.sin(angle) * dist, -HALF + 20, HALF - 20), vy: 0,
      yaw: angle, pitch: 0, grounded: false, gliding: true, moving: false,
      hp: 100, shield: 0, alive: true, kills: 0, place: 0,
      slot: 0, wood: 50, stone: 0,
      inv: new Array(SLOTS - 1).fill(null),                       // slots 1..5
      ammo: Object.fromEntries(Object.keys(AMMO).map((k) => [k, 0])),
      nextFire: 0, reloadEnd: 0, useEnd: 0, using: null,
      budget: 20, lastMove: 0, nextBuild: 0,
    };
    this.players.set(id, p);
    return p;
  }

  held(p) {
    return p.slot > 0 ? p.inv[p.slot - 1] : null;
  }

  heldCode(p) {
    return HELD.indexOf(p.slot === 0 ? 'hatchet' : this.held(p)?.k || 'none');
  }

  alive() {
    return [...this.players.values()].filter((p) => p.alive);
  }

  // ---------- the ring and supply drops ----------

  nextStage() {
    const ring = this.ring;
    ring.stage++;
    ring.shrinking = false;
    ring.fromX = ring.x = ring.nx;
    ring.fromZ = ring.z = ring.nz;
    ring.fromR = ring.r = ring.nr;
    const stage = RING_STAGES[ring.stage];
    if (!stage) {
      ring.left = 0;
      return;
    }
    const [wait, , radius] = stage;
    const first = ring.stage === 0;
    ring.left = wait;
    ring.nr = radius;
    // The next circle always sits inside the current one.
    const room = Math.max(0, Math.min(ring.r, HALF * 0.8) - radius);
    const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * room * 0.8;
    ring.nx = clamp(ring.x + Math.cos(a) * d, -HALF * 0.7, HALF * 0.7);
    ring.nz = clamp(ring.z + Math.sin(a) * d, -HALF * 0.7, HALF * 0.7);
    if (!first) this.supplyDrop();
  }

  supplyDrop() {
    const x = r2(this.ring.nx + (this.rand() - 0.5) * 24), z = r2(this.ring.nz + (this.rand() - 0.5) * 24);
    const c = { id: this.world.chests.length + 1, x, y: r2(groundHeight(x, z)), z, open: false, supply: true, at: this.time + 8 };
    this.world.chests.push(c);
    this.events.push({ e: 'drop', c: { ...c } });
  }

  updateRing(dt) {
    const ring = this.ring;
    const stage = RING_STAGES[ring.stage];
    if (!stage) return;
    ring.left -= dt;
    if (ring.shrinking) {
      const k = clamp(1 - ring.left / stage[1], 0, 1);
      ring.x = ring.fromX + (ring.nx - ring.fromX) * k;
      ring.z = ring.fromZ + (ring.nz - ring.fromZ) * k;
      ring.r = ring.fromR + (ring.nr - ring.fromR) * k;
    }
    if (ring.left <= 0) {
      if (ring.shrinking) this.nextStage();
      else {
        ring.shrinking = true;
        ring.left = stage[1];
      }
    }
  }

  ringDamage() {
    const s = RING_STAGES[Math.min(this.ring.stage, RING_STAGES.length - 1)];
    return s ? s[3] : 12;
  }

  // ---------- loot and inventory ----------

  spawnItem(item, x, y, z, from) {
    const it = this.world.addItem({ ...item, id: undefined, x: r2(x), y: r2(y), z: r2(z) });
    this.events.push({ e: 'item', it: { ...it }, from });
    it.ready = this.time + 0.6;
    return it;
  }

  takeItem(it) {
    this.world.items.delete(it.id);
    this.events.push({ e: 'gone', id: it.id });
  }

  // Puts an item on the ground beside a player.
  toss(p, item, angle = p.yaw, dist = 1.8) {
    const x = clamp(p.x - Math.sin(angle) * dist, -HALF, HALF), z = clamp(p.z - Math.cos(angle) * dist, -HALF, HALF);
    const g = groundHeight(x, z);
    const it = this.spawnItem(item, x, p.y > g + 1.5 ? p.y : g, z, [r2(p.x), r2(p.y + 1), r2(p.z)]);
    it.skip = p.id; // don't pick it straight back up
    return it;
  }

  // Returns true if the whole item went into the inventory.
  collect(p, it, manual) {
    if (it.k === 'ammo') {
      const n = Math.min(it.n, AMMO[it.type].max - p.ammo[it.type]);
      if (n <= 0) return false;
      p.ammo[it.type] += n;
      it.n -= n;
      this.note(p, `+${n} ${AMMO[it.type].name} ammo`);
      return it.n <= 0;
    }
    const empty = p.inv.indexOf(null);
    if (CONSUMABLES[it.k]) {
      const max = CONSUMABLES[it.k].stack;
      for (const s of p.inv) {
        if (s?.k !== it.k || s.n >= max) continue;
        const n = Math.min(it.n, max - s.n);
        s.n += n;
        it.n -= n;
        if (!it.n) return true;
      }
      if (empty >= 0) {
        p.inv[empty] = { k: it.k, n: it.n };
        return true;
      }
    } else {
      const owned = p.inv.some((s) => s?.k === it.k && s.r >= it.r);
      if (empty >= 0 && (manual || !owned)) {
        p.inv[empty] = { k: it.k, r: it.r, mag: it.mag };
        if (p.slot === 0 && !p.bot) this.select(p, empty + 1);
        return true;
      }
    }
    // Full: a manual pickup swaps with whatever is in your hands.
    if (manual && p.slot > 0) {
      const old = p.inv[p.slot - 1];
      p.inv[p.slot - 1] = CONSUMABLES[it.k] ? { k: it.k, n: it.n } : { k: it.k, r: it.r, mag: it.mag };
      p.reloadEnd = 0;
      p.using = null;
      if (old) this.toss(p, old);
      return true;
    }
    return false;
  }

  note(p, text) {
    if (!p.bot) this.events.push({ e: 'chip', by: p.id, text });
  }

  pickup(p, id) {
    const it = this.world.items.get(id);
    if (!it || Math.hypot(it.x - p.x, it.z - p.z) > 3 || Math.abs(it.y - p.y) > 2.5) return;
    if (this.collect(p, it, true)) this.takeItem(it);
  }

  autoCollect(p) {
    for (const it of this.world.items.values()) {
      if (Math.abs(it.x - p.x) > 3 || Math.abs(it.z - p.z) > 3) continue;
      const d = Math.hypot(it.x - p.x, it.z - p.z);
      if (it.skip === p.id) {
        if (d > 2.6) it.skip = 0;
        continue;
      }
      if (d > 1.6 || Math.abs(it.y - p.y) > 1.8 || this.time < (it.ready || 0)) continue;
      const before = it.n;
      if (this.collect(p, it, false)) this.takeItem(it);
      else if (it.n !== before) this.events.push({ e: 'item', it: { ...it } });
    }
  }

  openChest(p, c) {
    c.open = true;
    this.events.push({ e: 'chest', id: c.id });
    const loot = chestLoot(this.rand, c.supply);
    const start = this.rand() * 6;
    loot.forEach((item, i) => {
      const a = start + (i / loot.length) * Math.PI * 2;
      this.spawnItem(item, c.x + Math.cos(a) * 1.3, c.y + 0.05, c.z + Math.sin(a) * 1.3, [c.x, c.y + 1, c.z]);
    });
    const [wood, stone] = c.supply ? [120, 80] : [30, 15];
    p.wood = Math.min(999, p.wood + wood);
    p.stone = Math.min(999, p.stone + stone);
    this.note(p, `+${wood} wood, +${stone} stone`);
  }

  // ---------- input from a human client ----------

  applyInput(id, msg) {
    const p = this.players.get(id);
    if (!p || !p.alive || this.over) return null;
    let correction = null;
    const nums = [msg.x, msg.y, msg.z, msg.yaw, msg.pitch];
    if (nums.every(Number.isFinite)) {
      // Movement is predicted by the client; reject teleports and speed hacks.
      p.budget = Math.min(34, p.budget + (this.time - p.lastMove) * 24);
      p.lastMove = this.time;
      const d = Math.hypot(msg.x - p.x, msg.z - p.z);
      if (d <= p.budget + 0.5 && Math.abs(msg.x) <= HALF && Math.abs(msg.z) <= HALF && msg.y >= -4 && msg.y <= DROP_HEIGHT + 10) {
        p.budget -= d;
        p.moving = d > 0.05;
        p.x = msg.x;
        p.y = msg.y;
        p.z = msg.z;
        // Gliding can only restart from a jump pad.
        const launched = msg.y - groundHeight(msg.x, msg.z) > 0.3 && this.world.pads.some((q) => Math.hypot(q.x - msg.x, q.z - msg.z) < 7);
        p.gliding = !!msg.gliding && (p.gliding || launched);
      } else {
        correction = [r2(p.x), r2(p.y), r2(p.z)];
      }
      p.yaw = msg.yaw;
      p.pitch = clamp(msg.pitch, -1.5, 1.5);
    }
    if (Number.isInteger(msg.slot) && msg.slot !== p.slot && msg.slot >= 0 && msg.slot < SLOTS) this.select(p, msg.slot);
    if (Array.isArray(msg.acts)) for (const a of msg.acts.slice(0, 6)) this.act(p, a);
    return correction;
  }

  select(p, slot) {
    p.slot = slot;
    p.reloadEnd = 0;
    p.using = null;
  }

  act(p, a) {
    if (!a || !p.alive) return;
    const slotOk = (i) => Number.isInteger(i) && i >= 1 && i < SLOTS;
    // Sorting the bag is allowed while gliding; everything else is not.
    if (a.a === 'swap' && slotOk(a.i) && slotOk(a.j)) {
      [p.inv[a.i - 1], p.inv[a.j - 1]] = [p.inv[a.j - 1], p.inv[a.i - 1]];
      p.reloadEnd = 0;
      p.using = null;
      return;
    }
    if (p.gliding) return;
    if (a.a === 'fire') this.fire(p, a.d, !!a.aim);
    else if (a.a === 'build') this.build(p, a);
    else if (a.a === 'reload') this.reload(p);
    else if (a.a === 'use') this.use(p);
    else if (a.a === 'pickup') this.pickup(p, a.id);
    else if (a.a === 'drop' && slotOk(a.i) && p.inv[a.i - 1]) {
      const item = p.inv[a.i - 1];
      p.inv[a.i - 1] = null;
      if (p.slot === a.i) this.select(p, a.i);
      this.toss(p, item);
    }
  }

  reload(p) {
    const g = this.held(p);
    if (!g || !isGun(g.k) || p.reloadEnd) return;
    const w = WEAPONS[g.k];
    if (g.mag >= w.mag || p.ammo[w.ammo] <= 0) return;
    p.reloadEnd = this.time + reloadOf(g.k, g.r);
  }

  use(p) {
    const item = this.held(p), c = item && CONSUMABLES[item.k];
    if (!c || p.using) return;
    if (c.hp ? p.hp >= c.cap : p.shield >= c.cap) return;
    p.using = item.k;
    p.useEnd = this.time + c.time;
  }

  build(p, a) {
    if (this.time < p.nextBuild) return;
    const piece = { type: a.type, ix: a.ix, iz: a.iz, l: a.l, r: a.r, mat: a.mat };
    if (!this.world.canPlace(piece) || p[piece.mat] < BUILD_COST) return;
    const cx = (piece.ix + 0.5) * CELL, cz = (piece.iz + 0.5) * CELL;
    if (Math.hypot(cx - p.x, cz - p.z) > CELL * 2.5 || Math.abs(piece.l * LEVEL - p.y) > LEVEL * 2.2) return;
    p[piece.mat] -= BUILD_COST;
    p.nextBuild = this.time + 0.08;
    p.using = null;
    this.world.addPiece(piece);
    this.events.push({ e: 'add', p: piece });
  }

  // ---------- combat ----------

  fire(p, dir, aiming) {
    if (p.reloadEnd) return;
    if (!Array.isArray(dir) || dir.length !== 3 || !dir.every(Number.isFinite)) return;
    const len = Math.hypot(...dir);
    if (len < 0.001) return;
    const item = this.held(p);
    const k = p.slot === 0 ? 'hatchet' : item?.k;
    const w = WEAPONS[k];
    if (!w) return;
    // Shots arrive in 100 ms batches, so allow a little early.
    if (p.nextFire - this.time > 0.15) return;
    const d = { x: dir[0] / len, y: dir[1] / len, z: dir[2] / len };
    const o = { x: p.x, y: p.y + EYE, z: p.z };
    p.using = null;
    const cooldown = () => (p.nextFire = Math.max(p.nextFire, this.time - 0.15) + w.rate);

    if (k === 'hatchet') {
      cooldown();
      this.events.push({ e: 'swing', by: p.id });
      this.strike(p, o, d, w);
      return;
    }
    if (item.mag <= 0) return this.reload(p);
    cooldown();
    if (w.rocket) {
      item.mag--;
      const id = this.nextRocket++;
      this.rockets.push({ id, by: p, dmg: damageOf(k, item.r), x: o.x, y: o.y - 0.15, z: o.z, d, speed: w.rocket, life: 5 });
      this.events.push({ e: 'rocket', id, by: p.id, o: [r2(o.x), r2(o.y - 0.15), r2(o.z)], d: [r2(d.x * w.rocket), r2(d.y * w.rocket), r2(d.z * w.rocket)] });
      if (item.mag === 0) this.reload(p);
      return;
    }
    // A burst gun spends up to three rounds per pull.
    const pellets = w.burst ? Math.min(w.pellets, item.mag) : w.pellets;
    item.mag -= w.burst ? pellets : 1;
    const spread = w.spread * (aiming ? 0.35 : 1);
    const each = damageOf(k, item.r);
    const ends = [];
    const dmg = new Map();   // target -> { amount, head }
    const pieceDmg = new Map();
    for (let i = 0; i < pellets; i++) {
      const s = {
        x: d.x + (this.rand() - 0.5) * 2 * spread,
        y: d.y + (this.rand() - 0.5) * 2 * spread,
        z: d.z + (this.rand() - 0.5) * 2 * spread,
      };
      const n = Math.hypot(s.x, s.y, s.z);
      s.x /= n; s.y /= n; s.z /= n;
      const wall = this.world.raycast(o, s, w.range);
      const hit = this.hitPlayer(p, o, s, wall.dist);
      const dist = hit ? hit.dist : wall.dist;
      if (hit) {
        const cur = dmg.get(hit.target) || { amount: 0, head: false };
        cur.amount += each * (hit.head ? (k === 'longshot' ? 2 : 1.5) : 1);
        cur.head ||= hit.head;
        dmg.set(hit.target, cur);
      } else if (wall.piece) {
        pieceDmg.set(wall.piece, (pieceDmg.get(wall.piece) || 0) + each);
      }
      ends.push([r2(o.x + s.x * dist), r2(o.y + s.y * dist), r2(o.z + s.z * dist)]);
    }
    this.events.push({ e: 'shot', by: p.id, w: k, o: [r2(o.x), r2(o.y - 0.3), r2(o.z)], ends });
    for (const [piece, amount] of pieceDmg) this.damagePiece(piece, amount);
    for (const [target, v] of dmg) this.damage(target, Math.round(v.amount), p, v.head);
    if (item.mag === 0) this.reload(p);
  }

  updateRockets(dt) {
    this.rockets = this.rockets.filter((r) => {
      const step = r.speed * dt;
      const wall = this.world.raycast(r, r.d, step);
      const hit = this.hitPlayer(r.by, r, r.d, wall.dist);
      const dist = hit ? hit.dist : wall.dist;
      r.x += r.d.x * dist;
      r.y += r.d.y * dist;
      r.z += r.d.z * dist;
      r.life -= dt;
      if (dist >= step && r.life > 0) return true;
      this.explode(r);
      return false;
    });
  }

  explode(r) {
    this.events.push({ e: 'boom', id: r.id, at: [r2(r.x), r2(r.y), r2(r.z)] });
    for (const t of this.players.values()) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - r.x, t.y + 1 - r.y, t.z - r.z);
      if (d > 5) continue;
      const amount = Math.round(r.dmg * (1 - d / 8) * (t === r.by ? 0.5 : 1));
      this.damage(t, amount, r.by, false);
    }
    const hit = new Set();
    for (const [ox, oz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
      for (const o of this.world.near(r.x + ox, r.z + oz)) if (o.type) hit.add(o);
    }
    for (const piece of hit) {
      const d = Math.hypot((piece.ix + (piece.type === 'wall' && piece.r ? 0 : 0.5)) * CELL - r.x, (piece.l + 0.5) * LEVEL - r.y, (piece.iz + (piece.type === 'wall' && !piece.r ? 0 : 0.5)) * CELL - r.z);
      if (d < 5) this.damagePiece(piece, 220);
    }
  }

  hitPlayer(shooter, o, d, max) {
    let best = null;
    for (const t of this.players.values()) {
      if (t === shooter || !t.alive) continue;
      const body = rayBox(o, d, { x0: t.x - 0.45, x1: t.x + 0.45, y0: t.y, y1: t.y + 1.45, z0: t.z - 0.45, z1: t.z + 0.45 });
      const head = rayBox(o, d, { x0: t.x - 0.32, x1: t.x + 0.32, y0: t.y + 1.45, y1: t.y + 2.05, z0: t.z - 0.32, z1: t.z + 0.32 });
      const dist = Math.min(body, head);
      if (dist < max && (!best || dist < best.dist)) best = { target: t, dist, head: head < body };
    }
    return best;
  }

  // Hatchet: hurts players and builds, harvests trees and rocks.
  strike(p, o, d, w) {
    const wall = this.world.raycast(o, d, w.range);
    const hit = this.hitPlayer(p, o, d, wall.dist);
    if (hit) return this.damage(hit.target, w.dmg, p, false);
    if (wall.piece) return this.damagePiece(wall.piece, 50);
    if (wall.node) {
      const n = wall.node;
      const mat = n.kind === 'tree' ? 'wood' : 'stone';
      n.hp -= 34;
      p[mat] = Math.min(999, p[mat] + 12);
      this.note(p, `+12 ${mat}`);
      this.events.push({ e: 'cut', id: n.id, at: [r2(o.x + d.x * wall.dist), r2(o.y + d.y * wall.dist), r2(o.z + d.z * wall.dist)], mat });
      if (n.hp <= 0) {
        this.world.removeNode(n.id);
        this.events.push({ e: 'node', id: n.id });
      }
    }
  }

  damagePiece(piece, amount) {
    if (!this.world.pieces.has(piece.id)) return;
    piece.hp -= amount;
    if (piece.hp <= 0) {
      this.world.removePiece(piece.id);
      this.events.push({ e: 'rm', id: piece.id });
    } else {
      this.events.push({ e: 'hp', id: piece.id, hp: Math.round(piece.hp) });
    }
  }

  damage(target, amount, by, head, bypassShield = false) {
    if (!target.alive) return;
    if (by?.bot) amount = Math.ceil(amount * 0.55); // bots hit softer than people
    let left = amount;
    if (!bypassShield && target.shield > 0) {
      const s = Math.min(target.shield, left);
      target.shield -= s;
      left -= s;
    }
    target.hp -= left;
    if (by) {
      target.lastAttacker = by.id;
      this.events.push({ e: 'hit', by: by.id, to: target.id, n: amount, head, sh: target.shield > 0 });
    }
    if (target.hp <= 0) this.eliminate(target, by);
  }

  eliminate(p, by) {
    if (!p.alive) return;
    p.place = this.alive().length;
    p.alive = false;
    p.hp = 0;
    if (by && by !== p) {
      by.kills++;
      by.wood = Math.min(999, by.wood + 30);
    }
    // Everything they carried spills out.
    const spill = p.inv.filter(Boolean);
    for (const [type, n] of Object.entries(p.ammo)) if (n > 0) spill.push({ ...ammoPack(type), n });
    spill.forEach((item, i) => this.toss(p, item, (i / spill.length) * Math.PI * 2, 1.2).skip = 0);
    p.inv.fill(null);
    this.events.push({ e: 'out', id: p.id, by: by ? by.id : null, place: p.place, at: [r2(p.x), r2(p.y), r2(p.z)] });
  }

  remove(id) {
    const p = this.players.get(id);
    if (p && p.alive) this.eliminate(p, null);
    this.checkOver();
  }

  tick(dt) {
    if (this.over) return;
    this.time += dt;
    this.updateRing(dt);
    this.updateRockets(dt);
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.bot) thinkBot(this, p, dt);
      if (!p.alive) continue;
      const item = this.held(p);
      if (p.reloadEnd && this.time >= p.reloadEnd) {
        p.reloadEnd = 0;
        if (item && isGun(item.k)) {
          const w = WEAPONS[item.k];
          const n = Math.min(w.mag - item.mag, p.ammo[w.ammo]);
          item.mag += n;
          p.ammo[w.ammo] -= n;
        }
      }
      if (p.using && this.time >= p.useEnd) {
        const c = CONSUMABLES[p.using];
        if (item?.k === p.using) {
          if (c.hp) p.hp = Math.min(c.cap, p.hp + c.hp);
          else p.shield = Math.min(c.cap, p.shield + c.sh);
          if (--item.n <= 0) p.inv[p.slot - 1] = null;
        }
        p.using = null;
      }
      if (!p.gliding) {
        for (const c of this.world.chests) {
          if (!c.open && this.time >= (c.at || 0) && Math.abs(c.x - p.x) < 1.7 && Math.abs(c.z - p.z) < 1.7 && Math.abs(c.y - p.y) < 1.5) this.openChest(p, c);
        }
        this.autoCollect(p);
        if (Math.hypot(p.x - this.ring.x, p.z - this.ring.z) > this.ring.r) this.damage(p, this.ringDamage() * dt, null, false, true);
      }
    }
    this.checkOver();
  }

  checkOver() {
    if (this.over) return;
    const alive = this.alive();
    const humans = [...this.players.values()].filter((p) => !p.bot);
    // Stop early once no human is left, to save free-tier compute.
    if (alive.length > 1 && humans.some((p) => p.alive)) return;
    this.over = true;
    if (alive.length === 1) {
      alive[0].place = 1;
      this.winner = alive[0];
    }
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // Part of the snapshot that is the same for everyone.
  publicState() {
    const g = this.ring;
    return {
      tm: r2(this.time),
      al: this.alive().length,
      ring: [r2(g.x), r2(g.z), r2(g.r), r2(g.nx), r2(g.nz), r2(g.nr), g.shrinking ? 1 : 0, Math.max(0, Math.ceil(g.left))],
      p: this.alive().map((p) => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), this.heldCode(p), (p.gliding ? 1 : 0) | (p.moving ? 2 : 0)]),
    };
  }

  privateState(id) {
    const p = this.players.get(id);
    if (!p) return null;
    return {
      hp: Math.ceil(p.hp), sh: Math.ceil(p.shield), alive: p.alive, kills: p.kills, place: p.place,
      wood: p.wood, stone: p.stone, slot: p.slot, inv: p.inv, ammo: p.ammo,
      reload: p.reloadEnd ? r2(p.reloadEnd - this.time) : 0,
      use: p.using ? r2(p.useEnd - this.time) : 0,
      using: p.using,
    };
  }
}

export { stepBody };
