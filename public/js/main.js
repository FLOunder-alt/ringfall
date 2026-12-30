import {
  generateWorld, stepBody, buildTarget, rayBox, clamp, groundHeight,
  BUILD_COST, EYE, RUN, SPRINT,
} from '../shared/world.js';
import { WEAPONS, CONSUMABLES, AMMO, SLOTS, isGun, reloadOf } from '../shared/items.js';
import { Renderer } from './render.js';
import { renderIcons } from './gfx/models.js';
import { createInput } from './input.js';
import { hud } from './hud.js';
import { play, unlockAudio } from './audio.js';

const $ = (s) => document.querySelector(s);
const show = (id, on) => $(id).classList.toggle('hidden', !on);
const canvas = $('#view');

const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage may be blocked */ } };

let socket = null;
let game = null;          // state of the current match
let backdrop = null;      // the island turning behind the menu
let lastJoin = '';        // room code of the last connection ('' = public)
let quality = stored('ringfall-quality') || 'auto';
const input = createInput(canvas, () => !!game && !game.ended);

// ---------- menu backdrop ----------

function startBackdrop() {
  if (backdrop || game) return;
  const world = generateWorld(2026);
  const renderer = new Renderer(canvas, world, { quality });
  // An open spot just outside Lantern Square, so the camera never ends up inside a house.
  const spot = { x: 12, z: -64 };
  spot.y = groundHeight(spot.x, spot.z);
  const cast = [
    [1, 'Juniper', -2, 0, 0.4, 'rifle'], [2, 'Rook', 2, -3, 0.9, 'longshot'],
    [4, 'Marlo', -5, 3, 0.1, 'hatchet'], [6, 'Sable', 5, 2, 0.7, 'boomtube'],
  ];
  let last = performance.now(), angle = 0.7;
  const state = { renderer, frame: 0 };
  const loop = (now) => {
    state.frame = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    angle += dt * 0.045;
    renderer.camera.position.set(spot.x + Math.sin(angle) * 13, spot.y + 4.2, spot.z + Math.cos(angle) * 13);
    // On wide screens, aim left of the group so the menu panel does not cover it.
    const aside = renderer.camera.aspect > 1.2 ? 4 : 0;
    renderer.camera.lookAt(spot.x - Math.cos(angle) * aside, spot.y + 2, spot.z + Math.sin(angle) * aside);
    for (const [id, name, dx, dz, yaw, held] of cast) {
      const x = spot.x + dx, z = spot.z + dz;
      renderer.poseCharacter(id, name, { x, y: groundHeight(x, z), z, yaw, pitch: 0, held, gliding: false, moving: false }, dt, true);
    }
    renderer.setRing(0, 0, 490);
    renderer.render(dt, spot);
  };
  state.frame = requestAnimationFrame(loop);
  backdrop = state;
}

