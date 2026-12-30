// Shared by the browser and the Worker: terrain, map generation, collision, movement, ray casts.
// Both sides build the same map from one seed, so the map is never sent over the network.
import { randomGun, randomConsumable, ammoPack, WEAPONS } from './items.js';

export const CELL = 4;          // build grid width
export const LEVEL = 3;         // build grid height
export const HALF = 340;        // the island spans -HALF..HALF
export const RADIUS = 0.45;     // player radius
export const HEIGHT = 1.9;
export const EYE = 1.6;
export const STEP = 0.65;       // ledges this low are walked up
export const GRAVITY = 24;
export const RUN = 7.5;
export const SPRINT = 10.5;
export const GLIDE = 19;
export const DROP_HEIGHT = 120;
export const MAX_LEVEL = 16;
export const MAX_GROUND = 30;
export const BUILD_COST = 10;
export const MAT_HP = { wood: 90, stone: 160 };
export const HOUSE_COLORS = [0xe8705a, 0x5fb4d9, 0xf5c04a, 0x86c96f, 0xbd93e0, 0xf08fbc, 0xf0efe6, 0x4f8f8a];

// Direction index -> horizontal unit vector. Matches yaw: 0 looks toward -z.
export const DIRS = [[0, -1], [-1, 0], [0, 1], [1, 0]];
export const dirFromYaw = (yaw) => ((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- the island ----------

export const PLACES = [
  { name: 'Lantern Square', x: 0, z: 0, kind: 'city', r: 52 },
  { name: 'Frostpine Camp', x: 10, z: -250, kind: 'camp', r: 46 },
  { name: 'Driftwood Pier', x: 225, z: -215, kind: 'harbor', r: 46 },
  { name: 'Copper Hollow', x: -215, z: -200, kind: 'works', r: 50 },
  { name: 'Mossgate', x: -245, z: 25, kind: 'village', r: 48 },
  { name: 'Sunny Acres', x: 185, z: 150, kind: 'farm', r: 52 },
  { name: 'Dust Bowl', x: -190, z: 220, kind: 'desert', r: 48 },
  { name: 'Cactus Junction', x: 30, z: 250, kind: 'desert', r: 44 },
  { name: 'Neon Docks', x: 255, z: 10, kind: 'works', r: 46 },
  { name: 'Willow Lake', x: -105, z: -95, kind: 'lake', r: 44 },
  { name: 'Hilltop Keep', x: 125, z: -90, kind: 'keep', r: 60 },
];
export const LAKE = { x: -105, z: -95, r: 27, depth: 1.3 };
export const KEEP = { x: 125, z: -90, r: 70, top: 34, h: 12 };

// Smooth hills: [x, z, radius, height]
export const HILLS = [
  [-95, -255, 75, 26], [105, -200, 65, 20], [-280, -105, 70, 18], [-130, 95, 80, 22],
  [95, 65, 55, 12], [-60, 165, 60, 14], [275, -100, 60, 16], [110, 265, 65, 18],
  [-285, 135, 55, 14], [285, 250, 75, 24], [-285, 290, 60, 16], [60, -125, 42, 8],
];

export function groundHeight(x, z) {
  let h = 0;
  for (const [hx, hz, r, top] of HILLS) {
    const dx = x - hx, dz = z - hz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) h = Math.max(h, top * (0.5 + 0.5 * Math.cos((Math.PI * Math.sqrt(d2)) / r)));
  }
  // The keep sits on a flat-topped mesa.
  const kd = Math.hypot(x - KEEP.x, z - KEEP.z);
  if (kd < KEEP.r) {
    const t = clamp((KEEP.r - kd) / (KEEP.r - KEEP.top), 0, 1);
    h = Math.max(h, KEEP.h * t * t * (3 - 2 * t));
  }
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  if (ld < LAKE.r) h -= LAKE.depth * Math.min(1, (LAKE.r - ld) / 9);
  return h;
}

export function biomeAt(x, z) {
  const wobble = Math.sin(x * 0.031) * 18 + Math.cos(z * 0.043) * 14;
  if (z + wobble < -185) return 'snow';
  if (z + wobble > 185 && x < 130) return 'desert';
  if (x + wobble < -160) return 'autumn';
  return 'grass';
}

// ---------- pieces and collision ----------

export const pieceKey = (p) => (p.type === 'wall' ? `w:${p.ix}:${p.iz}:${p.l}:${p.r}` : `${p.type[0]}:${p.ix}:${p.iz}:${p.l}`);

// Which cells a piece touches, for the spatial hash.
function pieceCells(p) {
  if (p.type !== 'wall') return [[p.ix, p.iz]];
  return p.r === 0 ? [[p.ix, p.iz], [p.ix, p.iz - 1]] : [[p.ix, p.iz], [p.ix - 1, p.iz]];
}

export function pieceBox(p) {
  const x = p.ix * CELL, z = p.iz * CELL, y = p.l * LEVEL;
  if (p.type === 'wall') {
    return p.r === 0
      ? { x0: x, x1: x + CELL, y0: y, y1: y + LEVEL, z0: z - 0.15, z1: z + 0.15 }
      : { x0: x - 0.15, x1: x + 0.15, y0: y, y1: y + LEVEL, z0: z, z1: z + CELL };
  }
  if (p.type === 'floor') return { x0: x, x1: x + CELL, y0: y - 0.2, y1: y + 0.05, z0: z, z1: z + CELL };
  return { x0: x, x1: x + CELL, y0: y, y1: y + LEVEL, z0: z, z1: z + CELL };
}

export function rampHeight(p, x, z) {
  const u = clamp((x - p.ix * CELL) / CELL, 0, 1);
  const v = clamp((z - p.iz * CELL) / CELL, 0, 1);
  const t = [1 - v, 1 - u, v, u][p.r];
  return p.l * LEVEL + t * LEVEL;
}

export const TREE_KINDS = ['pine', 'snowpine', 'oak', 'autumn', 'palm', 'cactus'];

export function nodeBox(n) {
  const rock = n.kind === 'rock';
  const r = rock ? 1.2 * n.s : n.v === 'cactus' ? 0.4 : 0.5;
  return { x0: n.x - r, x1: n.x + r, y0: n.y - 0.5, y1: n.y + (rock ? 1.7 * n.s : 6), z0: n.z - r, z1: n.z + r };
}

export function rayBox(o, d, b) {
  let t0 = 0, t1 = Infinity;
  const axes = [[o.x, d.x, b.x0, b.x1], [o.y, d.y, b.y0, b.y1], [o.z, d.z, b.z0, b.z1]];
  for (const [p, v, lo, hi] of axes) {
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return Infinity;
      continue;
    }
    let a = (lo - p) / v, c = (hi - p) / v;
    if (a > c) [a, c] = [c, a];
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return Infinity;
  }
  return t0;
}

