// Shared by the browser and the Worker: map generation, collision, movement, ray casts.
// Both sides build the same map from one seed, so the map is never sent over the network.

export const CELL = 4;          // build grid width
export const LEVEL = 3;         // build grid height
export const HALF = 200;        // the island spans -HALF..HALF
export const RADIUS = 0.45;     // player radius
export const HEIGHT = 1.9;
export const EYE = 1.6;
export const STEP = 0.65;       // ledges this low are walked up
export const GRAVITY = 24;
export const RUN = 7.5;
export const SPRINT = 10;
export const GLIDE = 17;
export const MAX_LEVEL = 8;
export const BUILD_COST = 10;
export const MAT_HP = { wood: 90, stone: 160 };
export const HOUSE_COLORS = [0xe8785a, 0x6fb7d6, 0xf2c14e, 0x8fc97a, 0xc79be0, 0xf29ac0];

export const WEAPONS = [
  { id: 'hatchet', name: 'Hatchet', dmg: 20, rate: 0.45, range: 3.4 },
  { id: 'rifle', name: 'Rifle', dmg: 19, rate: 0.17, range: 190, mag: 30, spread: 0.014, pellets: 1, reload: 2.0, ammo: 30 },
  { id: 'shotgun', name: 'Scatter', dmg: 11, rate: 0.9, range: 32, mag: 5, spread: 0.065, pellets: 8, reload: 2.4, ammo: 10 },
  { id: 'longshot', name: 'Longshot', dmg: 85, rate: 1.4, range: 300, mag: 3, spread: 0.02, pellets: 1, reload: 2.6, ammo: 6 },
];
export const SLOT_MED = 4;
export const SLOT_POT = 5;
export const USE_TIME = { med: 3, pot: 2 };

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

export const PLACES = [
  { name: 'Copper Hollow', x: -110, z: -105 },
  { name: 'Driftwood Pier', x: 110, z: -115 },
  { name: 'Mossgate', x: -125, z: 80 },
  { name: 'Sunny Acres', x: 100, z: 100 },
  { name: 'Lantern Square', x: 0, z: 0 },
  { name: 'Frostpine Camp', x: 5, z: -145 },
];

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

