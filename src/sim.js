// The authoritative match: health, ammo, building, loot, the storm ("the ring") and who wins.
// Plain JavaScript with no Cloudflare APIs, so it can be tested with Node.
import {
  generateWorld, rng, clamp, rayBox, buildTarget, stepBody,
  WEAPONS, SLOT_MED, SLOT_POT, USE_TIME, BUILD_COST, EYE, HALF, CELL, LEVEL,
} from '../public/shared/world.js';
import { thinkBot } from './bots.js';

// [seconds waiting, seconds shrinking, end radius, damage per second]
export const RING_STAGES = [
  [45, 30, 115, 2],
  [30, 25, 60, 4],
  [25, 22, 25, 7],
  [20, 20, 0, 10],
];
const START_RADIUS = 285;

const r2 = (n) => Math.round(n * 100) / 100;

export class Sim {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.rand = rng(this.seed ^ 0x9e3779b9);
    this.world = generateWorld(this.seed);
    this.players = new Map();
    this.time = 0;
    this.events = [];
    this.over = false;
    this.winner = null;
    this.ring = { x: 0, z: 0, r: START_RADIUS, nx: 0, nz: 0, nr: START_RADIUS, stage: -1, shrinking: false, left: 0, fromX: 0, fromZ: 0, fromR: START_RADIUS };
    this.nextStage();
  }

  addPlayer(id, name, bot = false) {
    const angle = this.rand() * Math.PI * 2, dist = 30 + this.rand() * 130;
    const p = {
      id, name, bot,
      x: Math.cos(angle) * dist, y: 85, z: Math.sin(angle) * dist, vy: 0,
      yaw: angle, pitch: 0, grounded: false, gliding: true, moving: false,
      hp: 100, shield: 0, alive: true, kills: 0, place: 0,
      slot: 0, wood: 50, stone: 0, med: 0, pot: 0,
      guns: {},                    // weapon index -> { mag, res }
      nextFire: 0, reloadEnd: 0, useEnd: 0, using: null,
      budget: 20, lastMove: 0, nextBuild: 0,
    };
    this.players.set(id, p);
    return p;
  }

  alive() {
    return [...this.players.values()].filter((p) => p.alive);
  }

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
    const room = Math.max(0, Math.min(ring.r, 150) - radius);
    const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * room * 0.8;
    ring.nx = clamp(ring.x + Math.cos(a) * d, -HALF * 0.7, HALF * 0.7);
    ring.nz = clamp(ring.z + Math.sin(a) * d, -HALF * 0.7, HALF * 0.7);
    if (!first) this.supplyDrop();
  }

  supplyDrop() {
    const c = { id: this.world.chests.length + 1, x: r2(this.ring.nx + (this.rand() - 0.5) * 16), y: 0, z: r2(this.ring.nz + (this.rand() - 0.5) * 16), open: false, supply: true, at: this.time + 8 };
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
    return s ? s[3] : 10;
  }

  // ---- input from a human client ----
  applyInput(id, msg) {
    const p = this.players.get(id);
    if (!p || !p.alive || this.over) return null;
    let correction = null;
    const nums = [msg.x, msg.y, msg.z, msg.yaw, msg.pitch];
    if (nums.every(Number.isFinite)) {
      // Movement is predicted by the client; reject teleports and speed hacks.
      p.budget = Math.min(30, p.budget + (this.time - p.lastMove) * 22);
      p.lastMove = this.time;
      const d = Math.hypot(msg.x - p.x, msg.z - p.z);
      if (d <= p.budget + 0.5 && Math.abs(msg.x) <= HALF && Math.abs(msg.z) <= HALF && msg.y >= -1 && msg.y <= 100) {
        p.budget -= d;
        p.moving = d > 0.05;
        p.x = msg.x;
        p.y = msg.y;
        p.z = msg.z;
        // Gliding can only restart from a jump pad.
        const launched = msg.y > 0.3 && this.world.pads.some((q) => Math.hypot(q.x - msg.x, q.z - msg.z) < 6);
        p.gliding = !!msg.gliding && (p.gliding || launched);
      } else {
        correction = [r2(p.x), r2(p.y), r2(p.z)];
      }
      p.yaw = msg.yaw;
      p.pitch = clamp(msg.pitch, -1.5, 1.5);
    }
    if (Number.isInteger(msg.slot) && msg.slot !== p.slot && this.owns(p, msg.slot)) this.select(p, msg.slot);
    if (Array.isArray(msg.acts)) for (const a of msg.acts.slice(0, 6)) this.act(p, a);
    return correction;
  }

  owns(p, slot) {
    if (slot === 0) return true;
    if (slot === SLOT_MED) return p.med > 0;
    if (slot === SLOT_POT) return p.pot > 0;
    return !!p.guns[slot];
  }

  select(p, slot) {
    p.slot = slot;
    p.reloadEnd = 0;
    p.using = null;
  }

  act(p, a) {
    if (!a || p.gliding || !p.alive) return;
    if (a.a === 'fire') this.fire(p, a.d, !!a.aim);
    else if (a.a === 'build') this.build(p, a);
    else if (a.a === 'reload') this.reload(p);
    else if (a.a === 'use') this.use(p);
  }

  reload(p) {
    const w = WEAPONS[p.slot], g = p.guns[p.slot];
    if (!g || p.reloadEnd || g.mag >= w.mag || g.res <= 0) return;
    p.reloadEnd = this.time + w.reload;
  }

  use(p) {
    if (p.using) return;
    if (p.slot === SLOT_MED && p.med > 0 && p.hp < 100) p.using = 'med';
    else if (p.slot === SLOT_POT && p.pot > 0 && p.shield < 100) p.using = 'pot';
    else return;
    p.useEnd = this.time + USE_TIME[p.using];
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

  fire(p, dir, aiming) {
    if (p.slot >= WEAPONS.length || p.reloadEnd) return;
    if (!Array.isArray(dir) || dir.length !== 3 || !dir.every(Number.isFinite)) return;
    const len = Math.hypot(...dir);
    if (len < 0.001) return;
    const w = WEAPONS[p.slot];
    // Shots arrive in 100 ms batches, so allow a little early.
    if (p.nextFire - this.time > 0.15) return;
    const d = { x: dir[0] / len, y: dir[1] / len, z: dir[2] / len };
    const o = { x: p.x, y: p.y + EYE, z: p.z };
    p.using = null;

    if (p.slot === 0) {
      p.nextFire = Math.max(p.nextFire, this.time - 0.15) + w.rate;
      this.events.push({ e: 'swing', by: p.id });
      this.strike(p, o, d, w);
      return;
    }
    const g = p.guns[p.slot];
    if (!g || g.mag <= 0) return this.reload(p);
    p.nextFire = Math.max(p.nextFire, this.time - 0.15) + w.rate;
    g.mag--;
    const spread = w.spread * (aiming ? 0.35 : 1);
    const ends = [];
    const dmg = new Map();   // target -> { amount, head }
    const pieceDmg = new Map();
    for (let i = 0; i < w.pellets; i++) {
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
        cur.amount += w.dmg * (hit.head ? 1.5 : 1);
        cur.head ||= hit.head;
        dmg.set(hit.target, cur);
      } else if (wall.piece) {
        pieceDmg.set(wall.piece, (pieceDmg.get(wall.piece) || 0) + w.dmg);
      }
      ends.push([r2(o.x + s.x * dist), r2(o.y + s.y * dist), r2(o.z + s.z * dist)]);
    }
    this.events.push({ e: 'shot', by: p.id, w: p.slot, o: [r2(o.x), r2(o.y - 0.3), r2(o.z)], ends });
    for (const [piece, amount] of pieceDmg) this.damagePiece(piece, amount);
    for (const [target, v] of dmg) this.damage(target, Math.round(v.amount), p, v.head);
    if (g.mag === 0) this.reload(p);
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
      p[mat] = Math.min(999, p[mat] + 10);
      this.events.push({ e: 'chip', by: p.id, mat, n: 10 });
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
    if (by?.bot) amount = Math.ceil(amount * 0.6); // bots hit softer than people
    let left = amount;
    if (!bypassShield && target.shield > 0) {
      const s = Math.min(target.shield, left);
      target.shield -= s;
      left -= s;
    }
    target.hp -= left;
    if (by) {
      target.lastAttacker = by.id;
      this.events.push({ e: 'hit', by: by.id, to: target.id, n: amount, head });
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
      by.med = Math.min(3, by.med + p.med);
    }
    this.events.push({ e: 'out', id: p.id, by: by ? by.id : null, place: p.place });
  }

  openChest(p, c) {
    c.open = true;
    if (c.supply) return this.openSupply(p, c);
    const got = [];
    const roll = this.rand();
    const gun = roll < 0.5 ? 1 : roll < 0.83 ? 2 : 3;
    // Give a gun the player lacks first, so early chests always matter.
    const slot = !p.guns[1] && !p.guns[2] ? (gun === 3 ? 1 : gun) : gun;
    const w = WEAPONS[slot];
    if (!p.guns[slot]) p.guns[slot] = { mag: w.mag, res: w.ammo };
    else p.guns[slot].res = Math.min(w.ammo * 5, p.guns[slot].res + w.ammo);
    got.push(w.name);
    if (this.rand() < 0.55) {
      if (this.rand() < 0.5 && p.med < 3) { p.med++; got.push('Medkit'); }
      else if (p.pot < 3) { p.pot++; got.push('Shield'); }
    }
    p.wood = Math.min(999, p.wood + 30);
    p.stone = Math.min(999, p.stone + 10);
    if (p.slot === 0) this.select(p, slot);
    this.events.push({ e: 'chest', id: c.id });
    this.events.push({ e: 'loot', to: p.id, got });
  }

  openSupply(p, c) {
    const w = WEAPONS[3];
    p.guns[3] = { mag: w.mag, res: Math.min(w.ammo * 5, (p.guns[3]?.res || 0) + w.ammo * 2) };
    p.med = Math.min(3, p.med + 1);
    p.pot = Math.min(3, p.pot + 2);
    p.wood = Math.min(999, p.wood + 100);
    p.stone = Math.min(999, p.stone + 60);
    this.events.push({ e: 'chest', id: c.id });
    this.events.push({ e: 'loot', to: p.id, got: ['Longshot', 'Medkit', 'Shields', 'materials'] });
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
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      if (p.bot) thinkBot(this, p, dt);
      if (!p.alive) continue;
      if (p.reloadEnd && this.time >= p.reloadEnd) {
        const w = WEAPONS[p.slot], g = p.guns[p.slot];
        p.reloadEnd = 0;
        if (g) {
          const n = Math.min(w.mag - g.mag, g.res);
          g.mag += n;
          g.res -= n;
        }
      }
      if (p.using && this.time >= p.useEnd) {
        if (p.using === 'med') { p.med--; p.hp = Math.min(100, p.hp + 60); }
        else { p.pot--; p.shield = Math.min(100, p.shield + 50); }
        p.using = null;
        if (!this.owns(p, p.slot)) p.slot = 0;
      }
      if (!p.gliding) {
        for (const c of this.world.chests) {
          if (!c.open && this.time >= (c.at || 0) && Math.abs(c.x - p.x) < 1.7 && Math.abs(c.z - p.z) < 1.7 && Math.abs(c.y - p.y) < 1.5) this.openChest(p, c);
        }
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
      p: this.alive().map((p) => [p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), p.slot, (p.gliding ? 1 : 0) | (p.moving ? 2 : 0)]),
    };
  }

  privateState(id) {
    const p = this.players.get(id);
    if (!p) return null;
    return {
      hp: Math.ceil(p.hp), sh: Math.ceil(p.shield), alive: p.alive, kills: p.kills, place: p.place,
      wood: p.wood, stone: p.stone, med: p.med, pot: p.pot, slot: p.slot, guns: p.guns,
      reload: p.reloadEnd ? r2(p.reloadEnd - this.time) : 0,
      use: p.using ? r2(p.useEnd - this.time) : 0,
    };
  }
}

export { buildTarget, stepBody };