function rayRamp(o, d, p) {
  // Height along the ray is linear, so solve ray.y == surface height.
  const x0 = p.ix * CELL, z0 = p.iz * CELL;
  const a = [1 - (o.z - z0) / CELL, 1 - (o.x - x0) / CELL, (o.z - z0) / CELL, (o.x - x0) / CELL][p.r];
  const b = [-d.z / CELL, -d.x / CELL, d.z / CELL, d.x / CELL][p.r];
  const den = d.y - LEVEL * b;
  if (Math.abs(den) < 1e-9) return Infinity;
  const s = (p.l * LEVEL + LEVEL * a - o.y) / den;
  if (s < 0) return Infinity;
  const x = o.x + d.x * s, z = o.z + d.z * s;
  return x >= x0 && x <= x0 + CELL && z >= z0 && z <= z0 + CELL ? s : Infinity;
}

// Distance to the terrain along a ray: march, then refine.
function rayGround(o, d, max) {
  const under = (t) => o.y + d.y * t < groundHeight(o.x + d.x * t, o.z + d.z * t);
  if (under(0)) return 0;
  let last = 0;
  for (let t = 2; last < max; t += 2) {
    const s = Math.min(t, max);
    if (d.y >= 0 && o.y + d.y * s > MAX_GROUND) return Infinity;
    if (under(s)) {
      let a = last, b = s;
      for (let i = 0; i < 7; i++) {
        const m = (a + b) / 2;
        if (under(m)) b = m;
        else a = m;
      }
      return b;
    }
    last = s;
  }
  return Infinity;
}

export class World {
  constructor() {
    this.pieces = new Map();   // id -> piece
    this.keys = new Map();     // grid key -> piece
    this.nodes = new Map();    // id -> tree or rock
    this.items = new Map();    // id -> loot lying on the ground
    this.chests = [];
    this.pads = [];
    this.grid = new Map();     // "cx,cz" -> Set of pieces and nodes
    this.nextId = 1;
    this.nextItem = 1;
  }