function stopBackdrop() {
  if (!backdrop) return;
  cancelAnimationFrame(backdrop.frame);
  backdrop.renderer.dispose();
  backdrop = null;
}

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
  startBackdrop();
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
  store('ringfall-name', name);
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
  stopBackdrop();
  const world = generateWorld(m.seed);
  const [x, y, z, yaw] = m.spawn;
  game = {
    id: m.you,
    world,
    names: new Map(m.players.map((p) => [p[0], p[1]])),
    renderer: new Renderer(canvas, world, { quality }),
    body: { x, y, z, vy: 0, grounded: false, gliding: true },
    yaw, pitch: -0.45,
    slot: 0, serverSlot: 0, slotChanged: 0,
    build: null, mat: 'wood',
    acts: [], nextFire: 0,
    others: new Map(),         // id -> recent snapshots
    me: {
      hp: 100, sh: 0, alive: true, kills: 0, wood: 50, stone: 0, slot: 0, reload: 0, use: 0,
      inv: new Array(SLOTS - 1).fill(null), ammo: Object.fromEntries(Object.keys(AMMO).map((k) => [k, 0])),
    },
    ring: [0, 0, 490, 0, 0, 210, 0, 60],
    alive: m.players.length,
    spectate: null,
    ended: false,
    picked: 0,                 // slot selected in the inventory screen
    last: performance.now(),
    hudAt: 0,
    moving: false,
    pingAt: 0,
  };
  input.reset();
  hud.reset(world);
  screen('game');
  show('#touch', input.touch);
  hud.banner('Drop in!', 'Steer with the move keys, hold sprint to dive. M opens the map.');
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

  // Follow weapon changes made by the server (first gun picked up).
  if (m.me.slot !== g.serverSlot) {
    g.serverSlot = m.me.slot;
    if (performance.now() - g.slotChanged > 500) g.slot = m.me.slot;
  }

  const now = performance.now();
  const present = new Set();
  for (const [id, x, y, z, yaw, pitch, held, flags] of m.p) {
    if (id === g.id) continue;
    present.add(id);
    let list = g.others.get(id);
    if (!list) g.others.set(id, (list = []));
    list.push({ t: now, x, y, z, yaw, pitch, held, gliding: !!(flags & 1), moving: !!(flags & 2) });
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
  if (!$('#bag').classList.contains('hidden')) hud.bag(g.me, g.picked);
  if (before.alive && !m.me.alive) {
    hud.banner(`You placed #${m.me.place}`, 'You were knocked out. Spectating.');
    closePanels();
    g.renderer.removeCharacter(g.id);
    g.build = null;
  }
}

// Where another player currently is, as far as we know.
function lastSeen(id) {
  if (id === game.id) return game.body;
  return game.others.get(id)?.at(-1);
}

// Returns true if this event hurt us.
function onEvent(e) {
  const g = game, r = g.renderer;
  const distance = (x, z) => Math.hypot(x - g.body.x, z - g.body.z);
  if (e.e === 'add') {
    g.world.addPiece(e.p);
    r.addPiece(e.p);
    play('build', distance(e.p.ix * 4, e.p.iz * 4));
  } else if (e.e === 'hp') {
    const p = g.world.pieces.get(e.id);
    if (p) { p.hp = e.hp; r.updatePiece(p); }
  } else if (e.e === 'rm') {
    const p = g.world.pieces.get(e.id);
    if (p) play('break', distance(p.ix * 4, p.iz * 4));
    g.world.removePiece(e.id);
    r.removePiece(e.id);
  } else if (e.e === 'cut') {
    r.cut(e.id, e.at, e.mat);
    play('break', distance(e.at[0], e.at[2]) + 40);
  } else if (e.e === 'node') {
    g.world.removeNode(e.id);
    r.removeNode(e.id);
  } else if (e.e === 'drop') {
    g.world.chests.push(e.c);
    r.addChest(e.c, 8);
    hud.banner('Supply drop', 'Follow the red beam for the best loot.');
  } else if (e.e === 'chest') {
    const c = g.world.chests.find((ch) => ch.id === e.id);
    if (c) {
      c.open = true;
      play('loot', distance(c.x, c.z) * 3);
    }
    r.openChest(e.id);
  } else if (e.e === 'item') {
    g.world.items.set(e.it.id, e.it);
    r.addItem(e.it, e.from);
  } else if (e.e === 'gone') {
    const it = g.world.items.get(e.id);
    if (it && g.me.alive && distance(it.x, it.z) < 3.2) play('pickup');
    g.world.items.delete(e.id);
    r.removeItem(e.id);
  } else if (e.e === 'chip') {
    hud.toast(e.text);
  } else if (e.e === 'shot') {
    for (const end of e.ends) r.tracer(e.o, end);
    if (e.by !== g.id) {
      r.shot(e.by, e.w);
      play(soundFor(e.w), distance(e.o[0], e.o[2]));
    }
  } else if (e.e === 'rocket') {
    r.rocket(e.id, e.o, e.d);
    play('rocket', distance(e.o[0], e.o[2]));
  } else if (e.e === 'boom') {
    r.boom(e.id, e.at);
    play('boom', distance(e.at[0], e.at[2]) * 0.6);
  } else if (e.e === 'swing') {
    if (e.by !== g.id) r.swing(e.by);
  } else if (e.e === 'hit') {
    const target = lastSeen(e.to);
    if (e.by === g.id && e.to !== g.id && target) {
      hud.hitMarker(e.head);
      play('hit');
      r.damageNumber({ x: target.x, y: target.y + 2.2, z: target.z }, e.n, e.head, e.sh);
      r.hitSpark({ x: target.x, y: target.y + (e.head ? 1.7 : 1.1), z: target.z }, e.sh);
    }
    if (e.to !== g.id) return false;
    const from = lastSeen(e.by);
    if (from && e.by !== g.id) {
      const dx = from.x - g.body.x, dz = from.z - g.body.z;
      const right = dx * Math.cos(g.yaw) - dz * Math.sin(g.yaw);
      const ahead = -dx * Math.sin(g.yaw) - dz * Math.cos(g.yaw);
      hud.hurtFrom(Math.atan2(right, ahead));
    }
    return true;
  } else if (e.e === 'out') {
    const who = g.names.get(e.id);
    hud.feed(e.by === null ? `${who} was knocked out` : `${g.names.get(e.by)} knocked out ${who}`, e.by === g.id || e.id === g.id);
    r.knockout(e.at);
    if (e.by === g.id && e.id !== g.id) {
      play('out');
      hud.banner('Knockout!', who);
    }
  }
  return false;
}

