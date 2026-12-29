import {
  generateWorld, stepBody, buildTarget, rayBox, clamp,
  WEAPONS, SLOT_MED, SLOT_POT, USE_TIME, BUILD_COST, EYE, RUN, SPRINT,
} from '../shared/world.js';
import { Renderer } from './render.js';
import { createInput } from './input.js';
import { hud } from './hud.js';
import { play, unlockAudio } from './audio.js';

const $ = (s) => document.querySelector(s);
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const canvas = $('#view');

let socket = null;
let game = null;          // state of the current match
let lastJoin = '';        // room code of the last connection ('' = public)
const input = createInput(canvas, () => !!game && !game.ended);

// ---------- menus ----------

function screen(name) {
  show('#menu', name === 'menu');
  show('#lobby', name === 'lobby');
  show('#end', name === 'end');
  show('#hud', name === 'game');
}

function toMenu(message = '') {
  endGame();
  const s = socket;
  socket = null;
  s?.close();
  screen('menu');
  $('#status').textContent = message;
  loadBoard();
}

async function loadBoard() {
  try {
    const rows = await (await fetch('/api/leaderboard')).json();
    $('#board').replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      for (const v of [r.name, r.wins, r.kills, r.matches]) tr.appendChild(document.createElement('td')).textContent = v;
      return tr;
    }));
  } catch {
    // The leaderboard is optional; the game works without it.
  }
}

function send(msg) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