  bucket(cx, cz) {
    const k = `${cx},${cz}`;
    let s = this.grid.get(k);
    if (!s) this.grid.set(k, (s = new Set()));
    return s;
  }

  addPiece(p) {
    if (p.id === undefined) p.id = this.nextId;
    this.nextId = Math.max(this.nextId, p.id + 1);
    p.max = p.max ?? MAT_HP[p.mat];
    p.hp = p.hp ?? p.max;
    this.pieces.set(p.id, p);
    this.keys.set(pieceKey(p), p);
    for (const [cx, cz] of pieceCells(p)) this.bucket(cx, cz).add(p);
    return p;
  }

  removePiece(id) {
    const p = this.pieces.get(id);
    if (!p) return;
    this.pieces.delete(id);
    this.keys.delete(pieceKey(p));
    for (const [cx, cz] of pieceCells(p)) this.bucket(cx, cz).delete(p);
  }

  addNode(n) {
    this.nodes.set(n.id, n);
    this.bucket(Math.floor(n.x / CELL), Math.floor(n.z / CELL)).add(n);
  }

  removeNode(id) {
    const n = this.nodes.get(id);
    if (!n) return;
    this.nodes.delete(id);
    this.bucket(Math.floor(n.x / CELL), Math.floor(n.z / CELL)).delete(n);
  }

  addItem(it) {
    if (it.id === undefined) it.id = this.nextItem;
    this.nextItem = Math.max(this.nextItem, it.id + 1);
    this.items.set(it.id, it);
    return it;
  }

  near(x, z) {
    const out = new Set();
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const s = this.grid.get(`${cx + i},${cz + j}`);
        if (s) for (const o of s) out.add(o);
      }
    }
    return out;
  }

  canPlace(p) {
    if (!['wall', 'floor', 'ramp'].includes(p.type) || !Object.hasOwn(MAT_HP, p.mat)) return false;
    if (![p.ix, p.iz, p.l, p.r].every(Number.isInteger)) return false;
    if (p.l < 0 || p.l >= MAX_LEVEL || p.r < 0 || p.r > 3 || (p.type === 'wall' && p.r > 1)) return false;
    const lim = HALF / CELL;
    if (Math.abs(p.ix) > lim || Math.abs(p.iz) > lim) return false;
    if (this.keys.has(pieceKey(p))) return false;
    // Resting on the ground?
    const x = p.ix * CELL, z = p.iz * CELL, base = p.l * LEVEL;
    const corners = p.type === 'wall'
      ? (p.r === 0 ? [[x, z], [x + 2, z], [x + 4, z]] : [[x, z], [x, z + 2], [x, z + 4]])
      : [[x, z], [x + 4, z], [x, z + 4], [x + 4, z + 4], [x + 2, z + 2]];
    const heights = corners.map(([a, b]) => groundHeight(a, b));
    if (base + (p.type === 'floor' ? 0 : LEVEL) < Math.min(...heights) - 0.1) return false; // fully buried
    if (base <= Math.max(...heights) + 0.3) return true;
    // Above ground a piece needs a neighbour to hang from.
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const s = this.grid.get(`${p.ix + i},${p.iz + j}`);
        if (s) for (const o of s) if (o.type && (o.l === p.l || o.l === p.l - 1)) return true;
      }
    }
    return false;
  }

  // First thing hit by a ray: terrain, a build piece, a tree or a rock.
  raycast(o, d, max) {
    let best = { dist: max };
    const g = rayGround(o, d, max);
    if (g < best.dist) best = { dist: g, ground: true };
    const seen = new Set();
    const steps = Math.ceil(max / CELL) + 1;
    for (let i = 0; i <= steps; i++) {
      const s = Math.min(i * CELL, max);
      if (s - CELL * 2 > best.dist) break;
      const cx = Math.floor((o.x + d.x * s) / CELL), cz = Math.floor((o.z + d.z * s) / CELL);
      for (let a = -1; a <= 1; a++) {
        for (let b = -1; b <= 1; b++) {
          const set = this.grid.get(`${cx + a},${cz + b}`);
          if (!set) continue;
          for (const obj of set) {
            if (seen.has(obj)) continue;
            seen.add(obj);
            const t = obj.type === 'ramp' ? rayRamp(o, d, obj) : rayBox(o, d, obj.type ? pieceBox(obj) : nodeBox(obj));
            if (t < best.dist) best = obj.type ? { dist: t, piece: obj } : { dist: t, node: obj };
          }
        }
      }
    }
    return best;
  }
}