function onOver(m) {
  const g = game;
  if (g) {
    g.ended = true;
    clearInterval(g.sender);
    closePanels();
    document.exitPointerLock?.();
  }
  // Give the last moment a second on screen before the results.
  setTimeout(() => {
    if (game !== g) return;
    endGame();
    screen('end');
    startBackdrop();
    $('#endTitle').textContent = m.won ? 'Victory!' : `You placed #${m.place}`;
    $('#endInfo').textContent = `${m.kills} knockout${m.kills === 1 ? '' : 's'}. ${m.won ? 'Last one standing.' : m.winner ? `${m.winner} won.` : 'The match ended when the last person was knocked out.'}`;
  }, 1400);
}

// ---------- inventory and map screens ----------

const panelOpen = () => !$('#bag').classList.contains('hidden') || !$('#bigmap').classList.contains('hidden');

function closePanels() {
  show('#bag', false);
  show('#bigmap', false);
  if (game) game.picked = 0;
}

function togglePanel(id) {
  const open = $(id).classList.contains('hidden');
  closePanels();
  if (!open) return input.lock();
  show(id, true);
  input.fire = input.aim = false;
  document.exitPointerLock?.();
  if (id === '#bag') hud.bag(game.me, 0);
  game.hudAt = 0;
}

function swap(i, j) {
  const g = game;
  if (i !== j) g.acts.push({ a: 'swap', i, j });
  g.picked = 0;
  hud.bag(g.me, 0);
}

