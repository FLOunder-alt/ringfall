// Characters, weapons, loot and chests. Everything is modelled in code.
import * as THREE from 'three';
import { part, merge, box, rbox, ball, cyl, cone, capsule, vertexMaterial, canvasTexture } from './geo.js';
import { HELD, AMMO } from '../../shared/items.js';

const HALF_PI = Math.PI / 2;
const METAL = 0x333a4d, DARK = 0x1e222f, STEEL = 0x9aa5bd, WOOD = 0xa36a3c, BRASS = 0xe2b04a;

// ---------- weapons: grip at the origin, barrel toward -z ----------

const tube = (r, len, hex, x, y, z) => part(cyl(r, r, len, 10), hex, [x, y, z], [HALF_PI, 0, 0]);
const grip = (hex = DARK) => part(rbox(0.08, 0.2, 0.1, 0.02), hex, [0, -0.09, 0.03], [0.28, 0, 0]);

const WEAPON_PARTS = {
  hatchet: () => [
    part(cyl(0.035, 0.045, 0.95, 8), WOOD, [0, 0, -0.18], [HALF_PI, 0, 0]),
    part(rbox(0.07, 0.34, 0.16), STEEL, [0, 0.08, -0.6]),
    part(cone(0.17, 0.2, 4), 0xdfe6f5, [0, 0.3, -0.6], [0, Math.PI / 4, 0], [0.35, 1, 1]),
    part(rbox(0.09, 0.09, 0.2), 0xd8583f, [0, 0, -0.6]),
    part(cyl(0.05, 0.05, 0.14, 8), DARK, [0, 0, 0.18], [HALF_PI, 0, 0]),
  ],
  pistol: () => [
    part(rbox(0.09, 0.11, 0.36), STEEL, [0, 0.06, -0.08]),
    part(rbox(0.095, 0.05, 0.32), METAL, [0, -0.01, -0.07]),
    part(rbox(0.1, 0.03, 0.12), 0x3ea6ff, [0, 0.12, 0.01]),
    tube(0.025, 0.06, DARK, 0, 0.06, -0.28),
    grip(),
  ],
  revolver: () => [
    tube(0.035, 0.34, STEEL, 0, 0.08, -0.27),
    part(cyl(0.075, 0.075, 0.13, 8), METAL, [0, 0.05, -0.04], [HALF_PI, 0, 0]),
    part(rbox(0.07, 0.11, 0.2), STEEL, [0, 0.05, 0.06]),
    part(rbox(0.03, 0.03, 0.3), BRASS, [0, 0.13, -0.26]),
    grip(WOOD),
  ],
  smg: () => [
    part(rbox(0.11, 0.15, 0.46), 0x40506e, [0, 0.05, -0.1]),
    tube(0.035, 0.18, DARK, 0, 0.06, -0.4),
    part(rbox(0.07, 0.26, 0.09), DARK, [0, -0.12, -0.2]),
    part(rbox(0.06, 0.09, 0.22), METAL, [0, 0.04, 0.22]),
    part(rbox(0.115, 0.035, 0.3), 0xffd23f, [0, 0.1, -0.1]),
    part(rbox(0.04, 0.06, 0.06), DARK, [0, 0.15, -0.24]),
    grip(),
  ],
  rifle: () => [
    part(rbox(0.11, 0.15, 0.5), METAL, [0, 0.05, -0.08]),
    part(rbox(0.1, 0.11, 0.28), 0xc98a46, [0, 0.04, -0.46]),
    tube(0.03, 0.34, DARK, 0, 0.07, -0.72),
    part(rbox(0.08, 0.24, 0.11), DARK, [0, -0.11, -0.2], [0.35, 0, 0]),
    part(rbox(0.09, 0.13, 0.28), 0xc98a46, [0, 0.0, 0.3], [-0.18, 0, 0]),
    part(rbox(0.05, 0.06, 0.26), DARK, [0, 0.16, -0.08]),
    part(rbox(0.04, 0.09, 0.04), DARK, [0, 0.12, -0.62]),
    grip(),
  ],
  burst: () => [
    part(rbox(0.12, 0.17, 0.56), 0x3f6d66, [0, 0.05, -0.12]),
    tube(0.028, 0.26, DARK, -0.028, 0.07, -0.52),
    tube(0.028, 0.26, DARK, 0.028, 0.07, -0.52),
    part(rbox(0.08, 0.2, 0.12), DARK, [0, -0.11, 0.14]),
    part(rbox(0.1, 0.14, 0.2), METAL, [0, 0.03, 0.26]),
    part(rbox(0.06, 0.05, 0.34), 0xe8edf8, [0, 0.16, -0.12]),
    grip(),
  ],
  marksman: () => [
    part(rbox(0.1, 0.14, 0.52), 0x8a7650, [0, 0.04, -0.08]),
    tube(0.028, 0.62, DARK, 0, 0.07, -0.63),
    tube(0.05, 0.3, METAL, 0, 0.19, -0.1),
    tube(0.062, 0.05, DARK, 0, 0.19, -0.27),
    part(rbox(0.04, 0.07, 0.06), DARK, [0, 0.12, -0.08]),
    part(rbox(0.08, 0.16, 0.1), DARK, [0, -0.08, -0.18]),
    part(rbox(0.09, 0.16, 0.3), 0x8a7650, [0, -0.01, 0.33], [-0.15, 0, 0]),
    grip(),
  ],
  scatter: () => [
    part(rbox(0.12, 0.14, 0.36), 0x8b3f34, [0, 0.04, -0.02]),
    tube(0.05, 0.56, METAL, 0, 0.08, -0.46),
    tube(0.035, 0.42, DARK, 0, -0.01, -0.4),
    part(rbox(0.11, 0.09, 0.2), WOOD, [0, -0.01, -0.42]),
    part(rbox(0.1, 0.15, 0.3), WOOD, [0, -0.02, 0.29], [-0.22, 0, 0]),
    grip(),
  ],
  drum: () => [
    part(rbox(0.13, 0.16, 0.44), 0x5b3f7a, [0, 0.05, -0.08]),
    part(cyl(0.15, 0.15, 0.13, 14), DARK, [0, -0.1, -0.2], [0, 0, HALF_PI]),
    part(cyl(0.06, 0.06, 0.14, 10), BRASS, [0, -0.1, -0.2], [0, 0, HALF_PI]),
    tube(0.055, 0.32, METAL, 0, 0.07, -0.44),
    part(rbox(0.09, 0.13, 0.26), METAL, [0, 0.02, 0.27]),
    grip(),
  ],
  chaingun: () => [
    part(rbox(0.18, 0.2, 0.36), 0x59606f, [0, 0.02, 0]),
    ...[0, 1, 2, 3, 4, 5].map((i) => tube(0.026, 0.56, DARK, Math.cos(i * 1.047) * 0.075, 0.03 + Math.sin(i * 1.047) * 0.075, -0.45)),
    tube(0.11, 0.05, BRASS, 0, 0.03, -0.66),
    tube(0.11, 0.05, BRASS, 0, 0.03, -0.3),
    part(rbox(0.14, 0.2, 0.22), 0x4f6b3a, [0, -0.17, 0]),
    part(rbox(0.04, 0.12, 0.24), DARK, [0, 0.18, -0.02]),
    grip(),
  ],
  longshot: () => [
    part(rbox(0.11, 0.15, 0.6), 0x2f5d50, [0, 0.04, -0.1]),
    tube(0.032, 0.86, DARK, 0, 0.07, -0.82),
    part(rbox(0.09, 0.09, 0.12), METAL, [0, 0.07, -1.24]),
    tube(0.065, 0.42, DARK, 0, 0.21, -0.1),
    tube(0.085, 0.08, METAL, 0, 0.21, -0.33),
    tube(0.075, 0.06, METAL, 0, 0.21, 0.12),
    part(rbox(0.04, 0.08, 0.06), DARK, [0, 0.13, -0.1]),
    part(rbox(0.09, 0.19, 0.34), 0x2f5d50, [0, -0.01, 0.36], [-0.12, 0, 0]),
    part(rbox(0.02, 0.26, 0.02), STEEL, [-0.07, -0.13, -0.5], [0, 0, -0.35]),
    part(rbox(0.02, 0.26, 0.02), STEEL, [0.07, -0.13, -0.5], [0, 0, 0.35]),
    grip(),
  ],
  boomtube: () => [
    tube(0.14, 1.0, 0x5a7d3c, 0, 0.14, -0.14),
    tube(0.17, 0.12, DARK, 0, 0.14, -0.66),
    tube(0.17, 0.14, DARK, 0, 0.14, 0.38),
    tube(0.145, 0.08, 0xffd23f, 0, 0.14, -0.36),
    part(cone(0.11, 0.2, 10), 0xd8483f, [0, 0.14, -0.77], [-HALF_PI, 0, 0]),
    part(rbox(0.05, 0.12, 0.2), DARK, [-0.14, 0.24, -0.2]),
    part(rbox(0.07, 0.18, 0.09), DARK, [0, -0.06, -0.3]),
    grip(),
  ],
  bandage: () => [
    part(cyl(0.12, 0.12, 0.18, 14), 0xf4efe2, [0, 0, 0], [0, 0, HALF_PI]),
    part(cyl(0.05, 0.05, 0.19, 10), 0xd9cdb0, [0, 0, 0], [0, 0, HALF_PI]),
    part(box(0.18, 0.03, 0.16), 0xf4efe2, [0, -0.11, 0.08]),
  ],
  medkit: () => [
    part(rbox(0.2, 0.3, 0.44, 0.05), 0xf2f5fb, [0, 0, 0]),
    part(box(0.215, 0.18, 0.07), 0x2fbf6a, [0, 0, 0]),
    part(box(0.215, 0.07, 0.18), 0x2fbf6a, [0, 0, 0]),
    part(rbox(0.06, 0.05, 0.18), DARK, [0, 0.18, 0]),
  ],
  mini: () => [
    part(cyl(0.085, 0.095, 0.18, 12), 0x55c8ff, [0, 0, 0]),
    part(cyl(0.04, 0.06, 0.07, 10), 0x9fe2ff, [0, 0.12, 0]),
    part(cyl(0.045, 0.045, 0.05, 10), BRASS, [0, 0.17, 0]),
  ],
  jug: () => [
    part(rbox(0.24, 0.32, 0.26, 0.09), 0x2f8fff, [0, 0, 0]),
    part(rbox(0.25, 0.12, 0.27, 0.03), 0xbfe9ff, [0, -0.02, 0]),
    part(cyl(0.06, 0.08, 0.09, 10), 0x55c8ff, [0, 0.2, 0]),
    part(cyl(0.07, 0.07, 0.06, 10), BRASS, [0, 0.27, 0]),
    part(new THREE.TorusGeometry(0.08, 0.022, 8, 14, Math.PI), DARK, [0, 0.16, 0.11], [0, HALF_PI, 0]),
  ],
};