function connect(code, retried = false) {
  unlockAudio();
  endGame();
  const old = socket;
  socket = null;
  old?.close();
  lastJoin = code;
  const name = $('#name').value.trim() || `Player${Math.floor(Math.random() * 900 + 100)}`;
  $('#name').value = name;
  try { localStorage.setItem('ringfall-name', name); } catch { /* storage may be blocked */ }
  $('#status').textContent = 'Connecting…';

  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws${code ? `?room=${code}` : ''}`);
  socket = ws;
  let finished = false;
  ws.onopen = () => send({ t: 'join', name });
  ws.onmessage = (e) => {
    if (socket !== ws) return;
    const m = JSON.parse(e.data);
    if (m.t === 'lobby') onLobby(m);
    else if (m.t === 'start') startGame(m);
    else if (m.t === 's') onSnapshot(m);
    else if (m.t === 'fix' && game) Object.assign(game.body, { x: m.p[0], y: m.p[1], z: m.p[2] });
    else if (m.t === 'over') { finished = true; onOver(m); }
    else if (m.t === 'busy') {
      finished = true;
      if (!code && !retried) setTimeout(() => { if (socket === ws) connect('', true); }, 700);
      else toMenu(m.why);
    }
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    if (!finished) toMenu('Lost the connection. If this keeps happening, the free daily limit may be used up.');
  };
}

function onLobby(m) {
  screen('lobby');
  $('#status').textContent = '';
  $('#lobbyTitle').textContent = m.pub ? 'Public match' : `Room ${lastJoin}`;
  $('#lobbyInfo').textContent = m.pub
    ? `Starting in ${m.count}s. Bots fill the empty spots.`
    : m.host ? 'Share the room code, then press Start.' : 'Waiting for the host to start.';
  $('#lobbyNames').replaceChildren(...m.names.map((n) => Object.assign(document.createElement('li'), { textContent: n })));
  show('#start', !m.pub && m.host);
  show('#botsRow', !m.pub && m.host);
}

// ---------- match ----------

function startGame(m) {
  endGame();
  const world = generateWorld(m.seed);
  const [x, y, z, yaw] = m.spawn;
  game = {
    id: m.you,
    world,
    names: new Map(m.players.map((p) => [p[0], p[1]])),
    renderer: new Renderer(canvas, world),
    body: { x, y, z, vy: 0, grounded: false, gliding: true },
    yaw, pitch: -0.5,
    slot: 0, serverSlot: 0, slotChanged: 0,
    build: null, mat: 'wood',
    acts: [], nextFire: 0,
    others: new Map(),         // id -> recent snapshots
    me: { hp: 100, sh: 0, alive: true, kills: 0, wood: 50, stone: 0, med: 0, pot: 0, guns: {}, reload: 0, use: 0 },
    ring: [0, 0, 285, 0, 0, 115, 0, 45],
    alive: m.players.length,
    spectate: null,
    ended: false,
    last: performance.now(),
    hudAt: 0,
    moving: false,
    pingAt: 0,
  };
  input.reset();
  hud.reset();
  screen('game');
  show('#touch', input.touch);
  hud.toast('Steer with the move keys. Sprint to dive faster.');
  input.lock();
  game.sender = setInterval(sendInput, 100);
  game.frame = requestAnimationFrame(loop);
}

function endGame() {
  if (!game) return;
  clearInterval(game.sender);
  cancelAnimationFrame(game.frame);
  game.renderer.dispose();
  game = null;
  document.exitPointerLock?.();
  show('#touch', false);
}

function sendInput() {
  const g = game;
  if (!g || g.ended) return;
  if (!g.me.alive) {
    // Spectators only need to say they are still there.
    if (performance.now() - g.pingAt > 5000) {
      g.pingAt = performance.now();
      send({ t: 'u' });
    }
    return;
  }
  const b = g.body;
  const round = (n) => Math.round(n * 100) / 100;
  send({ t: 'u', x: round(b.x), y: round(b.y), z: round(b.z), yaw: round(g.yaw), pitch: round(g.pitch), gliding: b.gliding, slot: g.slot, acts: g.acts.splice(0, 6) });
}

function onSnapshot(m) {
  const g = game;
  if (!g) return;
  const before = g.me;
  g.me = m.me;
  g.ring = m.ring;
  g.alive = m.al;

  // Follow weapon changes made by the server (first chest, last medkit used).
  if (m.me.slot !== g.serverSlot) {
    g.serverSlot = m.me.slot;
    if (performance.now() - g.slotChanged > 500) g.slot = m.me.slot;
  }

  const now = performance.now();
  const present = new Set();
  for (const [id, x, y, z, yaw, pitch, slot, flags] of m.p) {
    if (id === g.id) continue;
    present.add(id);
    let list = g.others.get(id);
    if (!list) g.others.set(id, (list = []));
    list.push({ t: now, x, y, z, yaw, pitch, slot, gliding: !!(flags & 1), moving: !!(flags & 2) });
    if (list.length > 4) list.shift();
  }
  for (const id of g.others.keys()) {
    if (!present.has(id)) {
      g.others.delete(id);
      g.renderer.removeCharacter(id);
    }
  }

  let shot = false;
  for (const e of m.ev) shot = onEvent(e) || shot;
  const lost = before.hp + before.sh - (m.me.hp + m.me.sh);
  if (lost > 0) {
    hud.flash(!shot);
    if (shot) play('hurt');
  }
  if (before.alive && !m.me.alive) {
    hud.toast(`You were knocked out. You placed #${m.me.place}. Spectating.`);
    g.renderer.removeCharacter(g.id);
    g.build = null;
  }
}