// The closest thing on the ground that needs a button press to take.
function nearbyItem() {
  const g = game, b = g.body;
  let best = null, bd = 2.7;
  for (const it of g.world.items.values()) {
    if (it.k === 'ammo' || Math.abs(it.x - b.x) > 3 || Math.abs(it.z - b.z) > 3 || Math.abs(it.y - b.y) > 2) continue;
    const d = Math.hypot(it.x - b.x, it.z - b.z);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

function command(c) {
  const g = game;
  if (c === 'map') return togglePanel('#bigmap');
  if (c === 'close') return closePanels();
  if (!g.me.alive) return;
  if (c === 'bag') return togglePanel('#bag');
  const has = (i) => i === 0 || !!g.me.inv[i - 1];
  const choose = (i) => {
    g.build = null;
    if (!has(i)) return;
    g.slot = i;
    g.slotChanged = performance.now();
  };
  if (c.startsWith('slot')) choose(Number(c.slice(4)));
  else if (c === 'next' || c === 'prev') {
    if (panelOpen()) return;
    const step = c === 'next' ? 1 : SLOTS - 1;
    let i = g.slot;
    do i = (i + step) % SLOTS; while (!has(i));
    choose(i);
  } else if (c === 'wall' || c === 'ramp' || c === 'floor') g.build = g.build === c ? null : c;
  else if (c === 'mat') g.mat = g.mat === 'wood' ? 'stone' : 'wood';
  else if (c === 'reload') g.acts.push({ a: 'reload' });
  else if (c === 'drop' && g.slot > 0 && g.me.inv[g.slot - 1]) g.acts.push({ a: 'drop', i: g.slot });
  else if (c === 'pickup') {
    const it = nearbyItem();
    if (it) g.acts.push({ a: 'pickup', id: it.id });
  }
}

// ---------- shooting ----------

// Point the shot from the player's eye at whatever is under the crosshair.
function aimDirection(forward) {
  const g = game;
  const cam = g.renderer.camera.position;
  const b = g.body;
  const eye = { x: b.x, y: b.y + EYE, z: b.z };
  // Start the ray level with the player, so things behind are ignored.
  const skip = Math.max(0, (eye.x - cam.x) * forward.x + (eye.y - cam.y) * forward.y + (eye.z - cam.z) * forward.z);
  const from = { x: cam.x + forward.x * skip, y: cam.y + forward.y * skip, z: cam.z + forward.z * skip };
  let dist = g.world.raycast(from, forward, 300).dist;
  for (const list of g.others.values()) {
    const s = list[list.length - 1];
    dist = Math.min(dist, rayBox(from, forward, { x0: s.x - 0.45, x1: s.x + 0.45, y0: s.y, y1: s.y + 2.05, z0: s.z - 0.45, z1: s.z + 0.45 }));
  }
  const d = [from.x + forward.x * dist - eye.x, from.y + forward.y * dist - eye.y, from.z + forward.z * dist - eye.z];
  const len = Math.hypot(...d) || 1;
  return d.map((v) => Math.round((v / len) * 10000) / 10000);
}

const soundFor = (k) => ({ pistol: 'light', smg: 'light', drum: 'shot2', scatter: 'shot2', longshot: 'shot3', revolver: 'shot3' })[k] || 'shot1';
const RECOIL = { pistol: 0.007, revolver: 0.03, smg: 0.003, rifle: 0.005, burst: 0.011, marksman: 0.014, scatter: 0.025, drum: 0.012, chaingun: 0.004, longshot: 0.035, boomtube: 0.03 };

function useItemOrFire(now, forward) {
  const g = game;
  if (g.body.gliding) return;
  const item = g.slot ? g.me.inv[g.slot - 1] : null;
  if (item && CONSUMABLES[item.k]) {
    if (input.clicked) g.acts.push({ a: 'use' });
    return;
  }
  const k = g.slot === 0 ? 'hatchet' : item?.k;
  const w = WEAPONS[k];
  if (!w || now < g.nextFire || g.me.reload > 0) return;
  if (item) {
    if (item.mag <= 0) {
      g.acts.push({ a: 'reload' });
      g.nextFire = now + 500;
      return;
    }
    // Single-shot guns need a fresh click for each shot with a mouse.
    if (!w.auto && !input.clicked && !input.touch) return;
  }
  g.nextFire = now + w.rate * 1000;
  g.acts.push({ a: 'fire', d: aimDirection(forward), aim: input.aim });
  if (k === 'hatchet') {
    g.renderer.swing(g.id);
    play('swing');
  } else {
    g.renderer.shot(g.id, k);
    if (!w.rocket) play(soundFor(k));
    g.pitch = clamp(g.pitch + (RECOIL[k] || 0.005), -1.45, 1.45);
  }
}

// ---------- frame ----------

function interpolate(list, t) {
  let a = list[0], b = list[list.length - 1];
  for (let i = 0; i < list.length - 1; i++) {
    if (list[i].t <= t && list[i + 1].t >= t) { a = list[i]; b = list[i + 1]; break; }
  }
  const k = b.t === a.t ? 1 : clamp((t - a.t) / (b.t - a.t), 0, 1);
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
  return { ...b, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + turn * k, air: !b.gliding && Math.abs(b.y - a.y) > 0.45 };
}

function loop(now) {
  const g = game;
  if (!g) return;
  g.frame = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - g.last) / 1000);
  g.last = now;
  const r = g.renderer, b = g.body, alive = g.me.alive;

  while (input.commands.length) command(input.commands.shift());

  const item = g.slot ? g.me.inv[g.slot - 1] : null;
  const gun = item && isGun(item.k) ? WEAPONS[item.k] : null;
  const zoomed = alive && input.aim && !g.build && !!gun && !b.gliding;
  const scoped = zoomed && !!gun.zoom;
  const zoomFov = zoomed ? gun.zoom || 52 : 72;
  const sens = 0.0024 * (zoomed ? zoomFov / 90 : 1);
  g.yaw -= input.lookX * sens;
  g.pitch = clamp(g.pitch - input.lookY * sens, -1.45, 1.45);
  input.lookX = input.lookY = 0;

  const forward = { x: -Math.sin(g.yaw) * Math.cos(g.pitch), y: Math.sin(g.pitch), z: -Math.cos(g.yaw) * Math.cos(g.pitch) };

  // Move ourselves right away; the server checks it afterwards.
  let sprinting = false;
  if (alive && !g.ended) {
    const mv = input.move();
    const sin = Math.sin(g.yaw), cos = Math.cos(g.yaw);
    const mx = mv.x * cos + mv.z * sin, mz = -mv.x * sin + mv.z * cos;
    sprinting = input.sprint() && !zoomed && !!(mx || mz);
    let speed = sprinting ? SPRINT : RUN;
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

  // Third-person camera that does not clip through walls or hills.
  const right = { x: Math.cos(g.yaw), z: -Math.sin(g.yaw) };
  const head = { x: focus.x, y: focus.y + 1.85, z: focus.z };
  // Pull the shoulder offset in when a wall is right beside us.
  const offset = zoomed ? 0.75 : 0.85;
  const side = Math.max(0, Math.min(offset, g.world.raycast(head, { x: right.x, y: 0, z: right.z }, offset + 0.4).dist - 0.4));
  const pivot = { x: head.x + right.x * side, y: head.y, z: head.z + right.z * side };
  const want = zoomed ? (scoped ? 0.3 : 2.6) : b.gliding && alive ? 9 : 5;
  const back = { x: -forward.x, y: -forward.y, z: -forward.z };
  const dist = Math.max(0.3, Math.min(want, g.world.raycast(pivot, back, want + 0.3).dist - 0.3));
  const cx = pivot.x + back.x * dist, cz = pivot.z + back.z * dist;
  r.camera.position.set(cx, Math.max(groundHeight(cx, cz) + 0.25, pivot.y + back.y * dist), cz);
  r.camera.lookAt(r.camera.position.x + forward.x, r.camera.position.y + forward.y, r.camera.position.z + forward.z);
  const fov = zoomed ? zoomFov : sprinting || (b.gliding && alive) ? 79 : 72;
  if (Math.abs(r.camera.fov - fov) > 0.1) {
    r.camera.fov += (fov - r.camera.fov) * Math.min(1, dt * 12);
    r.camera.updateProjectionMatrix();
  }
  $('#scope').classList.toggle('on', scoped);

  // Posing before shooting, so muzzle flashes line up.
  if (alive) {
    r.poseCharacter(g.id, g.names.get(g.id), {
      ...b, yaw: g.yaw, pitch: g.pitch, moving: g.moving, air: !b.grounded && !b.gliding,
      held: g.build ? 'none' : g.slot === 0 ? 'hatchet' : item?.k || 'none',
    }, dt, true);
    if (scoped) r.character(g.id).g.visible = false;
  }
  for (const [id, s] of poses) r.poseCharacter(id, g.names.get(id), s, dt, false);

  // Building and shooting.
  const busy = panelOpen();
  let ghost = null, canBuild = false;
  if (alive && !g.ended && g.build && !b.gliding && !busy) {
    ghost = buildTarget(g.build, b.x, b.y, b.z, g.yaw, g.pitch, g.mat);
    canBuild = g.world.canPlace(ghost) && g.me[g.mat] >= BUILD_COST;
    if (input.fire && canBuild && now >= g.nextFire) {
      g.nextFire = now + 180;
      g.acts.push({ a: 'build', ...ghost });
    }
  } else if (alive && !g.ended && !busy && input.fire && input.locked()) {
    useItemOrFire(now, forward);
  }
  input.clicked = false;
  r.showGhost(ghost, canBuild);

  r.setRing(g.ring[0], g.ring[1], g.ring[2]);
  r.render(dt, focus);

  if (now - g.hudAt > 80) {
    g.hudAt = now;
    const inside = !alive || Math.hypot(b.x - g.ring[0], b.z - g.ring[1]) <= g.ring[2];
    hud.update({ me: g.me, ring: g.ring, alive: g.alive, slot: g.slot, mat: g.mat, inside, x: focus.x, z: focus.z, yaw: g.yaw, chests: g.world.chests });
    if (g.me.use > 0) hud.progress(`Using ${CONSUMABLES[g.me.using]?.name || 'item'}`, 1 - g.me.use / (CONSUMABLES[g.me.using]?.time || 3));
    else if (g.me.reload > 0 && item && isGun(item.k)) hud.progress('Reloading', 1 - g.me.reload / reloadOf(item.k, item.r));
    else hud.progress(null);
    const near = alive && !b.gliding && !busy ? nearbyItem() : null;
    const full = near && !g.me.inv.includes(null) && !g.me.inv.some((s) => s?.k === near.k && CONSUMABLES[s.k] && s.n < CONSUMABLES[s.k].stack);
    hud.prompt(near, full);
    show('#take', !!near && input.touch);
    show('#pause', alive && !input.locked() && !g.ended && !busy);
    show('#crosshair', alive && !scoped);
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
$('#quality').value = quality;
$('#quality').onchange = () => {
  quality = $('#quality').value;
  store('ringfall-quality', quality);
  stopBackdrop();
  startBackdrop();
};

$('#hotbar').addEventListener('pointerdown', (e) => {
  const slot = e.target.closest('[data-slot]')?.dataset.slot;
  if (slot !== undefined && game) input.commands.push(`slot${slot}`);
});

// Inventory: click two slots to swap them, or drag one onto another.
$('#bagCards').addEventListener('click', (e) => {
  if (!game) return;
  const drop = e.target.closest('[data-drop]');
  if (drop) {
    game.acts.push({ a: 'drop', i: Number(drop.dataset.drop) });
    game.picked = 0;
    return;
  }
  const i = Number(e.target.closest('[data-card]')?.dataset.card);
  if (!i) return;
  if (game.picked) return swap(game.picked, i);
  game.picked = i;
  hud.bag(game.me, i);
});
$('#bagCards').addEventListener('dragstart', (e) => e.dataTransfer.setData('text/plain', e.target.closest('[data-card]').dataset.card));
$('#bagCards').addEventListener('dragover', (e) => e.preventDefault());
$('#bagCards').addEventListener('drop', (e) => {
  e.preventDefault();
  const from = Number(e.dataTransfer.getData('text/plain')), to = Number(e.target.closest('[data-card]')?.dataset.card);
  if (game && from && to) swap(from, to);
});
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => { closePanels(); input.lock(); };

addEventListener('resize', () => (game || backdrop)?.renderer.resize());

let icons = {};
try { icons = renderIcons(); } catch (e) { console.warn('Item pictures could not be drawn', e); }
hud.init(icons);
$('#name').value = stored('ringfall-name') || '';
// Wait for the fonts so names and labels drawn on canvases use them.
document.fonts.load('20px "Lilita One"').catch(() => {}).finally(() => { if (!socket || !game) startBackdrop(); });
loadBoard();
