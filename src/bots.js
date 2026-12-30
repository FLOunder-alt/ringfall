// Computer opponents. They run on the server and obey the same rules as people.
import { stepBody, buildTarget, groundHeight, EYE, SPRINT, RUN } from '../public/shared/world.js';
import { WEAPONS, CONSUMABLES, AMMO, isGun, makeGun } from '../public/shared/items.js';

export const BOT_NAMES = [
  'Pip', 'Juniper', 'Rook', 'Biscuit', 'Marlo', 'Sable', 'Nimbus', 'Tansy',
  'Cobalt', 'Wren', 'Pickle', 'Orbit', 'Hazel', 'Fennel', 'Dash', 'Mango',
  'Quill', 'Basil', 'Comet', 'Ziggy', 'Maple', 'Flint', 'Noodle', 'Vesper',
];

// Which gun a bot reaches for, best first.
const CLOSE = ['drum', 'scatter', 'smg', 'chaingun', 'burst', 'rifle', 'revolver', 'pistol', 'marksman', 'longshot', 'boomtube'];
const MID = ['rifle', 'burst', 'chaingun', 'boomtube', 'smg', 'marksman', 'revolver', 'pistol', 'longshot', 'scatter', 'drum'];
const FAR = ['longshot', 'marksman', 'rifle', 'burst', 'chaingun', 'revolver', 'pistol', 'boomtube', 'smg'];

function brain(sim, p) {
  p.ai ||= {
    goal: null, enemy: null, seenAt: 0, nextLook: 0, strafe: 1, stuck: 0, lastX: p.x, lastZ: p.z,
    check: 0, detour: 0, detourYaw: 0, wallAt: 0, skill: 0.6 + sim.rand() * 0.8,
  };
  return p.ai;
}

function canSee(sim, a, b) {
  const o = { x: a.x, y: a.y + EYE, z: a.z };
  const v = { x: b.x - o.x, y: b.y + 1 - o.y, z: b.z - o.z };
  const d = Math.hypot(v.x, v.y, v.z);
  if (d < 0.01) return true;
  return sim.world.raycast(o, { x: v.x / d, y: v.y / d, z: v.z / d }, d).dist >= d - 0.05;
}

function pickGoal(sim, p) {
  const ring = sim.ring;
  let best = null, bd = 160;
  for (const c of sim.world.chests) {
    if (c.open || c.y - groundHeight(c.x, c.z) > 1) continue;
    if (Math.abs(c.x - p.x) > bd || Math.abs(c.z - p.z) > bd) continue;
    if (Math.hypot(c.x - ring.nx, c.z - ring.nz) > Math.max(ring.nr, 30)) continue;
    const d = Math.hypot(c.x - p.x, c.z - p.z) + sim.rand() * 30;
    if (d < bd && ![...sim.players.values()].some((o) => o !== p && o.alive && o.ai?.goal?.chest === c)) { bd = d; best = c; }
  }
  if (best) return { x: best.x, z: best.z, chest: best };
  // Otherwise roam, drawn toward the middle of the next circle.
  const a = sim.rand() * Math.PI * 2, d = sim.rand() * Math.min(ring.nr, 110);
  return { x: ring.nx + Math.cos(a) * d, z: ring.nz + Math.sin(a) * d };
}

function bestSlot(p, dist) {
  const order = dist < 13 ? CLOSE : dist < 55 ? MID : FAR;
  for (const k of order) {
    const i = p.inv.findIndex((s) => s?.k === k && s.mag + p.ammo[WEAPONS[k].ammo] > 0 && !(k === 'boomtube' && dist < 14));
    if (i >= 0) return i + 1;
  }
  return 0;
}