// Returns true if this event hurt us.
function onEvent(e) {
  const g = game;
  const distance = (x, z) => Math.hypot(x - g.body.x, z - g.body.z);
  if (e.e === 'add') {
    g.world.addPiece(e.p);
    g.renderer.addPiece(e.p);
    play('build', distance(e.p.ix * 4, e.p.iz * 4));
  } else if (e.e === 'hp') {
    const p = g.world.pieces.get(e.id);
    if (p) { p.hp = e.hp; g.renderer.updatePiece(p); }
  } else if (e.e === 'rm') {
    const p = g.world.pieces.get(e.id);
    if (p) play('break', distance(p.ix * 4, p.iz * 4));
    g.world.removePiece(e.id);
    g.renderer.removePiece(e.id);
  } else if (e.e === 'node') {
    g.world.removeNode(e.id);
    g.renderer.removeNode(e.id);
  } else if (e.e === 'drop') {
    g.world.chests.push(e.c);
    g.renderer.addChest(e.c, 8);
    hud.toast('Supply drop incoming. Look for the tall beam of light.');
  } else if (e.e === 'chest') {
    const c = g.world.chests.find((ch) => ch.id === e.id);
    if (c) c.open = true;
    g.renderer.openChest(e.id);
  } else if (e.e === 'loot') {
    hud.toast(`Found: ${e.got.join(', ')}`);
    play('loot');
  } else if (e.e === 'chip') {
    hud.toast(`+${e.n} ${e.mat}`);
  } else if (e.e === 'shot') {
    for (const end of e.ends) g.renderer.tracer(e.o, end);
    if (e.by !== g.id) play(`shot${e.w}`, distance(e.o[0], e.o[2]));
  } else if (e.e === 'swing') {
    if (e.by !== g.id) g.renderer.swing(e.by);
  } else if (e.e === 'hit') {
    if (e.by === g.id) {
      hud.hitMarker();
      play('hit');
      hud.toast(`${e.head ? 'Headshot ' : ''}-${e.n}`);
    }
    return e.to === g.id;
  } else if (e.e === 'out') {
    const who = g.names.get(e.id);
    hud.feed(e.by === null ? `${who} was knocked out` : `${g.names.get(e.by)} knocked out ${who}`);
    if (e.by === g.id) play('out');
  }
  return false;
}

function onOver(m) {
  const g = game;
  if (g) {
    g.ended = true;
    clearInterval(g.sender);
    document.exitPointerLock?.();
  }
  // Give the last moment a second on screen before the results.
  setTimeout(() => {
    if (game !== g) return;
    endGame();
    screen('end');
    $('#endTitle').textContent = m.won ? 'Last one standing!' : `You placed #${m.place}`;
    $('#endInfo').textContent = `${m.kills} knockout${m.kills === 1 ? '' : 's'}. ${m.won ? '' : m.winner ? `${m.winner} won.` : 'The match ended when the last person was knocked out.'}`;
  }, 1200);
}

function command(c) {
  const g = game;
  if (!g.me.alive) return;
  const has = (i) => i === 0 || (i === SLOT_MED ? g.me.med > 0 : i === SLOT_POT ? g.me.pot > 0 : !!g.me.guns[i]);
  const choose = (i) => {
    g.build = null;
    if (!has(i)) return;
    g.slot = i;
    g.slotChanged = performance.now();
  };
  if (c.startsWith('slot')) choose(Number(c.slice(4)));
  else if (c === 'next' || c === 'prev') {
    const step = c === 'next' ? 1 : 5;
    let i = g.slot;
    do i = (i + step) % 6; while (!has(i));
    choose(i);
  } else if (c === 'wall' || c === 'ramp' || c === 'floor') g.build = g.build === c ? null : c;
  else if (c === 'mat') g.mat = g.mat === 'wood' ? 'stone' : 'wood';
  else if (c === 'reload') g.acts.push({ a: 'reload' });
}

// Point the shot from the player's eye at whatever is under the crosshair.
function aimDirection(forward) {
  const g = game;
  const cam = g.renderer.camera.position;
  const b = g.body;
  const eye = { x: b.x, y: b.y + EYE, z: b.z };
  // Start the ray level with the player, so things behind are ignored.
  const skip = Math.max(0, (eye.x - cam.x) * forward.x + (eye.y - cam.y) * forward.y + (eye.z - cam.z) * forward.z);
  const from = { x: cam.x + forward.x * skip, y: cam.y + forward.y * skip, z: cam.z + forward.z * skip };
  let dist = g.world.raycast(from, forward, 250).dist;
  for (const list of g.others.values()) {
    const s = list[list.length - 1];
    dist = Math.min(dist, rayBox(from, forward, { x0: s.x - 0.45, x1: s.x + 0.45, y0: s.y, y1: s.y + 2.05, z0: s.z - 0.45, z1: s.z + 0.45 }));
  }
  const d = [from.x + forward.x * dist - eye.x, from.y + forward.y * dist - eye.y, from.z + forward.z * dist - eye.z];
  const len = Math.hypot(...d) || 1;
  return d.map((v) => Math.round((v / len) * 10000) / 10000);
}

