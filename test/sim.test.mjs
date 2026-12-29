import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.js';
import { BOT_NAMES } from '../src/bots.js';
import { generateWorld, World, stepBody, buildTarget, LEVEL, CELL } from '../public/shared/world.js';

const flat = () => ({ x: 2, y: 0, z: 2, vy: 0, grounded: true, gliding: false });
const run = (world, body, input, seconds) => {
  for (let i = 0; i < seconds * 60; i++) stepBody(world, body, input, 1 / 60);
};

test('the same seed builds the same map', () => {
  const a = generateWorld(42), b = generateWorld(42);
  assert.deepEqual([...a.pieces.values()], [...b.pieces.values()]);
  assert.deepEqual(a.chests, b.chests);
  assert.ok(a.chests.length > 30, `chests: ${a.chests.length}`);
});

test('walls block movement and ramps can be climbed', () => {
  const w = new World();
  w.addPiece({ type: 'wall', ix: 0, iz: 0, l: 0, r: 0, mat: 'wood' });
  const a = flat();
  run(w, a, { mx: 0, mz: -1, jump: false }, 1);
  assert.ok(a.z > 0.4, `stopped by the wall, z=${a.z}`);

  const s = new World();
  s.addPiece({ type: 'ramp', ix: 0, iz: -1, l: 0, r: 0, mat: 'wood' });
  s.addPiece({ type: 'floor', ix: 0, iz: -2, l: 1, r: 0, mat: 'wood' });
  const b = flat();
  run(s, b, { mx: 0, mz: -1 }, 0.9);
  assert.ok(Math.abs(b.y - LEVEL) < 0.2, `reached the upper floor, y=${b.y}`);
});

test('build targets sit in front of the player', () => {
  assert.deepEqual(buildTarget('wall', 2, 0, 2, 0, 0, 'wood'), { type: 'wall', ix: 0, iz: 0, l: 0, r: 0, mat: 'wood' });
  const ramp = buildTarget('ramp', 2, 0, 2, Math.PI, 0, 'wood');
  assert.equal(ramp.iz, Math.floor((2 + 2.2) / CELL));
  assert.equal(ramp.r, 2);
});

test('shooting respects walls and shields', () => {
  const sim = new Sim(1);
  sim.world = new World();
  const a = sim.addPlayer(1, 'a'), b = sim.addPlayer(2, 'b');
  Object.assign(a, { x: 2, y: 0, z: 2, gliding: false, slot: 1, guns: { 1: { mag: 30, res: 0 } } });
  Object.assign(b, { x: 2, y: 0, z: -10, gliding: false, shield: 10 });
  sim.act(a, { a: 'fire', d: [0, -0.04, -1], aim: true });
  assert.equal(b.shield, 0);
  assert.equal(b.hp, 91);
  sim.world.addPiece({ type: 'wall', ix: 0, iz: 0, l: 0, r: 0, mat: 'wood' });
  sim.time = 1;
  sim.act(a, { a: 'fire', d: [0, -0.04, -1], aim: true });
  assert.equal(b.hp, 91);
});

test('the server rejects teleporting and unaffordable builds', () => {
  const sim = new Sim(1);
  const a = sim.addPlayer(1, 'a');
  Object.assign(a, { x: 0, y: 0, z: 0, gliding: false, wood: 0 });
  sim.time = 0.1;
  const fix = sim.applyInput(1, { x: 150, y: 0, z: 0, yaw: 0, pitch: 0, acts: [{ a: 'build', type: 'wall', ix: 0, iz: 0, l: 0, r: 0, mat: 'wood' }] });
  assert.ok(fix);
  // Made-up materials must not build for free.
  sim.applyInput(1, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, acts: [{ a: 'build', type: 'wall', ix: 0, iz: 0, l: 0, r: 0, mat: 'toString' }] });
  assert.equal(a.x, 0);
  assert.equal(sim.events.filter((e) => e.e === 'add').length, 0);
});

test('bot-only matches finish with a winner inside five minutes', () => {
  for (const seed of [3, 7, 11, 99]) {
    const sim = new Sim(seed);
    for (let i = 0; i < 16; i++) sim.addPlayer(i + 1, BOT_NAMES[i], true);
    // One idle "human" keeps the match from ending early.
    const h = sim.addPlayer(100, 'watcher');
    let ticks = 0;
    while (!sim.over && ticks < 4000) {
      h.hp = 100;
      h.x = 199;
      h.z = 199;
      h.y = 90;
      sim.tick(0.1);
      sim.drainEvents();
      ticks++;
      if (sim.alive().length <= 2) break;
    }
    const all = [...sim.players.values()].filter((p) => p.bot);
    const armed = all.filter((p) => Object.keys(p.guns).length).length;
    const kills = all.reduce((n, p) => n + p.kills, 0);
    console.log(`seed ${seed}: ${(ticks / 10).toFixed(0)}s, armed ${armed}/16, bot-on-bot kills ${kills}`);
    assert.ok(ticks < 3000);
    assert.ok(armed >= 10, `bots find guns: ${armed}`);
    assert.ok(kills >= 4, `bots fight: ${kills}`);
  }
});

test('jump pads relaunch, and supply drops open only after landing', () => {
  const sim = new Sim(7);
  const p = sim.addPlayer(1, 'A');
  sim.addPlayer(2, 'B');
  const pad = sim.world.pads[0];
  Object.assign(p, { x: pad.x, y: 0, z: pad.z, gliding: false, grounded: true });
  stepBody(sim.world, p, { mx: 0, mz: 0 }, 0.1);
  assert.ok(p.gliding && p.y > 1);
  sim.supplyDrop();
  const c = sim.world.chests.at(-1);
  Object.assign(p, { x: c.x, y: 0, z: c.z, gliding: false });
  sim.tick(0.1);
  assert.equal(c.open, false);
  sim.time += 9;
  Object.assign(p, { x: c.x, y: 0, z: c.z });
  sim.tick(0.1);
  assert.ok(c.open && p.guns[3]);
});