const ammoParts = (type) => {
  const c = AMMO[type].color;
  const out = [part(rbox(0.34, 0.2, 0.24, 0.03), 0x4a5540, [0, 0, 0]), part(box(0.35, 0.06, 0.25), c, [0, 0.02, 0])];
  for (let i = -1; i <= 1; i++) out.push(part(capsule(0.03, 0.08), BRASS, [i * 0.09, 0.14, 0]));
  return out;
};

const cache = new Map();
export function itemGeometry(key) {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = merge(key.startsWith('ammo:') ? ammoParts(key.slice(5)) : WEAPON_PARTS[key]())));
  return g;
}

// Where the barrel ends, for muzzle flashes.
export const MUZZLE = { pistol: 0.34, revolver: 0.46, smg: 0.52, rifle: 0.92, burst: 0.68, marksman: 0.96, scatter: 0.76, drum: 0.62, chaingun: 0.76, longshot: 1.32, boomtube: 0.8 };

// Side-on thumbnails for the hotbar, rendered once from the same models.
export function renderIcons() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 112;
  const gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556080, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 4, 2);
  scene.add(sun);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const material = vertexMaterial();
  const icons = {};
  const keys = [...Object.keys(WEAPON_PARTS), ...Object.keys(AMMO).map((a) => `ammo:${a}`)];
  for (const key of keys) {
    const mesh = new THREE.Mesh(itemGeometry(key), material);
    mesh.geometry.computeBoundingBox();
    const b = mesh.geometry.boundingBox;
    const cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
    const half = Math.max((b.max.z - b.min.z) / 2, ((b.max.y - b.min.y) / 2) * (192 / 112)) * 1.12;
    Object.assign(camera, { left: -half, right: half, top: (half * 112) / 192, bottom: (-half * 112) / 192 });
    camera.updateProjectionMatrix();
    camera.position.set(3, cy + 0.5, cz - 0.35);
    camera.lookAt(0, cy, cz);
    scene.add(mesh);
    gl.render(scene, camera);
    scene.remove(mesh);
    icons[key] = canvas.toDataURL();
  }
  material.dispose();
  gl.dispose();
  gl.forceContextLoss();
  return icons;
}