function useItemOrFire(now, forward) {
  const g = game;
  if (g.body.gliding) return;
  if (g.slot >= WEAPONS.length) {
    if (input.clicked) g.acts.push({ a: 'use' });
    return;
  }
  const w = WEAPONS[g.slot];
  if (now < g.nextFire || g.me.reload > 0) return;
  if (g.slot > 0) {
    const gun = g.me.guns[g.slot];
    if (!gun) return;
    if (gun.mag <= 0) {
      g.acts.push({ a: 'reload' });
      g.nextFire = now + 500;
      return;
    }
    // Scatter and longshot need a fresh click for each shot on desktop.
    if (g.slot !== 1 && !input.clicked && !input.touch) return;
  }
  g.nextFire = now + w.rate * 1000;
  g.acts.push({ a: 'fire', d: aimDirection(forward), aim: input.aim });
  if (g.slot === 0) {
    g.renderer.swing(g.id);
    play('swing');
  } else {
    play(`shot${g.slot}`);
    g.pitch = clamp(g.pitch + (g.slot === 1 ? 0.004 : 0.018), -1.45, 1.45); // recoil
  }
}

function interpolate(list, t) {
  let a = list[0], b = list[list.length - 1];
  for (let i = 0; i < list.length - 1; i++) {
    if (list[i].t <= t && list[i + 1].t >= t) { a = list[i]; b = list[i + 1]; break; }
  }
  const k = b.t === a.t ? 1 : clamp((t - a.t) / (b.t - a.t), 0, 1);
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + turn * k };
}