// Where a new piece goes, given where the player stands and looks.
export function buildTarget(type, x, y, z, yaw, pitch, mat) {
  const d = dirFromYaw(yaw);
  const [dx, dz] = DIRS[d];
  const up = pitch > 0.45 ? 1 : 0;
  const lift = type === 'ramp' ? 1.6 : 0.6;
  const l = clamp(Math.floor((y + lift) / LEVEL) + up, 0, MAX_LEVEL - 1);
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  if (type === 'wall') {
    const [ix, iz, r] = [[cx, cz, 0], [cx, cz, 1], [cx, cz + 1, 0], [cx + 1, cz, 1]][d];
    return { type, ix, iz, l, r, mat };
  }
  const reach = type === 'ramp' ? 2.2 : pitch < -0.7 ? 0 : 2.6;
  return {
    type,
    ix: Math.floor((x + dx * reach) / CELL),
    iz: Math.floor((z + dz * reach) / CELL),
    l,
    r: type === 'ramp' ? d : 0,
    mat,
  };
}

function overlaps(b, x, y, z, r) {
  return x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1 && y + HEIGHT > b.y0 && y < b.y1;
}

// Moves a body {x,y,z,vy,grounded,gliding} by one frame.
export function stepBody(world, body, input, dt) {
  const speed = body.gliding ? GLIDE : input.speed ?? RUN;
  const subs = Math.max(1, Math.ceil((speed * dt) / 0.25), Math.ceil(dt / 0.034));
  const h = dt / subs;
  if (input.jump && body.grounded && !body.gliding) {
    body.vy = 8.6;
    body.grounded = false;
  }
  for (let s = 0; s < subs; s++) {
    const solids = world.near(body.x, body.z);
    const boxes = [];
    for (const o of solids) if (o.type !== 'ramp') boxes.push(o.type ? pieceBox(o) : nodeBox(o));

    for (const axis of ['x', 'z']) {
      const move = (axis === 'x' ? input.mx : input.mz) * speed * h;
      if (!move) continue;
      const nx = axis === 'x' ? body.x + move : body.x;
      const nz = axis === 'z' ? body.z + move : body.z;
      // Only block on entering a box, so nobody gets stuck inside a fresh build.
      const hit = boxes.some((b) => b.y1 > body.y + STEP && overlaps(b, nx, body.y, nz, RADIUS) && !overlaps(b, body.x, body.y, body.z, RADIUS));
      if (!hit) body[axis] = clamp(axis === 'x' ? nx : nz, -HALF, HALF);
    }

    const floor = groundHeight(body.x, body.z);
    if (body.grounded && body.y - floor < 0.3 && world.pads.some((p) => Math.hypot(p.x - body.x, p.z - body.z) < 1.3)) {
      body.boost = 1.1;
      body.gliding = true;
      body.grounded = false;
    }
    if (body.boost > 0) {
      body.boost -= h;
      body.vy = 24;
    } else if (body.gliding) body.vy = input.dive ? -28 : -10;
    else body.vy = Math.max(-40, body.vy - GRAVITY * h);
    let ny = body.y + body.vy * h;

    let ground = floor;
    for (const b of boxes) {
      if (b.y1 <= body.y + STEP && b.y1 > ground && body.x + RADIUS * 0.7 > b.x0 && body.x - RADIUS * 0.7 < b.x1 && body.z + RADIUS * 0.7 > b.z0 && body.z - RADIUS * 0.7 < b.z1) ground = b.y1;
    }
    for (const p of solids) {
      if (p.type !== 'ramp') continue;
      const x0 = p.ix * CELL, z0 = p.iz * CELL;
      if (body.x < x0 || body.x > x0 + CELL || body.z < z0 || body.z > z0 + CELL) continue;
      const top = rampHeight(p, body.x, body.z);
      if (top <= body.y + 0.9 && top > ground) ground = top;
    }

    if (body.vy > 0) {
      for (const b of boxes) {
        if (b.y0 >= body.y + HEIGHT - 0.05 && ny + HEIGHT > b.y0 && body.x + RADIUS > b.x0 && body.x - RADIUS < b.x1 && body.z + RADIUS > b.z0 && body.z - RADIUS < b.z1) {
          body.vy = 0;
          ny = b.y0 - HEIGHT;
        }
      }
    }

    const snap = body.grounded && body.vy <= 0 && ny - ground < 0.45; // stick to slopes going down
    if (body.vy <= 0 && (ny <= ground || snap)) {
      body.y = ground;
      body.vy = 0;
      body.grounded = true;
      body.gliding = false;
    } else {
      body.y = ny;
      body.grounded = false;
    }
  }
}