export function thinkBot(sim, p, dt) {
  const ai = brain(sim, p);
  const input = { mx: 0, mz: 0, speed: RUN, jump: false, dive: false };
  const ring = sim.ring;

  if (p.gliding) {
    ai.goal ||= pickGoal(sim, p);
    const dx = ai.goal.x - p.x, dz = ai.goal.z - p.z, d = Math.hypot(dx, dz);
    if (d > 2) { input.mx = dx / d; input.mz = dz / d; p.yaw = Math.atan2(-dx, -dz); }
    stepBody(sim.world, p, input, dt);
    p.moving = true;
    return;
  }

  // A bot that found no gun gets a basic one when the truce ends.
  if (sim.time >= 30 && !ai.issued) {
    ai.issued = true;
    const free = p.inv.indexOf(null);
    if (!p.inv.some((s) => s && isGun(s.k)) && free >= 0) p.inv[free] = makeGun(sim.rand() < 0.6 ? 'rifle' : 'smg', 0);
  }

  if (sim.time >= ai.nextLook) {
    ai.nextLook = sim.time + 0.4 + sim.rand() * 0.3;
    // Bots never run dry, so fights don't stall.
    for (const s of p.inv) if (s && isGun(s.k) && !p.ammo[WEAPONS[s.k].ammo]) p.ammo[WEAPONS[s.k].ammo] = AMMO[WEAPONS[s.k].ammo].pack;
    // A short truce after landing, so everyone can get set up.
    let found = null, fd = sim.time < 30 && !p.lastAttacker ? 0 : 48;
    for (const t of sim.players.values()) {
      if (t === p || !t.alive || t.gliding) continue;
      if (Math.abs(t.x - p.x) > 100 || Math.abs(t.z - p.z) > 100) continue;
      let d = Math.hypot(t.x - p.x, t.z - p.z);
      if (t.id === p.lastAttacker) d *= 0.5;
      if (d < fd && canSee(sim, p, t)) { fd = d; found = t; }
    }
    if (found !== ai.enemy) ai.seenAt = sim.time;
    ai.enemy = found;
    ai.strafe = sim.rand() < 0.5 ? -1 : 1;
  }

  const enemy = ai.enemy && ai.enemy.alive ? ai.enemy : null;
  const outside = Math.hypot(p.x - ring.x, p.z - ring.z) > ring.r - 4;
  let mx = 0, mz = 0;

  if (enemy) {
    const dx = enemy.x - p.x, dz = enemy.z - p.z, d = Math.hypot(dx, dz) || 1;
    p.yaw = Math.atan2(-dx, -dz);
    const slot = bestSlot(p, d);
    if (slot !== p.slot) sim.select(p, slot);
    const w = slot ? WEAPONS[p.inv[slot - 1].k] : WEAPONS.hatchet;
    const want = slot === 0 ? 2 : w.range < 50 ? 7 : 20;
    const push = d > want + 4 ? 1 : d < want - 4 ? -0.6 : 0;
    mx = (dx / d) * push - (dz / d) * ai.strafe * (slot ? 0.6 : 0.1);
    mz = (dz / d) * push + (dx / d) * ai.strafe * (slot ? 0.6 : 0.1);
    input.jump = sim.rand() < 0.02;

    if (sim.time - ai.seenAt > 0.9 / ai.skill && sim.time >= p.nextFire && (slot > 0 || d < w.range)) {
      const err = (0.045 / ai.skill) * Math.max(1, d / 25);
      const dir = [
        dx + (sim.rand() - 0.5) * d * err * 2,
        enemy.y + 1.1 - (p.y + EYE) + (sim.rand() - 0.5) * d * err,
        dz + (sim.rand() - 0.5) * d * err * 2,
      ];
      sim.act(p, { a: 'fire', d: dir });
      p.nextFire += w.rate < 0.3 ? 0.3 : 0.55; // slower trigger finger than a person
    }
    // Throw up cover when shot at.
    if (p.hp + p.shield < 85 && sim.time >= ai.wallAt && p.lastAttacker === enemy.id && d > 8) {
      ai.wallAt = sim.time + 5;
      const mat = p.wood >= p.stone ? 'wood' : 'stone';
      if (sim.rand() < 0.5 * ai.skill) sim.act(p, { a: 'build', ...buildTarget('wall', p.x, p.y, p.z, p.yaw, 0, mat) });
    }
  } else {
    if (!p.using) {
      const i = p.inv.findIndex((s) => {
        const c = s && CONSUMABLES[s.k];
        return c && (c.hp ? p.hp < c.cap - 20 : p.shield < c.cap - 10);
      });
      if (i >= 0) { sim.select(p, i + 1); sim.use(p); }
      else {
        const g = sim.held(p);
        if (g && isGun(g.k) && g.mag < WEAPONS[g.k].mag) sim.reload(p);
      }
    }
    if (outside && (!ai.goal || ai.goal.chest)) ai.goal = { x: ring.nx, z: ring.nz };
    if (!ai.goal || ai.goal.chest?.open || Math.hypot(ai.goal.x - p.x, ai.goal.z - p.z) < 1.5) ai.goal = pickGoal(sim, p);
    const dx = ai.goal.x - p.x, dz = ai.goal.z - p.z, d = Math.hypot(dx, dz) || 1;
    mx = dx / d;
    mz = dz / d;
    p.yaw = Math.atan2(-dx, -dz);
    input.speed = outside ? SPRINT : RUN;
    if (p.using) { mx *= 0.4; mz *= 0.4; }
  }

  // Unstick: hop, walk sideways for a moment, then chop through.
  if (sim.time >= ai.check) {
    const moved = Math.hypot(p.x - ai.lastX, p.z - ai.lastZ);
    ai.stuck = moved < 1.5 && (mx || mz) && !enemy ? ai.stuck + 1 : 0;
    ai.lastX = p.x;
    ai.lastZ = p.z;
    ai.check = sim.time + 0.8;
    if (ai.stuck) {
      input.jump = true;
      ai.detour = sim.time + 0.9;
      ai.detourYaw = p.yaw + (sim.rand() < 0.5 ? 1.7 : -1.7);
    }
    if (ai.stuck > 4) { ai.goal = null; ai.stuck = 0; }
  }
  if (!enemy && ai.stuck >= 2 && sim.time >= p.nextFire) {
    if (p.slot !== 0) sim.select(p, 0);
    sim.act(p, { a: 'fire', d: [-Math.sin(p.yaw), -0.25, -Math.cos(p.yaw)] });
  }
  if (!enemy && sim.time < ai.detour) {
    mx = -Math.sin(ai.detourYaw);
    mz = -Math.cos(ai.detourYaw);
  }

  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  input.mx = mx;
  input.mz = mz;
  const bx = p.x, bz = p.z;
  stepBody(sim.world, p, input, dt);
  p.moving = Math.hypot(p.x - bx, p.z - bz) > 0.05;
}
