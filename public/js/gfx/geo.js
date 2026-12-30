// Small helpers for building models out of coloured primitive shapes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const color = new THREE.Color();
const matrix = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler();

// One coloured, positioned shape, ready to be merged.
export function part(geometry, hex, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  matrix.compose(new THREE.Vector3(...pos), quat.setFromEuler(euler.set(...rot)), new THREE.Vector3(...scale));
  g.applyMatrix4(matrix);
  color.set(hex);
  const n = g.attributes.position.count, colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

export const merge = (parts) => mergeGeometries(parts);

export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
export const rbox = (w, h, d, r = 0.06) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
export const cyl = (top, bottom, h, seg = 10) => new THREE.CylinderGeometry(top, bottom, h, seg);
export const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg);
export const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 4, 10);

export const vertexMaterial = (extra = {}) => new THREE.MeshLambertMaterial({ vertexColors: true, ...extra });

export function canvasTexture(draw, width = 128, height = width, repeat = false) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d'), width, height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Soft round dot, used for glows, dust and smoke.
export const dotTexture = () => canvasTexture((g, s) => {
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
}, 64);