// ---------- characters ----------

const SKINS = [0xffd9b8, 0xf1bd8e, 0xd59a6a, 0xa86f46, 0x74492f];
const OUTFITS = [0xf25f5c, 0x3b9df2, 0xf7b32b, 0x4fbf6b, 0xb565e0, 0xff8c42, 0x2ec4b6, 0xf06595, 0x8d99ae, 0x6c63ff, 0xc0d63a, 0x9c6644];
const HAIR = [0x3a2a1e, 0xd9a441, 0x1c1c22, 0xb5562b, 0xe9e4d8, 0x5b3fa0];

function lookFor(id) {
  return {
    skin: SKINS[(id * 3) % SKINS.length],
    main: OUTFITS[(id * 5 + 1) % OUTFITS.length],
    accent: OUTFITS[(id * 7 + 4) % OUTFITS.length],
    pants: [0x2f3b5c, 0x46372b, 0x2d4a3e, 0x3d3d48][id % 4],
    hair: HAIR[(id * 11) % HAIR.length],
    hat: (id + 2) % 6,
    pack: id % 3,
  };
}

function headParts(l) {
  const out = [
    part(cyl(0.11, 0.13, 0.12), l.skin, [0, 0.03, 0]),
    part(rbox(0.5, 0.5, 0.46, 0.19), l.skin, [0, 0.31, 0]),
    part(ball(0.035, 8, 6), 0x20253a, [-0.11, 0.33, -0.23], [0, 0, 0], [1, 1.4, 0.6]),
    part(ball(0.035, 8, 6), 0x20253a, [0.11, 0.33, -0.23], [0, 0, 0], [1, 1.4, 0.6]),
    part(box(0.11, 0.025, 0.02), l.hair, [-0.11, 0.42, -0.232], [0, 0, 0.12]),
    part(box(0.11, 0.025, 0.02), l.hair, [0.11, 0.42, -0.232], [0, 0, -0.12]),
    part(box(0.12, 0.022, 0.02), 0x8a4038, [0, 0.19, -0.23]),
    part(ball(0.035, 8, 6), l.skin, [0, 0.27, -0.235]),
  ];
  const hair = () => [part(rbox(0.53, 0.2, 0.5, 0.09), l.hair, [0, 0.54, 0.01]), part(rbox(0.52, 0.34, 0.16, 0.07), l.hair, [0, 0.36, 0.19])];
  if (l.hat === 0) {          // cap
    out.push(...hair(), part(rbox(0.55, 0.19, 0.5, 0.09), l.main, [0, 0.59, 0]), part(rbox(0.34, 0.04, 0.22, 0.02), l.main, [0, 0.53, -0.3]));
  } else if (l.hat === 1) {   // helmet with visor
    out.push(part(ball(0.34), l.main, [0, 0.4, 0.02], [0, 0, 0], [1, 0.95, 1]), part(rbox(0.46, 0.14, 0.08, 0.04), 0x6fe3ff, [0, 0.36, -0.28]), part(box(0.08, 0.06, 0.56), l.accent, [0, 0.72, 0.02]));
  } else if (l.hat === 2) {   // beanie
    out.push(part(rbox(0.54, 0.24, 0.5, 0.11), l.accent, [0, 0.58, 0]), part(rbox(0.55, 0.08, 0.51, 0.03), l.main, [0, 0.49, 0]), part(ball(0.09), l.main, [0, 0.74, 0]));
  } else if (l.hat === 3) {   // ponytail
    out.push(...hair(), part(capsule(0.09, 0.24), l.hair, [0, 0.33, 0.33], [-0.5, 0, 0]), part(ball(0.07), l.accent, [0, 0.49, 0.27]));
  } else if (l.hat === 4) {   // hood and goggles
    out.push(part(rbox(0.6, 0.55, 0.42, 0.2), l.main, [0, 0.38, 0.09]), part(rbox(0.56, 0.12, 0.44, 0.05), l.main, [0, 0.6, -0.04]));
    for (const x of [-0.11, 0.11]) out.push(part(cyl(0.08, 0.08, 0.04), DARK, [x, 0.52, -0.25], [HALF_PI, 0, 0]), part(cyl(0.055, 0.055, 0.045), 0xffd23f, [x, 0.52, -0.255], [HALF_PI, 0, 0]));
  } else {                    // spiky hair
    out.push(...hair());
    for (let i = -2; i <= 2; i++) out.push(part(cone(0.09, 0.22, 5), l.hair, [i * 0.1, 0.68 - Math.abs(i) * 0.025, -0.02], [-0.2, 0, -i * 0.22]));
  }
  return out;
}

