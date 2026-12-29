// Computer opponents. They run on the server and obey the same rules as people.
import { stepBody, buildTarget, WEAPONS, EYE, SPRINT, RUN, SLOT_MED, SLOT_POT } from '../public/shared/world.js';

export const BOT_NAMES = [
  'Pip', 'Juniper', 'Rook', 'Biscuit', 'Marlo', 'Sable', 'Nimbus', 'Tansy',
  'Cobalt', 'Wren', 'Pickle', 'Orbit', 'Hazel', 'Fennel', 'Dash', 'Mango',
];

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
  let best = null, bd = 140;
  for (const c of sim.world.chests) {
    if (c.open || c.y > 1) continue;
    if ([...sim.players.values()].some((o) => o !== p && o.alive && o.ai?.goal?.chest === c)) continue;
    if (Math.hypot(c.x - ring.nx, c.z - ring.nz) > Math.max(ring.nr, 30)) continue;
    const d = Math.hypot(c.x - p.x, c.z - p.z) + sim.rand() * 25;
    if (d < bd) { bd = d; best = c; }
  }
  if (best) return { x: best.x, z: best.z, chest: best };
  const a = sim.rand() * Math.PI * 2, d = sim.rand() * Math.min(ring.nr, 150) * 0.8;
  return { x: ring.nx + Math.cos(a) * d, z: ring.nz + Math.sin(a) * d };
}

function bestGun(p, dist) {
  const order = dist < 11 ? [2, 1, 3] : dist < 55 ? [1, 3, 2] : [3, 1];
  return order.find((s) => p.guns[s] && p.guns[s].mag + p.guns[s].res > 0) ?? 0;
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

  // A bot that found no loot gets a basic rifle when the truce ends.
  if (sim.time >= 24 && !ai.issued) {
    ai.issued = true;
    if (!p.guns[1] && !p.guns[2]) p.guns[1] = { mag: 30, res: 30 };
  }

  if (sim.time >= ai.nextLook) {
    ai.nextLook = sim.time + 0.4 + sim.rand() * 0.3;
    // A short truce after landing, so everyone can get set up.
    let found = null, fd = sim.time < 24 && !p.lastAttacker ? 0 : 42;
    for (const t of sim.players.values()) {
      if (t === p || !t.alive || t.gliding) continue;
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
    const slot = bestGun(p, d);
    if (slot !== p.slot) sim.select(p, slot);
    const want = slot === 0 ? 2 : slot === 2 ? 6 : 18;
    const push = d > want + 4 ? 1 : d < want - 4 ? -0.6 : 0;
    mx = (dx / d) * push - (dz / d) * ai.strafe * (slot ? 0.6 : 0.1);
    mz = (dz / d) * push + (dx / d) * ai.strafe * (slot ? 0.6 : 0.1);
    input.jump = sim.rand() < 0.02;

    if (sim.time - ai.seenAt > 0.9 / ai.skill && sim.time >= p.nextFire) {
      const err = (0.045 / ai.skill) * Math.max(1, d / 25);
      const dir = [
        dx + (sim.rand() - 0.5) * d * err * 2,
        enemy.y + 1.1 - (p.y + EYE) + (sim.rand() - 0.5) * d * err,
        dz + (sim.rand() - 0.5) * d * err * 2,
      ];
      if (slot > 0 || d < WEAPONS[0].range) {
        sim.act(p, { a: 'fire', d: dir });
        p.nextFire += slot === 1 ? 0.4 : 0.6; // slower trigger finger than a person
      }
    }
    // Throw up cover when shot at.
    if (p.hp + p.shield < 85 && sim.time >= ai.wallAt && p.lastAttacker === enemy.id && d > 8) {
      ai.wallAt = sim.time + 5;
      const mat = p.wood >= p.stone ? 'wood' : 'stone';
      if (sim.rand() < 0.5 * ai.skill) sim.act(p, { a: 'build', ...buildTarget('wall', p.x, p.y, p.z, p.yaw, 0, mat) });
    }
  } else {
    if (!p.using && p.med > 0 && p.hp < 60) { sim.select(p, SLOT_MED); sim.use(p); }
    else if (!p.using && p.pot > 0 && p.shield < 50) { sim.select(p, SLOT_POT); sim.use(p); }
    const g = p.guns[p.slot];
    if (g && g.mag < WEAPONS[p.slot].mag) sim.reload(p);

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