function loop(now) {
  const g = game;
  if (!g) return;
  g.frame = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - g.last) / 1000);
  g.last = now;
  const r = g.renderer, b = g.body, alive = g.me.alive;

  const zoomed = alive && input.aim && !g.build && g.slot > 0 && g.slot < WEAPONS.length;
  const sens = zoomed ? (g.slot === 3 ? 0.0007 : 0.0016) : 0.0024;
  g.yaw -= input.lookX * sens;
  g.pitch = clamp(g.pitch - input.lookY * sens, -1.45, 1.45);
  input.lookX = input.lookY = 0;
  while (input.commands.length) command(input.commands.shift());

  const forward = { x: -Math.sin(g.yaw) * Math.cos(g.pitch), y: Math.sin(g.pitch), z: -Math.cos(g.yaw) * Math.cos(g.pitch) };

  // Move ourselves right away; the server checks it afterwards.
  if (alive && !g.ended) {
    const mv = input.move();
    const sin = Math.sin(g.yaw), cos = Math.cos(g.yaw);
    const mx = mv.x * cos + mv.z * sin, mz = -mv.x * sin + mv.z * cos;
    let speed = input.sprint() && !zoomed ? SPRINT : RUN;
    if (g.me.use > 0 || zoomed) speed *= 0.5;
    const boosted = b.boost > 0;
    stepBody(g.world, b, { mx, mz, speed, jump: input.jump(), dive: input.sprint() }, dt);
    g.moving = !!(mx || mz);
    if (!boosted && b.boost > 0) play('pad');
  }

  // Who the camera follows.
  let focus = { x: b.x, y: b.y, z: b.z };
  const renderTime = now - 120;
  const poses = new Map();
  for (const [id, list] of g.others) poses.set(id, interpolate(list, renderTime));
  if (!alive) {
    if (!poses.has(g.spectate)) g.spectate = poses.keys().next().value;
    const s = poses.get(g.spectate);
    if (s) focus = s;
  }

  // Third-person camera that does not clip through walls.
  const right = { x: Math.cos(g.yaw), z: -Math.sin(g.yaw) };
  const head = { x: focus.x, y: focus.y + 1.85, z: focus.z };
  // Pull the shoulder offset in when a wall is right beside us.
  const offset = zoomed ? 0.75 : 0.85;
  const side = Math.max(0, Math.min(offset, g.world.raycast(head, { x: right.x, y: 0, z: right.z }, offset + 0.4).dist - 0.4));
  const pivot = { x: head.x + right.x * side, y: head.y, z: head.z + right.z * side };
  const want = zoomed ? (g.slot === 3 ? 0.4 : 2.6) : b.gliding && alive ? 8 : 5;
  const back = { x: -forward.x, y: -forward.y, z: -forward.z };
  const dist = Math.max(0.3, Math.min(want, g.world.raycast(pivot, back, want + 0.3).dist - 0.3));
  r.camera.position.set(pivot.x + back.x * dist, Math.max(0.2, pivot.y + back.y * dist), pivot.z + back.z * dist);
  r.camera.lookAt(r.camera.position.x + forward.x, r.camera.position.y + forward.y, r.camera.position.z + forward.z);
  const fov = zoomed ? (g.slot === 3 ? 22 : 52) : 72;
  if (Math.abs(r.camera.fov - fov) > 0.1) {
    r.camera.fov += (fov - r.camera.fov) * Math.min(1, dt * 14);
    r.camera.updateProjectionMatrix();
  }
  $('#scope').classList.toggle('on', zoomed && g.slot === 3);

  // Building and shooting.
  let ghost = null, canBuild = false;
  if (alive && !g.ended && g.build && !b.gliding) {
    ghost = buildTarget(g.build, b.x, b.y, b.z, g.yaw, g.pitch, g.mat);
    canBuild = g.world.canPlace(ghost) && g.me[g.mat] >= BUILD_COST;
    if (input.fire && canBuild && now >= g.nextFire) {
      g.nextFire = now + 180;
      g.acts.push({ a: 'build', ...ghost });
    }
  } else if (alive && !g.ended && input.fire && input.locked()) {
    useItemOrFire(now, forward);
  }
  input.clicked = false;
  r.showGhost(ghost, canBuild);

  if (alive) r.poseCharacter(g.id, g.names.get(g.id), { ...b, yaw: g.yaw, pitch: g.pitch, slot: g.slot, moving: g.moving }, dt, true);
  for (const [id, s] of poses) r.poseCharacter(id, g.names.get(id), s, dt, false);
  r.setRing(g.ring[0], g.ring[1], g.ring[2]);
  r.render(dt);

  if (now - g.hudAt > 100) {
    g.hudAt = now;
    const inside = !alive || Math.hypot(b.x - g.ring[0], b.z - g.ring[1]) <= g.ring[2];
    hud.update(g.me, g.ring, g.alive, g.slot, g.mat, inside);
    hud.map(g.ring, focus.x, focus.z, g.yaw, g.world.chests);
    if (g.me.use > 0) {
      const kind = g.slot === SLOT_POT ? 'pot' : 'med';
      hud.progress(kind === 'med' ? 'Using medkit' : 'Drinking shield', 1 - g.me.use / USE_TIME[kind]);
    } else if (g.me.reload > 0) hud.progress('Reloading', 1 - g.me.reload / (WEAPONS[g.slot]?.reload || 2));
    else hud.progress(null);
    show('#pause', alive && !input.locked() && !g.ended);
  }
}

// ---------- wiring ----------

$('#play').onclick = () => connect('');
$('#join').onclick = () => {
  const code = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) { $('#status').textContent = 'Type a room code first.'; return; }
  connect(code);
};
$('#create').onclick = () => {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const code = Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => letters[n % letters.length]).join('');
  $('#code').value = code;
  connect(code);
};
$('#start').onclick = () => { input.lock(); send({ t: 'start', bots: $('#bots').checked }); };
$('#leaveLobby').onclick = () => toMenu();
$('#quit').onclick = () => toMenu();
$('#toMenu').onclick = () => toMenu();
$('#again').onclick = () => connect(lastJoin);
$('#pause').onclick = () => input.lock();
$('#hotbar').addEventListener('pointerdown', (e) => {
  const slot = e.target.closest('[data-slot]')?.dataset.slot;
  if (slot !== undefined && game) input.commands.push(`slot${slot}`);
});
addEventListener('resize', () => game?.renderer.resize());

try { $('#name').value = localStorage.getItem('ringfall-name') || ''; } catch { /* storage may be blocked */ }
loadBoard();