export function nodeBox(n) {
  const r = n.kind === 'tree' ? 0.5 : 1.2;
  return { x0: n.x - r, x1: n.x + r, y0: 0, y1: n.kind === 'tree' ? 6 : 1.8, z0: n.z - r, z1: n.z + r };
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

export class World {
  constructor() {
    this.pieces = new Map();   // id -> piece
    this.keys = new Map();     // grid key -> piece
    this.nodes = new Map();    // id -> tree or rock
    this.chests = [];
    this.pads = [];
    this.grid = new Map();     // "cx,cz" -> Set of pieces and nodes
    this.nextId = 1;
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
    if (p.l === 0) return true;
    // Above ground level a piece needs a neighbour to hang from.
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const s = this.grid.get(`${p.ix + i},${p.iz + j}`);
        if (s) for (const o of s) if (o.type && (o.l === p.l || o.l === p.l - 1)) return true;
      }
    }
    return false;
  }

  // First thing hit by a ray: the ground, a build piece, a tree or a rock.
  raycast(o, d, max) {
    let best = { dist: max };
    if (d.y < -1e-6) {
      const t = -o.y / d.y;
      if (t >= 0 && t < best.dist) best = { dist: t, ground: true };
    }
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

    if (body.grounded && body.y < 0.3 && world.pads.some((p) => Math.hypot(p.x - body.x, p.z - body.z) < 1.3)) {
      body.boost = 0.9;
      body.gliding = true;
      body.grounded = false;
    }
    if (body.boost > 0) {
      body.boost -= h;
      body.vy = 22;
    } else if (body.gliding) body.vy = input.dive ? -24 : -9.5;
    else body.vy = Math.max(-40, body.vy - GRAVITY * h);
    let ny = body.y + body.vy * h;

    let ground = 0;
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

    const snap = body.grounded && body.vy <= 0 && ny - ground < 0.45; // stick to ramps going down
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

export function generateWorld(seed) {
  const rand = rng(seed);
  const world = new World();
  const used = [];   // house footprints, so nothing overlaps
  const free = (x, z, r) => used.every((u) => x + r < u.x0 || x - r > u.x1 || z + r < u.z0 || z - r > u.z1);
  let chestId = 1;
  const chest = (x, y, z) => world.chests.push({ id: chestId++, x, y, z, open: false });

  function house(cx, cz) {
    const w = 2 + Math.floor(rand() * 2), d = 2 + Math.floor(rand() * 2);
    const floors = rand() < 0.4 ? 2 : 1;
    const box = { x0: cx * CELL - 2, x1: (cx + w) * CELL + 2, z0: cz * CELL - 2, z1: (cz + d) * CELL + 2 };
    if (used.some((u) => box.x0 < u.x1 && box.x1 > u.x0 && box.z0 < u.z1 && box.z1 > u.z0)) return;
    used.push(box);
    const color = Math.floor(rand() * HOUSE_COLORS.length);
    const mat = rand() < 0.6 ? 'wood' : 'stone';
    const add = (type, ix, iz, l, r) => world.addPiece({ type, ix, iz, l, r, mat, house: color });
    for (let l = 0; l < floors; l++) {
      const walls = [];
      for (let i = 0; i < w; i++) walls.push([cx + i, cz, 0], [cx + i, cz + d, 0]);
      for (let j = 0; j < d; j++) walls.push([cx, cz + j, 1], [cx + w, cz + j, 1]);
      const doors = new Set();
      if (l === 0) {
        doors.add(Math.floor(rand() * w) * 2 + Math.floor(rand() * 2));
        doors.add(w * 2 + Math.floor(rand() * d) * 2 + Math.floor(rand() * 2));
      }
      walls.forEach((v, i) => {
        if (!doors.has(i)) add('wall', v[0], v[1], l, v[2]);
      });
      // Ceiling of this storey; leave a hole where the stairs come up.
      for (let i = 0; i < w; i++) {
        for (let j = 0; j < d; j++) {
          if (l < floors - 1 && i === 0 && j === 0) continue;
          add('floor', cx + i, cz + j, l + 1, 0);
        }
      }
      if (l < floors - 1) add('ramp', cx, cz, l, 1);
    }
    chest((cx + w - 0.5) * CELL, 0.05, (cz + d - 0.5) * CELL);
    if (rand() < 0.45) chest((cx + w - 0.5) * CELL, floors * LEVEL + 0.05, (cz + 0.5) * CELL);
  }

  for (const place of PLACES) {
    const bx = Math.floor(place.x / CELL), bz = Math.floor(place.z / CELL);
    for (let i = 0; i < 7; i++) house(bx + Math.floor(rand() * 12) - 6, bz + Math.floor(rand() * 12) - 6);
  }
  for (let i = 0; i < 8; i++) house(Math.floor(rand() * 80) - 40, Math.floor(rand() * 80) - 40);
  for (let i = 0; i < 16; i++) {
    const x = rand() * 340 - 170, z = rand() * 340 - 170;
    if (free(x, z, 1)) chest(x, 0, z);
  }

  const padRand = rng(seed ^ 0x51ed);
  for (let i = 0; i < 60 && world.pads.length < 14; i++) {
    const x = padRand() * 320 - 160, z = padRand() * 320 - 160;
    if (!free(x, z, 3)) continue;
    world.pads.push({ x, z });
    used.push({ x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2 });
  }

  let nodeId = 1;
  const scatter = (kind, count, hp) => {
    for (let i = 0; i < count; i++) {
      const x = rand() * 384 - 192, z = rand() * 384 - 192, s = 0.8 + rand() * 0.5;
      if (!free(x, z, 2)) continue;
      if (world.chests.some((c) => Math.hypot(c.x - x, c.z - z) < 3)) continue;
      world.addNode({ id: nodeId++, kind, x, z, s, hp });
    }
  };
  scatter('tree', 320, 100);
  scatter('rock', 110, 150);
  return world;
}