function torsoParts(l) {
  const out = [
    part(rbox(0.56, 0.62, 0.34, 0.13), l.main, [0, 0.37, 0]),
    part(rbox(0.5, 0.2, 0.3, 0.08), l.pants, [0, 0.03, 0]),
    part(rbox(0.58, 0.1, 0.36, 0.03), 0x2a2430, [0, 0.11, 0]),
    part(box(0.12, 0.09, 0.02), BRASS, [0, 0.11, -0.19]),
    part(rbox(0.4, 0.34, 0.06, 0.03), l.accent, [0, 0.42, -0.165]),
    part(box(0.08, 0.6, 0.37), 0x2a2430, [-0.17, 0.4, 0], [0, 0, 0.04]),
    part(box(0.08, 0.6, 0.37), 0x2a2430, [0.17, 0.4, 0], [0, 0, -0.04]),
    part(rbox(0.13, 0.12, 0.08), 0x2a2430, [-0.17, 0.17, -0.18]),
    part(rbox(0.13, 0.12, 0.08), 0x2a2430, [0.17, 0.17, -0.18]),
  ];
  if (l.pack === 0) out.push(part(rbox(0.44, 0.5, 0.24, 0.09), 0x55637f, [0, 0.4, 0.27]), part(cyl(0.09, 0.09, 0.5), l.accent, [0, 0.69, 0.27], [0, 0, HALF_PI]));
  else if (l.pack === 1) out.push(part(capsule(0.11, 0.34), STEEL, [-0.13, 0.4, 0.27]), part(capsule(0.11, 0.34), STEEL, [0.13, 0.4, 0.27]), part(box(0.4, 0.08, 0.26), DARK, [0, 0.4, 0.27]));
  else out.push(part(rbox(0.36, 0.36, 0.2, 0.14), l.main, [0, 0.35, 0.25]), part(rbox(0.22, 0.14, 0.08), DARK, [0, 0.27, 0.36]));
  return out;
}

