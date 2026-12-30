// Walls, floors and stairs. Thousands of pieces are drawn with a few instanced meshes.
import * as THREE from 'three';
import { part, merge, box, cyl, canvasTexture, vertexMaterial } from './geo.js';
import { CELL, LEVEL, HOUSE_COLORS, rng } from '../../shared/world.js';

const HALF_PI = Math.PI / 2;
const CHUNK = 170;
const W = 0xffffff;

// ---------- textures (light greys, tinted by colour) ----------

function speckle(g, s, rand, count, alpha) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha * 1.4})`;
    g.fillRect(rand() * s, rand() * s, 2 + rand() * 4, 2 + rand() * 3);
  }
}

const draw = {
  siding(g, s, rand) {
    g.fillStyle = '#f2f2f2';
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 32) {
      const grad = g.createLinearGradient(0, y, 0, y + 32);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.85, '#dedede');
      grad.addColorStop(1, '#8c8c8c');
      g.fillStyle = grad;
      g.fillRect(0, y, s, 32);
    }
    speckle(g, s, rand, 260, 0.04);
  },
  brick(g, s, rand) {
    g.fillStyle = '#9a9a9a';
    g.fillRect(0, 0, s, s);
    for (let row = 0; row < 10; row++) {
      for (let x = row % 2 ? -18 : 0; x < s; x += 36) {
        const v = 205 + rand() * 50;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x + 2, row * 25.6 + 2, 32, 22);
      }
    }
    speckle(g, s, rand, 500, 0.07);
  },
  log(g, s, rand) {
    for (let y = 0; y < s; y += 42.67) {
      const grad = g.createLinearGradient(0, y, 0, y + 42.67);
      grad.addColorStop(0, '#6a6a6a');
      grad.addColorStop(0.45, '#ffffff');
      grad.addColorStop(1, '#5e5e5e');
      g.fillStyle = grad;
      g.fillRect(0, y, s, 43);
    }
    g.strokeStyle = 'rgba(0,0,0,.18)';
    for (let i = 0; i < 40; i++) {
      const x = rand() * s, y = rand() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 20 + rand() * 40, y + rand() * 4 - 2);
      g.stroke();
    }
  },
  adobe(g, s, rand) {
    g.fillStyle = '#ececec';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,.035)' : 'rgba(255,255,255,.12)';
      g.beginPath();
      g.arc(rand() * s, rand() * s, 6 + rand() * 24, 0, 7);
      g.fill();
    }
    speckle(g, s, rand, 500, 0.05);
  },
  metal(g, s, rand) {
    for (let x = 0; x < s; x += 21.33) {
      const grad = g.createLinearGradient(x, 0, x + 21.33, 0);
      grad.addColorStop(0, '#8d8d8d');
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(1, '#8d8d8d');
      g.fillStyle = grad;
      g.fillRect(x, 0, 22, s);
    }
    g.fillStyle = '#777';
    for (let x = 10; x < s; x += 42.67) for (const y of [8, s - 10]) g.fillRect(x, y, 4, 4);
    speckle(g, s, rand, 120, 0.08);
  },
  planks(g, s, rand) {
    for (let i = 0; i < 5; i++) {
      const v = 210 + rand() * 45;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(0, i * 51.2, s, 51.2);
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fillRect(0, i * 51.2, s, 3);
      g.fillRect(rand() * s, i * 51.2, 3, 51.2);
      g.strokeStyle = 'rgba(0,0,0,.12)';
      for (let j = 0; j < 4; j++) {
        const y = i * 51.2 + 8 + rand() * 36;
        g.beginPath();
        g.moveTo(0, y);
        g.bezierCurveTo(s * 0.3, y - 6, s * 0.6, y + 6, s, y);
        g.stroke();
      }
    }
  },
  blocks(g, s, rand) {
    g.fillStyle = '#777';
    g.fillRect(0, 0, s, s);
    for (let row = 0; row < 4; row++) {
      for (let x = row % 2 ? -42 : 0; x < s; x += 85.33) {
        const v = 200 + rand() * 55;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath();
        g.roundRect(x + 3, row * 64 + 3, 80, 58, 9);
        g.fill();
      }
    }
    speckle(g, s, rand, 600, 0.08);
  },
  shingles(g, s, rand) {
    g.fillStyle = '#888';
    g.fillRect(0, 0, s, s);
    for (let row = 0; row < 8; row++) {
      for (let x = row % 2 ? -16 : 0; x < s; x += 32) {
        const v = 190 + rand() * 65;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath();
        g.roundRect(x + 1, row * 32, 30, 29, [0, 0, 12, 12]);
        g.fill();
      }
    }
  },
};

// ---------- geometry ----------

// Each look has a textured, tintable body and untinted trim.
const b = (w, h, d, x, y, z, rot, hex = W) => part(box(w, h, d), hex, [x, y, z], rot);

const STYLES = [
  { tex: 'siding', trim: 0xf6f2e8 },                 // painted house
  { tex: 'brick', trim: 0x8b8f9c },                  // town brick
  { tex: 'log', trim: 0x5a3a24 },                    // cabin
  { tex: 'adobe', trim: 0x8a5a3a },                  // desert
  { tex: 'metal', trim: 0x3a4154 },                  // industrial
];
const STYLE_TINT = [null, [0xc9735c, 0xb9bfd0, 0xd8b08a, 0x8fa3b8], [0xa9713f, 0x8c5c36, 0xbd8a52], [0xe9bd83, 0xdca06d, 0xf2d3a0], null];

export function houseTint(p) {
  const list = STYLE_TINT[p.style || 0];
  return list ? list[p.house % list.length] : HOUSE_COLORS[p.house];
}

function houseWall(style, window) {
  const t = STYLES[style].trim;
  const trim = [
    b(CELL, 0.16, 0.38, 0, LEVEL / 2 - 0.08, 0, [0, 0, 0], t),
    b(CELL, 0.22, 0.36, 0, -LEVEL / 2 + 0.11, 0, [0, 0, 0], style === 1 ? 0x6b6f7c : t),
    b(0.2, LEVEL, 0.4, -CELL / 2 + 0.1, 0, 0, [0, 0, 0], t),
    b(0.2, LEVEL, 0.4, CELL / 2 - 0.1, 0, 0, [0, 0, 0], t),
  ];
  if (window) {
    const glass = style === 4 ? 0x9fd8ff : 0x7fc4ee;
    trim.push(
      b(1.7, 1.25, 0.34, 0, 0.1, 0, [0, 0, 0], glass),
      b(1.9, 0.12, 0.44, 0, 0.77, 0, [0, 0, 0], t),
      b(2.0, 0.14, 0.52, 0, -0.58, 0, [0, 0, 0], t),
      b(0.12, 1.3, 0.42, -0.9, 0.1, 0, [0, 0, 0], t),
      b(0.12, 1.3, 0.42, 0.9, 0.1, 0, [0, 0, 0], t),
      b(0.08, 1.25, 0.4, 0, 0.1, 0, [0, 0, 0], t),
      b(1.7, 0.08, 0.4, 0, 0.1, 0, [0, 0, 0], t),
      b(0.55, 0.05, 0.36, -0.42, 0.45, 0, [0, 0, 0.6], 0xdff4ff),
    );
    if (style === 0) for (const x of [-1.22, 1.22]) trim.push(b(0.46, 1.35, 0.4, x, 0.1, 0, [0, 0, 0], 0x3f6e78));
  }
  if (style === 2) for (const x of [-CELL / 2 + 0.12, CELL / 2 - 0.12]) for (let i = 0; i < 4; i++) trim.push(part(cyl(0.17, 0.17, 0.5, 8), 0x8a5c38, [x, -1.1 + i * 0.72, 0], [HALF_PI, 0, 0]));
  return { tex: STYLES[style].tex, body: merge([b(CELL, LEVEL, 0.28, 0, 0, 0)]), trim: merge(trim) };
}

function floorLook(kind) {
  if (kind === 'roof') {
    const trim = [];
    for (const [w, d, x, z] of [[CELL, 0.14, 0, -CELL / 2 + 0.07], [CELL, 0.14, 0, CELL / 2 - 0.07], [0.14, CELL, -CELL / 2 + 0.07, 0], [0.14, CELL, CELL / 2 - 0.07, 0]]) trim.push(b(w, 0.16, d, x, 0.16, z, [0, 0, 0], 0x565d72));
    return { tex: 'shingles', body: merge([b(CELL, 0.24, CELL, 0, 0, 0)]), trim: merge(trim) };
  }
  return { tex: 'planks', body: merge([b(CELL, 0.24, CELL, 0, 0, 0)]), trim: merge([b(CELL, 0.1, 0.18, 0, -0.14, 0, [0, 0, 0], 0x6b4a30)]) };
}

function stairs(tex, trimColor) {
  const slope = Math.atan(LEVEL / CELL), len = Math.hypot(CELL, LEVEL);
  const body = [b(CELL - 0.3, 0.14, len, 0, -0.14, 0, [slope, 0, 0])];
  for (let i = 0; i < 8; i++) body.push(b(CELL - 0.3, 0.14, 0.52, 0, -LEVEL / 2 + (i + 0.62) * (LEVEL / 8) - 0.1, CELL / 2 - (i + 0.5) * (CELL / 8), [0, 0, 0]));
  const trim = [-1, 1].map((side) => b(0.18, 0.42, len, side * (CELL / 2 - 0.09), -0.05, 0, [slope, 0, 0], trimColor));
  return { tex, body: merge(body), trim: merge(trim) };
}

function playerWall(mat) {
  const c = mat === 'wood' ? 0x8a5a31 : 0x6d7282;
  const trim = [
    b(CELL, 0.24, 0.42, 0, LEVEL / 2 - 0.12, 0, [0, 0, 0], c),
    b(CELL, 0.24, 0.42, 0, -LEVEL / 2 + 0.12, 0, [0, 0, 0], c),
    b(0.24, LEVEL, 0.42, -CELL / 2 + 0.12, 0, 0, [0, 0, 0], c),
    b(0.24, LEVEL, 0.42, CELL / 2 - 0.12, 0, 0, [0, 0, 0], c),
    b(0.2, 4.3, 0.38, 0, 0, 0, [0, 0, 0.93], c),
  ];
  return { tex: mat === 'wood' ? 'planks' : 'blocks', body: merge([b(CELL, LEVEL, 0.26, 0, 0, 0)]), trim: merge(trim) };
}

function playerFloor(mat) {
  const c = mat === 'wood' ? 0x8a5a31 : 0x6d7282;
  const trim = [b(CELL, 0.28, 0.24, 0, 0, -CELL / 2 + 0.12, [0, 0, 0], c), b(CELL, 0.28, 0.24, 0, 0, CELL / 2 - 0.12, [0, 0, 0], c), b(0.24, 0.28, CELL, -CELL / 2 + 0.12, 0, 0, [0, 0, 0], c), b(0.24, 0.28, CELL, CELL / 2 - 0.12, 0, 0, [0, 0, 0], c)];
  return { tex: mat === 'wood' ? 'planks' : 'blocks', body: merge([b(CELL, 0.24, CELL, 0, 0, 0)]), trim: merge(trim) };
}

const PLAYER_TINT = { wood: 0xd9a05f, stone: 0xbcc2d2 };

export class Structures {
  constructor(scene) {
    this.scene = scene;
    this.looks = new Map();
    this.pools = new Map();
    this.slots = new Map();     // piece id -> pool
    this.anim = new Map();      // piece id -> {piece, t, kind}
    this.materials = new Map();
    this.textures = new Map();
    this.trimMaterial = vertexMaterial();
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
  }

  texture(name) {
    let t = this.textures.get(name);
    if (!t) this.textures.set(name, (t = canvasTexture((g, s) => draw[name](g, s, rng(name.length * 77)), 256)));
    return t;
  }

  lookKey(p) {
    if (p.house === undefined) return `${p.type}:${p.mat}`;
    const style = p.style || 0;
    if (p.type === 'wall') return `wall:h${style}:${(p.ix * 7 + p.iz * 13 + p.r * 3 + p.l * 5) % 3 ? 1 : 0}`;
    if (p.type === 'floor') return `floor:${p.roof ? 'roof' : 'in'}`;
    return `ramp:h:${style === 1 || style === 4 ? 'stone' : 'wood'}`;
  }

  look(key) {
    let l = this.looks.get(key);
    if (l) return l;
    const [type, a, v] = key.split(':');
    if (type === 'wall' && a[0] === 'h') l = houseWall(Number(a[1]), v === '1');
    else if (type === 'wall') l = playerWall(a);
    else if (type === 'floor' && (a === 'roof' || a === 'in')) l = floorLook(a);
    else if (type === 'floor') l = playerFloor(a);
    else l = a === 'h' ? stairs(v === 'wood' ? 'planks' : 'blocks', v === 'wood' ? 0x6b4a30 : 0x5c6273) : stairs(a === 'wood' ? 'planks' : 'blocks', a === 'wood' ? 0x7a4e2a : 0x676c7c);
    this.looks.set(key, l);
    return l;
  }

  material(tex) {
    let m = this.materials.get(tex);
    if (!m) this.materials.set(tex, (m = vertexMaterial({ map: this.texture(tex) })));
    return m;
  }

  makeMeshes(look, capacity) {
    return [new THREE.InstancedMesh(look.body, this.material(look.tex), capacity), new THREE.InstancedMesh(look.trim, this.trimMaterial, capacity)].map((m) => {
      m.count = 0;
      m.castShadow = m.receiveShadow = true;
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
      this.scene.add(m);
      return m;
    });
  }

  pool(p) {
    const look = this.lookKey(p);
    const key = `${look}@${Math.floor((p.ix * CELL) / CHUNK)},${Math.floor((p.iz * CELL) / CHUNK)}`;
    let pool = this.pools.get(key);
    if (!pool) this.pools.set(key, (pool = { look: this.look(look), ids: [], pieces: [], meshes: null, capacity: 16, dirty: true }));
    if (!pool.meshes) pool.meshes = this.makeMeshes(pool.look, pool.capacity);
    return pool;
  }

  grow(pool) {
    const old = pool.meshes;
    pool.capacity *= 2;
    pool.meshes = this.makeMeshes(pool.look, pool.capacity);
    pool.meshes.forEach((m, i) => {
      m.count = old[i].count;
      m.instanceMatrix.array.set(old[i].instanceMatrix.array);
      m.instanceColor.array.set(old[i].instanceColor.array);
      this.scene.remove(old[i]);
      old[i].dispose();
    });
  }

  matrix(p, scale = 1, shake = 0) {
    const d = this.dummy, x = p.ix * CELL, z = p.iz * CELL, y = p.l * LEVEL;
    d.rotation.set(0, 0, 0);
    if (p.type === 'wall') {
      d.position.set(p.r === 0 ? x + CELL / 2 : x, y + LEVEL / 2, p.r === 0 ? z : z + CELL / 2);
      d.rotation.y = p.r === 0 ? 0 : HALF_PI;
    } else if (p.type === 'floor') d.position.set(x + CELL / 2, y - 0.08, z + CELL / 2);
    else {
      d.position.set(x + CELL / 2, y + LEVEL / 2, z + CELL / 2);
      d.rotation.y = p.r * HALF_PI;
    }
    d.position.x += shake;
    d.position.z += shake;
    d.scale.setScalar(scale);
    d.updateMatrix();
    return d.matrix;
  }

  paint(pool, i, p) {
    const health = 0.45 + 0.55 * Math.max(0, p.hp / p.max);
    const tint = p.house === undefined ? PLAYER_TINT[p.mat] : p.type === 'wall' ? houseTint(p) : p.type === 'floor' && p.roof ? [0xc85a48, 0x4f7fae, 0x8a5fa8, 0x4f8f6a, 0xb8763a][p.house % 5] : p.mat === 'wood' ? 0xc99462 : 0xaab0c0;
    pool.meshes[0].setColorAt(i, this.color.set(tint).multiplyScalar(health));
    pool.meshes[1].setColorAt(i, this.color.setScalar(health));
    for (const m of pool.meshes) m.instanceColor.needsUpdate = true;
  }

  add(p, animate = false) {
    const pool = this.pool(p);
    if (pool.ids.length >= pool.capacity) this.grow(pool);
    const i = pool.ids.length;
    pool.ids.push(p.id);
    pool.pieces.push(p);
    this.slots.set(p.id, pool);
    for (const m of pool.meshes) {
      m.count = i + 1;
      m.setMatrixAt(i, this.matrix(p, animate ? 0.6 : 1));
      m.instanceMatrix.needsUpdate = true;
    }
    this.paint(pool, i, p);
    pool.dirty = true;
    if (animate) this.anim.set(p.id, { p, t: 0.2, pop: true });
  }

  update(p) {
    const pool = this.slots.get(p.id);
    if (!pool) return;
    this.paint(pool, pool.ids.indexOf(p.id), p);
    this.anim.set(p.id, { p, t: 0.18 });
  }

  remove(id) {
    const pool = this.slots.get(id);
    if (!pool) return null;
    const i = pool.ids.indexOf(id), last = pool.ids.length - 1, piece = pool.pieces[i];
    for (const m of pool.meshes) {
      if (i !== last) {
        m.instanceMatrix.array.copyWithin(i * 16, last * 16, last * 16 + 16);
        m.instanceColor.array.copyWithin(i * 3, last * 3, last * 3 + 3);
        m.instanceColor.needsUpdate = true;
      }
      m.count = last;
      m.instanceMatrix.needsUpdate = true;
    }
    pool.ids[i] = pool.ids[last];
    pool.pieces[i] = pool.pieces[last];
    pool.ids.pop();
    pool.pieces.pop();
    this.slots.delete(id);
    this.anim.delete(id);
    pool.dirty = true;
    return piece;
  }

  tick(dt) {
    for (const [id, a] of this.anim) {
      const pool = this.slots.get(id);
      if (!pool) continue;
      a.t -= dt;
      const done = a.t <= 0;
      const scale = a.pop && !done ? 1 - (a.t / 0.2) * 0.4 : 1;
      const shake = !a.pop && !done ? Math.sin(a.t * 110) * 0.05 : 0;
      const i = pool.ids.indexOf(id);
      for (const m of pool.meshes) {
        m.setMatrixAt(i, this.matrix(a.p, scale, shake));
        m.instanceMatrix.needsUpdate = true;
      }
      if (done) this.anim.delete(id);
    }
    // Keep culling bounds right after changes.
    for (const pool of this.pools.values()) {
      if (!pool.dirty) continue;
      pool.dirty = false;
      for (const m of pool.meshes) m.computeBoundingSphere();
    }
  }
}