// ---------- map generation ----------

export function generateWorld(seed) {
  const rand = rng(seed);
  const world = new World();
  const used = [];   // footprints, so nothing overlaps
  const free = (x, z, r) => used.every((u) => x + r < u.x0 || x - r > u.x1 || z + r < u.z0 || z - r > u.z1);
  let chestId = 1;
  const chest = (x, y, z) => world.chests.push({ id: chestId++, x, y, z, open: false });
  const loot = (x, y, z) => {
    const roll = rand();
    if (roll < 0.5) {
      const gun = randomGun(rand);
      world.addItem({ x, y, z, ...gun });
      world.addItem({ x: x + 0.9, y, z: z + 0.3, ...ammoPack(WEAPONS[gun.k].ammo) });
    } else if (roll < 0.75) world.addItem({ x, y, z, ...randomConsumable(rand) });
    else world.addItem({ x, y, z, ...ammoPack(['light', 'medium', 'shells', 'heavy'][Math.floor(rand() * 4)]) });
  };

  // Claim a rectangle of flat (or uniformly raised) ground.
  function claim(cx, cz, w, d, level, margin = 2) {
    const box = { x0: cx * CELL - margin, x1: (cx + w) * CELL + margin, z0: cz * CELL - margin, z1: (cz + d) * CELL + margin };
    if (used.some((u) => box.x0 < u.x1 && box.x1 > u.x0 && box.z0 < u.z1 && box.z1 > u.z0)) return false;
    for (let i = 0; i <= w; i++) {
      for (let j = 0; j <= d; j++) {
        if (Math.abs(groundHeight((cx + i) * CELL, (cz + j) * CELL) - level * LEVEL) > 0.25) return false;
      }
    }
    used.push(box);
    return true;
  }

  // A building made of the same pieces players build with, so it can be broken.
  function building(cx, cz, { w = 2, d = 2, floors = 1, style = 0, mat = 'wood', color = 0, base = 0, stairs = true, chests = 1, margin = 2, door = 2 }) {
    if (!claim(cx, cz, w, d, base, margin)) return false;
    const add = (type, ix, iz, l, r, extra) => world.addPiece({ type, ix, iz, l, r, mat, house: color, style, ...extra });
    const stairCell = (l) => [0, l % 2];
    for (let f = 0; f < floors; f++) {
      const l = base + f;
      const walls = [];
      for (let i = 0; i < w; i++) walls.push([cx + i, cz, 0], [cx + i, cz + d, 0]);
      for (let j = 0; j < d; j++) walls.push([cx, cz + j, 1], [cx + w, cz + j, 1]);
      const doors = new Set();
      if (f === 0) {
        const first = Math.floor(rand() * w) * 2 + Math.floor(rand() * 2);
        doors.add(first);
        while (doors.size < Math.min(door, walls.length - 2)) doors.add(Math.floor(rand() * walls.length));
      }
      walls.forEach((v, i) => {
        if (!doors.has(i)) add('wall', v[0], v[1], l, v[2]);
      });
      const top = f === floors - 1;
      if (top || stairs) {
        const [sx, sz] = stairCell(f);
        for (let i = 0; i < w; i++) {
          for (let j = 0; j < d; j++) {
            if (!top && i === sx && j === sz) continue;
            add('floor', cx + i, cz + j, l + 1, 0, top ? { roof: true } : undefined);
          }
        }
        if (!top) add('ramp', cx + sx, cz + sz, l, 1);
      }
    }
    const y = base * LEVEL;
    if (chests > 0) chest((cx + w - 0.5) * CELL, y + 0.05, (cz + d - 0.5) * CELL);
    if (chests > 1 || rand() < 0.3) chest((cx + w - 0.5) * CELL, y + floors * LEVEL + 0.05, (cz + 0.5) * CELL);
    if (rand() < 0.6) loot((cx + 0.6) * CELL, y + 0.05, (cz + d - 0.5) * CELL);
    return true;
  }

  const int = (n) => Math.floor(rand() * n);
  const color = () => int(HOUSE_COLORS.length);
  const around = (place, spread, make, count) => {
    for (let n = 0, tries = 0; n < count && tries < count * 8; tries++) {
      const cx = Math.floor((place.x + (rand() - 0.5) * spread) / CELL), cz = Math.floor((place.z + (rand() - 0.5) * spread) / CELL);
      if (make(cx, cz)) n++;
    }
  };

  for (const place of PLACES) {
    const bx = Math.floor(place.x / CELL), bz = Math.floor(place.z / CELL);
    if (place.kind === 'city') {
      building(bx - 1, bz - 1, { w: 2, d: 2, floors: 5, style: 1, mat: 'stone', color: 0, chests: 2, door: 4 });   // clock tower
      for (const [ox, oz] of [[-9, -9], [5, -9], [-9, 5], [5, 5]]) building(bx + ox, bz + oz, { w: 3, d: 3, floors: 2 + int(2), style: 1, mat: 'stone', color: color() });
      around(place, 100, (x, z) => building(x, z, { w: 2 + int(2), d: 2, floors: 1 + int(2), style: int(2), color: color() }), 8);
    } else if (place.kind === 'camp') {
      building(bx - 2, bz - 2, { w: 4, d: 3, floors: 2, style: 2, color: 6 });
      around(place, 88, (x, z) => building(x, z, { w: 2, d: 2, style: 2, color: 6 }), 9);
    } else if (place.kind === 'harbor') {
      building(bx + 5, bz - 6, { w: 2, d: 2, floors: 4, style: 1, mat: 'stone', color: 6, chests: 2 });            // lighthouse
      around(place, 84, (x, z) => building(x, z, { w: 2 + int(2), d: 2, floors: 1 + int(2), style: 0, color: color() }), 9);
    } else if (place.kind === 'works') {
      building(bx - 2, bz - 2, { w: 5, d: 4, floors: 2, style: 4, mat: 'stone', color: 7, stairs: false, chests: 2, door: 5 });
      building(bx + 5, bz + 3, { w: 4, d: 3, floors: 2, style: 4, mat: 'stone', color: 1, stairs: false, door: 4 });
      around(place, 90, (x, z) => building(x, z, { w: 1, d: 2, floors: 1 + int(2), style: 4, mat: 'stone', color: [0, 1, 2, 3][int(4)], chests: rand() < 0.5 ? 1 : 0, stairs: false }), 12);
    } else if (place.kind === 'village') {
      building(bx - 1, bz - 1, { w: 3, d: 3, floors: 3, style: 2, color: 6, chests: 2 });
      around(place, 92, (x, z) => building(x, z, { w: 2 + int(2), d: 2, floors: 1 + int(2), style: rand() < 0.5 ? 2 : 0, color: color() }), 10);
    } else if (place.kind === 'farm') {
      building(bx - 7, bz - 6, { w: 4, d: 5, floors: 2, style: 0, color: 0, stairs: false, chests: 2, door: 4 });    // barn
      building(bx + 4, bz - 7, { w: 4, d: 3, floors: 2, style: 0, color: 0, stairs: false, door: 3 });
      around(place, 96, (x, z) => building(x, z, { w: 2, d: 2 + int(2), floors: 1 + int(2), style: 0, color: 6 }), 6);
    } else if (place.kind === 'desert') {
      building(bx - 1, bz - 1, { w: 3, d: 3, floors: 2, style: 3, mat: 'stone', color: 2, chests: 2 });
      around(place, 86, (x, z) => building(x, z, { w: 2 + int(2), d: 2, floors: 1 + int(2), style: 3, mat: 'stone', color: [2, 0, 6][int(3)] }), 9);
    } else if (place.kind === 'lake') {
      around(place, 96, (x, z) => building(x, z, { w: 2, d: 2, floors: 1 + int(2), style: 2, color: 6 }), 6);
    } else if (place.kind === 'keep') {
      const base = KEEP.h / LEVEL;
      building(bx - 2, bz - 2, { w: 3, d: 3, floors: 3, style: 1, mat: 'stone', color: 6, base, chests: 2 });
      for (const [ox, oz] of [[-7, -7], [4, -7], [-7, 4], [4, 4]]) building(bx + ox, bz + oz, { w: 2, d: 2, floors: 3, style: 1, mat: 'stone', color: 6, base, chests: 1, margin: 0 });
      // Curtain walls with gaps for gates.
      for (let i = -5; i < 4; i++) {
        if (i === -1 || i === 0) continue;
        for (const [ix, iz, r] of [[bx + i, bz - 7, 0], [bx + i, bz + 6, 0], [bx - 7, bz + i, 1], [bx + 6, bz + i, 1]]) {
          const p = { type: 'wall', ix, iz, l: base, r, mat: 'stone', house: 6, style: 1 };
          if (!world.keys.has(pieceKey(p))) world.addPiece(p);
        }
      }
    }
  }
  // Lone cabins between the named places.
  around({ x: 0, z: 0 }, 580, (x, z) => building(x, z, { w: 2, d: 2, floors: 1 + int(2), style: int(3), color: color() }), 34);

  const open = (spread, r) => {
    for (let t = 0; t < 30; t++) {
      const x = (rand() - 0.5) * spread, z = (rand() - 0.5) * spread;
      if (free(x, z, r) && groundHeight(x, z) > -0.1) return { x, z, y: groundHeight(x, z) };
    }
    return null;
  };
  for (let i = 0; i < 40; i++) {
    const s = open(600, 1.5);
    if (s) chest(s.x, s.y, s.z);
  }
  for (let i = 0; i < 80; i++) {
    const s = open(620, 1.5);
    if (s) loot(s.x, s.y + 0.05, s.z);
  }
  // Every hilltop is worth the climb.
  for (const [x, z] of HILLS) if (free(x, z, 1)) chest(x, groundHeight(x, z), z);

  // Jump pads only go on flat ground.
  const padRand = rng(seed ^ 0x51ed);
  for (let i = 0; i < 400 && world.pads.length < 28; i++) {
    const x = padRand() * 560 - 280, z = padRand() * 560 - 280;
    if (!free(x, z, 3) || Math.abs(groundHeight(x, z)) > 0.05 || Math.abs(groundHeight(x + 2, z + 2)) > 0.05) continue;
    world.pads.push({ x, z });
    used.push({ x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2 });
  }

  let nodeId = 1;
  const addNode = (kind, v, x, z, s, hp) => {
    const y = groundHeight(x, z);
    if (y < -0.1 || !free(x, z, 2)) return;
    if (world.chests.some((c) => Math.abs(c.x - x) < 3 && Math.abs(c.z - z) < 3)) return;
    world.addNode({ id: nodeId++, kind, v, x, y, z, s, hp });
  };
  const treeFor = (x, z) => {
    const b = biomeAt(x, z);
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 45 && b !== 'snow') return 'palm';
    if (b === 'snow') return rand() < 0.8 ? 'snowpine' : 'pine';
    if (b === 'desert') return rand() < 0.75 ? 'cactus' : 'palm';
    if (b === 'autumn') return rand() < 0.75 ? 'autumn' : 'oak';
    return rand() < 0.55 ? 'oak' : 'pine';
  };
  const span = HALF * 2 - 16;
  // Forest clumps, then scattered trees.
  for (let c = 0; c < 70; c++) {
    const cx = (rand() - 0.5) * span, cz = (rand() - 0.5) * span;
    for (let i = 0; i < 11; i++) {
      const x = clamp(cx + (rand() - 0.5) * 34, -HALF + 5, HALF - 5), z = clamp(cz + (rand() - 0.5) * 34, -HALF + 5, HALF - 5);
      addNode('tree', treeFor(x, z), x, z, 0.8 + rand() * 0.5, 100);
    }
  }
  for (let i = 0; i < 520; i++) {
    const x = (rand() - 0.5) * span, z = (rand() - 0.5) * span;
    addNode('tree', treeFor(x, z), x, z, 0.8 + rand() * 0.5, 100);
  }
  for (let i = 0; i < 360; i++) {
    const x = (rand() - 0.5) * span, z = (rand() - 0.5) * span;
    addNode('rock', biomeAt(x, z), x, z, 0.7 + rand() * 0.7, 150);
  }
  return world;
}