const armParts = (l, side) => [
  part(ball(0.13), l.main, [0, 0, 0]),
  part(capsule(0.095, 0.16), l.main, [0, -0.15, 0]),
  part(capsule(0.083, 0.14), l.skin, [0, -0.38, 0]),
  part(cyl(0.1, 0.1, 0.09), l.accent, [0, -0.3, 0]),
  part(rbox(0.15, 0.15, 0.15, 0.05), 0x2a2430, [side * -0.005, -0.54, 0]),
];
const thighParts = (l) => [part(capsule(0.12, 0.2), l.pants, [0, -0.2, 0])];
const shinParts = (l) => [
  part(capsule(0.1, 0.18), l.pants, [0, -0.17, 0]),
  part(rbox(0.19, 0.12, 0.17, 0.05), l.accent, [0, -0.02, -0.04]),
  part(rbox(0.23, 0.2, 0.34, 0.08), 0x2a2430, [0, -0.35, -0.05]),
  part(rbox(0.245, 0.06, 0.36, 0.02), 0xd8d2c4, [0, -0.44, -0.05]),
];

// A striped wing for gliding.
function gliderGeometry(l) {
  const parts = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (0.25 + i * 0.5);
      parts.push(part(box(0.5, 0.05, 1.1 - i * 0.2), i % 2 ? l.accent : l.main, [x, 3.15 - i * i * 0.035, i * 0.08], [0, 0, -side * i * 0.07]));
    }
    parts.push(part(box(0.04, 1.35, 0.04), DARK, [side * 0.5, 2.45, -0.05], [0, 0, -side * 0.2]));
    parts.push(part(cone(0.1, 0.34, 6), BRASS, [side * 1.98, 2.86, 0.3], [HALF_PI, 0, 0]));
  }
  parts.push(part(cyl(0.035, 0.035, 0.9), DARK, [0, 1.85, -0.35], [0, 0, HALF_PI]));
  return merge(parts);
}

const bodyCache = new Map();
function bodyGeometry(id) {
  const l = lookFor(id), key = JSON.stringify(l);
  let g = bodyCache.get(key);
  if (!g) {
    g = {
      head: merge(headParts(l)), torso: merge(torsoParts(l)), armL: merge(armParts(l, -1)), armR: merge(armParts(l, 1)),
      thigh: merge(thighParts(l)), shin: merge(shinParts(l)), glider: gliderGeometry(l),
    };
    bodyCache.set(key, g);
  }
  return g;
}

function nameSprite(name) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: canvasTexture((g, w, h) => {
      g.font = 'bold 34px Rubik, "Trebuchet MS", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 7;
      g.strokeStyle = 'rgba(10,18,45,.9)';
      g.strokeText(name, w / 2, h / 2);
      g.fillStyle = '#fff';
      g.fillText(name, w / 2, h / 2);
    }, 320, 64),
    transparent: true, depthWrite: false,
  }));
  sprite.scale.set(2.4, 0.48, 1);
  sprite.position.y = 2.5;
  return sprite;
}

export class Character {
  constructor(id, name, material) {
    const geo = bodyGeometry(id);
    const mesh = (g) => {
      const m = new THREE.Mesh(g, material);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    };
    const pivot = (parent, x, y, z, child) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      if (child) g.add(child);
      parent.add(g);
      return g;
    };
    this.g = new THREE.Group();
    this.hips = pivot(this.g, 0, 0.9, 0);
    this.spine = pivot(this.hips, 0, 0, 0, mesh(geo.torso));
    this.head = pivot(this.spine, 0, 0.7, 0, mesh(geo.head));
    this.arms = [pivot(this.spine, -0.36, 0.58, 0, mesh(geo.armL)), pivot(this.spine, 0.36, 0.58, 0, mesh(geo.armR))];
    for (const a of this.arms) a.rotation.order = 'YXZ';
    this.legs = [-0.16, 0.16].map((x) => {
      const hip = pivot(this.hips, x, -0.02, 0, mesh(geo.thigh));
      const knee = pivot(hip, 0, -0.41, 0, mesh(geo.shin));
      return { hip, knee };
    });
    // The held item lives in its own pivot at shoulder height so it follows the aim.
    this.aim = pivot(this.spine, 0.2, 0.5, 0);
    this.item = mesh(itemGeometry('hatchet'));
    this.item.visible = false;
    this.aim.add(this.item);
    this.glider = mesh(geo.glider);
    this.label = nameSprite(name);
    this.g.add(this.glider, this.label);
    this.held = 'none';
    this.phase = 0;
    this.blend = 0;
    this.swing = 0;
    this.kick = 0;
    this.t = id;
  }

  setHeld(held) {
    if (held === this.held) return;
    this.held = held;
    this.item.visible = held !== 'none';
    if (held !== 'none') this.item.geometry = itemGeometry(held);
  }

  // s = { x, y, z, yaw, pitch, held, gliding, moving, air }
  pose(s, dt) {
    const g = this.g;
    g.position.set(s.x, s.y, s.z);
    g.rotation.y = s.yaw;
    this.t += dt;
    this.setHeld(typeof s.held === 'number' ? HELD[s.held] : s.held || 'none');
    this.glider.visible = s.gliding;

    const running = s.moving && !s.gliding && !s.air;
    this.blend += ((running ? 1 : 0) - this.blend) * Math.min(1, dt * 10);
    this.phase += dt * 11.5 * this.blend;
    const run = this.blend, step = Math.sin(this.phase);
    this.swing = Math.max(0, this.swing - dt * 3.6);
    this.kick = Math.max(0, this.kick - dt * 9);
    const chop = Math.sin(this.swing * Math.PI);
    const breathe = Math.sin(this.t * 2.1) * 0.012;

    this.hips.position.y = 0.9 + Math.abs(Math.cos(this.phase)) * 0.085 * run + breathe;
    this.spine.rotation.x = -0.16 * run + this.kick * 0.04;
    this.spine.rotation.y = step * 0.1 * run;
    this.head.rotation.x = s.pitch * 0.5 + 0.12 * run;

    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, leg = this.legs[i];
      if (s.gliding) {
        leg.hip.rotation.x = 0.25 - i * 0.35;
        leg.knee.rotation.x = -0.55;
      } else if (s.air) {
        leg.hip.rotation.x = i ? 0.75 : -0.2;
        leg.knee.rotation.x = i ? -1.1 : -0.5;
      } else {
        leg.hip.rotation.x = step * side * 0.85 * run;
        leg.knee.rotation.x = -Math.max(0, -Math.cos(this.phase) * side) * 1.35 * run - 0.04;
      }
    }

    const [left, right] = this.arms;
    const held = this.held;
    const gun = held !== 'none' && held !== 'hatchet' && !['bandage', 'medkit', 'mini', 'jug'].includes(held);
    const aim = s.pitch + this.kick * 0.12;
    this.aim.rotation.x = 0;
    this.item.position.set(0, -0.12, -0.45);
    this.item.rotation.set(0, 0, 0);
    if (s.gliding) {
      left.rotation.set(2.65, -0.25, 0);
      right.rotation.set(2.65, 0.25, 0);
      this.item.visible = false;
    } else {
      this.item.visible = held !== 'none';
      if (gun) {
        this.aim.rotation.x = aim;
        this.item.position.set(0.02, -0.13 + Math.sin(this.phase * 2) * 0.012 * run, -0.42 + this.kick * 0.09);
        right.rotation.set(1.3 + aim, 0.2, 0);
        left.rotation.set(1.42 + aim, -0.78, 0);
      } else if (held === 'hatchet') {
        const up = 0.55 + aim * 0.4 + chop * 1.7;
        right.rotation.set(up, 0.1, 0);
        left.rotation.set(-step * 0.8 * run + breathe * 3, 0, -0.1);
        this.aim.position.set(0.36, 0.58, 0);
        this.aim.rotation.x = up - HALF_PI;
        this.item.position.set(0, 0, -0.56);
        this.item.rotation.x = 0.9 - chop * 1.2;
      } else if (held !== 'none') {
        this.aim.rotation.x = aim * 0.4;
        this.item.position.set(0.06, -0.14, -0.46);
        right.rotation.set(1.2 + aim * 0.4, 0.15, 0);
        left.rotation.set(0.9, -0.55, 0);
      } else {
        right.rotation.set(step * 0.8 * run, 0, 0.1);
        left.rotation.set(-step * 0.8 * run, 0, -0.1);
      }
    }
    if (held !== 'hatchet') this.aim.position.set(0.2, 0.5, 0);
  }
}

// ---------- chests ----------

let chestCache = null;
export function chestGeometry() {
  if (chestCache) return chestCache;
  const make = (wood, trim) => ({
    base: merge([
      part(rbox(1.15, 0.55, 0.74, 0.06), wood, [0, 0.3, 0]),
      ...[-0.45, 0.45].map((x) => part(box(0.12, 0.58, 0.78), trim, [x, 0.3, 0])),
      part(box(1.19, 0.09, 0.78), trim, [0, 0.55, 0]),
      part(rbox(0.2, 0.24, 0.08), 0xfff1a8, [0, 0.42, -0.4]),
    ]),
    lid: merge([
      part(cyl(0.37, 0.37, 1.15, 12), wood, [0, 0, 0], [0, 0, HALF_PI], [0.75, 1, 1]),
      ...[-0.45, 0.45].map((x) => part(cyl(0.39, 0.39, 0.12, 12), trim, [x, 0, 0], [0, 0, HALF_PI], [0.75, 1, 1])),
    ]),
  });
  chestCache = { normal: make(0x7a4a9e, 0xffc933), supply: make(0xd6453d, 0xf2f5fb) };
  return chestCache;
}
