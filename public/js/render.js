// Puts the 3D scene together: lights, loot, players, effects and picture quality.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildScenery, SUN, HORIZON } from './gfx/scenery.js';
import { Structures } from './gfx/structures.js';
import { Character, itemGeometry, chestGeometry, MUZZLE } from './gfx/models.js';
import { vertexMaterial, dotTexture, canvasTexture, part, merge, cyl, cone } from './gfx/geo.js';
import { RARITY, AMMO, CONSUMABLES } from '../shared/items.js';
import { groundHeight } from '../shared/world.js';

const LEVELS = {
  high: { ratio: 1.5, shadow: 2048, range: 58, grass: 1, bloom: true },
  medium: { ratio: 1.25, shadow: 1024, range: 42, grass: 0.45, bloom: false },
  low: { ratio: 1, shadow: 0, range: 40, grass: 0, bloom: false },
};

// Warmer, punchier colours with a soft vignette.
const Grade = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 v; void main(){
    vec3 c = texture2D(tDiffuse, v).rgb;
    c = mix(vec3(dot(c, vec3(.299, .587, .114))), c, 1.14);
    c = (c - .5) * 1.05 + .5;
    c *= 1.0 - smoothstep(.45, .95, length(v - .5)) * .24;
    gl_FragColor = vec4(c, 1.);
  }`,
};

// One WebGL context per canvas, reused from match to match.
const contexts = new WeakMap();
function contextFor(canvas) {
  let gl = contexts.get(canvas);
  if (!gl) {
    gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.shadowMap.type = THREE.PCFShadowMap;
    contexts.set(canvas, gl);
  }
  return gl;
}

export class Renderer {
  constructor(canvas, world, { quality = 'auto' } = {}) {
    this.world = world;
    this.gl = contextFor(canvas);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HORIZON, 130, 560);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 2000);
    this.scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x8d7c58, 1.45));
    const sun = (this.sun = new THREE.DirectionalLight(0xffe4b4, 2.35));
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.06;
    this.scene.add(sun, sun.target);

    this.time = { value: 0 };
    this.focus = new THREE.Vector3();
    this.characters = new Map();
    this.chests = new Map();
    this.items = new Map();
    this.drops = [];
    this.effects = [];
    this.rockets = new Map();
    this.shake = 0;
    this.cull = 0;
    this.material = vertexMaterial();
    this.dot = dotTexture();

    Object.assign(this, buildScenery(this.scene, world, this.time, this.focus));
    this.structures = new Structures(this.scene);
    for (const p of world.pieces.values()) this.structures.add(p);
    for (const c of world.chests) this.addChest(c);
    for (const it of world.items.values()) this.addItem(it);
    this.buildPads();
    this.buildDebris();

    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(this.ghost.geometry), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    this.ghost.add(this.ghostEdges);
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.buildRing();

    this.auto = quality === 'auto';
    this.frames = 0;
    this.frameTime = 0;
    this.setQuality(this.auto ? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high') : quality);
  }

  // ---------- quality ----------

  setQuality(name) {
    const q = LEVELS[name] || LEVELS.medium;
    this.quality = LEVELS[name] ? name : 'medium';
    this.q = q;
    this.gl.setPixelRatio(Math.min(devicePixelRatio, q.ratio));
    this.gl.shadowMap.enabled = q.shadow > 0;
    this.sun.castShadow = q.shadow > 0;
    if (q.shadow) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      Object.assign(this.sun.shadow.camera, { left: -q.range, right: q.range, top: q.range, bottom: -q.range, near: 10, far: 320 });
      this.sun.shadow.camera.updateProjectionMatrix();
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.grass.mesh.visible = q.grass > 0;
    for (const m of this.details) m.visible = q.grass > 0;
    this.grass.mesh.geometry.instanceCount = Math.floor(this.grass.count * q.grass);
    this.disposeComposer();
    if (q.bloom) {
      const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.gl, target);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.5, 0.93);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.composer.addPass(new ShaderPass(Grade));
    }
    // Materials must rebuild when shadows switch on or off.
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.resize();
  }

  disposeComposer() {
    if (!this.composer) return;
    for (const p of this.composer.passes) p.dispose?.();
    this.composer.dispose();
    this.composer = this.bloom = null;
  }

  resize() {
    this.gl.setSize(innerWidth, innerHeight, false);
    this.composer?.setPixelRatio(this.gl.getPixelRatio());
    this.composer?.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  // ---------- world objects ----------

  addPiece(p) { this.structures.add(p, true); }
  updatePiece(p) { this.structures.update(p); }
  removePiece(id) {
    const p = this.structures.remove(id);
    if (p) this.burst({ x: (p.ix + (p.type === 'wall' && p.r ? 0 : 0.5)) * 4, y: p.l * 3 + 1, z: (p.iz + (p.type === 'wall' && !p.r ? 0 : 0.5)) * 4 }, p.mat === 'wood' ? 0xc99462 : 0xaab0c0, 16, 2);
  }

  cut(id, at, mat) {
    this.forest.shake(id);
    this.burst({ x: at[0], y: at[1], z: at[2] }, mat === 'wood' ? 0xd9a96a : 0xb9bfd0, 6, 0.2);
  }

  removeNode(id) {
    const n = this.forest.remove(id);
    if (n) this.burst({ x: n.x, y: n.y + 2, z: n.z }, n.kind === 'rock' ? 0x9aa0ad : 0x6fbf55, 22, 1.6);
  }

  showGhost(p, ok) {
    this.ghost.visible = !!p;
    if (!p) return;
    const g = this.ghost, x = p.ix * 4, z = p.iz * 4, y = p.l * 3;
    g.rotation.set(0, 0, 0, 'YXZ');
    if (p.type === 'wall') {
      g.scale.set(4, 3, 0.3);
      g.position.set(p.r === 0 ? x + 2 : x, y + 1.5, p.r === 0 ? z : z + 2);
      g.rotation.y = p.r === 0 ? 0 : Math.PI / 2;
    } else if (p.type === 'floor') {
      g.scale.set(4, 0.24, 4);
      g.position.set(x + 2, y, z + 2);
    } else {
      g.scale.set(4, 0.24, 5);
      g.position.set(x + 2, y + 1.5, z + 2);
      g.rotation.set(Math.atan(3 / 4), (p.r * Math.PI) / 2, 0, 'YXZ');
    }
    g.material.color.set(ok ? 0x4da3ff : 0xff4d4d);
  }

  addChest(c, fall = 0) {
    const g = new THREE.Group();
    const geo = chestGeometry()[c.supply ? 'supply' : 'normal'];
    const base = new THREE.Mesh(geo.base, this.material);
    const lid = new THREE.Mesh(geo.lid, this.material);
    lid.position.set(0, 0.62, 0);
    base.castShadow = lid.castShadow = true;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.75, 2.6, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: c.supply ? 0xff7a5c : 0xffdf70, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    beam.position.y = 1.6;
    if (c.supply) {
      beam.scale.set(2, 14, 2);
      beam.position.y = 18;
    }
    g.add(base, lid, beam);
    g.position.set(c.x, c.y, c.z);
    let chute = null;
    if (fall) {
      chute = new THREE.Mesh(merge([part(new THREE.SphereGeometry(1.8, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0xfff1d6, [0, 3, 0]), ...[-1.4, 1.4].map((x) => part(cyl(0.03, 0.03, 2.6, 4), 0x444444, [x / 2, 1.9, 0], [0, 0, -x / 2.6]))]), vertexMaterial({ side: THREE.DoubleSide }));
      g.add(chute);
      g.position.y = c.y + 90;
      this.drops.push({ g, chute, ground: c.y, left: fall, total: fall });
    }
    this.scene.add(g);
    this.chests.set(c.id, { g, lid, beam, c });
    if (c.open) this.openChest(c.id);
  }

  openChest(id) {
    const c = this.chests.get(id);
    if (!c || c.opened) return;
    c.opened = true;
    c.beam.visible = false;
    c.lid.rotation.x = 1.9;
    c.lid.position.set(0, 0.68, 0.5);
    if (c.g.visible) this.burst({ x: c.c.x, y: c.c.y + 0.6, z: c.c.z }, 0xffe27a, 12, 0.3);
  }

  addItem(it, from) {
    this.removeItem(it.id);
    const key = it.k === 'ammo' ? `ammo:${it.type}` : it.k;
    const tint = it.k === 'ammo' ? AMMO[it.type].color : CONSUMABLES[it.k] ? '#ffffff' : RARITY[it.r].color;
    const g = new THREE.Group();
    const mesh = new THREE.Mesh(itemGeometry(key), this.material);
    const big = it.k === 'ammo' ? 1 : CONSUMABLES[it.k] ? 1.5 : 1.15;
    mesh.scale.setScalar(big);
    mesh.position.y = 0.6;
    const glow = new THREE.Mesh(this.glowGeo ||= new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.dot, color: tint, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.position.y = 0.08;
    g.add(mesh, glow);
    if (it.k !== 'ammo' && !CONSUMABLES[it.k]) {
      const beam = new THREE.Mesh(this.beamGeo ||= new THREE.CylinderGeometry(0.04, 0.16, 2.6, 8, 1, true), new THREE.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.3 + it.r * 0.07, depthWrite: false, blending: THREE.AdditiveBlending }));
      beam.position.y = 1.4;
      g.add(beam);
    }
    g.position.set(it.x, it.y, it.z);
    this.scene.add(g);
    // Loot thrown from a chest or a player arcs into place.
    this.items.set(it.id, { g, mesh, it, from: from && new THREE.Vector3(...from), t: from ? 0 : 1 });
    if (from) g.position.copy(this.items.get(it.id).from);
  }

  removeItem(id) {
    const i = this.items.get(id);
    if (!i) return;
    this.scene.remove(i.g);
    i.g.traverse((o) => o.material && o.material !== this.material && o.material.dispose());
    this.items.delete(id);
  }

  buildPads() {
    const geo = merge([part(cyl(1.3, 1.55, 0.24, 24), 0x2d3a5c, [0, 0.12, 0]), part(cyl(0.95, 0.95, 0.06, 24), 0x17233f, [0, 0.26, 0])]);
    const glow = new THREE.MeshBasicMaterial({ color: 0x3df5d0 });
    const arrows = merge([0, 1].map((i) => part(cone(0.45, 0.35, 4), 0xffffff, [0, i * 0.45, 0])));
    this.pads = this.world.pads.map((p) => {
      const base = new THREE.Mesh(geo, this.material);
      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.11, 8, 32), glow);
      const arrow = new THREE.Mesh(arrows, new THREE.MeshBasicMaterial({ color: 0x8dffe8, transparent: true, opacity: 0.65 }));
      base.position.set(p.x, 0, p.z);
      base.receiveShadow = true;
      torus.position.set(p.x, 0.32, p.z);
      torus.rotation.x = Math.PI / 2;
      arrow.position.set(p.x, 1, p.z);
      this.scene.add(base, torus, arrow);
      return { arrow };
    });
  }

  buildRing() {
    this.ring = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 170, 128, 1, true), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { time: this.time, radius: { value: 1 } },
      vertexShader: 'varying vec2 v; varying float y; void main(){ v = uv; y = (modelMatrix * vec4(position, 1.)).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float time; uniform float radius; varying vec2 v; varying float y;
        void main(){
          float x = v.x * radius * 6.2831;
          float flow = sin(x * .35 + y * .5 - time * 2.) * sin(x * .11 - y * .9 + time * 1.3);
          float line = smoothstep(.92, 1., sin(y * 1.4 - time * 3. + sin(x * .2) * 2.));
          float low = smoothstep(14., 0., y);
          float a = .2 + flow * .09 + line * .16 + low * .3;
          vec3 c = mix(vec3(.36, .12, .85), vec3(.95, .55, 1.), line * .8 + low * .6);
          // Faint from afar so it never washes out the view; solid up close.
          float near = 1. - smoothstep(20., 220., gl_FragCoord.z / gl_FragCoord.w);
          a *= .35 + near * .75;
          gl_FragColor = vec4(c, a * smoothstep(165., 60., y));
          #include <colorspace_fragment>
        }`,
    }));
    this.ring.position.y = 80;
    this.scene.add(this.ring);
  }

  setRing(x, z, r) {
    this.ring.position.x = x;
    this.ring.position.z = z;
    this.ring.scale.set(Math.max(r, 0.1), 1, Math.max(r, 0.1));
    this.ring.material.uniforms.radius.value = r;
  }

  // ---------- players ----------

  character(id, name) {
    let c = this.characters.get(id);
    if (!c) {
      c = new Character(id, name, this.material);
      this.characters.set(id, c);
      this.scene.add(c.g);
    }
    return c;
  }

  poseCharacter(id, name, s, dt, isMe) {
    const c = this.character(id, name);
    const d = this.camera.position.distanceTo(c.g.position);
    c.g.visible = true;
    c.pose(s, dt);
    c.label.visible = !isMe && d < 42;
    // Puffs of dust under running and landing feet.
    const ground = groundHeight(s.x, s.z);
    const onFeet = !s.gliding && !s.air;
    if (onFeet && c.wasAir) this.puff({ x: s.x, y: s.y + 0.15, z: s.z }, 0xd8cfb8, 7, 1.5, 0.5);
    if (onFeet && s.moving && s.y - ground < 0.2 && (c.dust = (c.dust || 0) + dt) > 0.24 && d < 50) {
      c.dust = 0;
      this.puff({ x: s.x, y: s.y + 0.1, z: s.z }, 0xd8cfb8, 1, 0.8, 0.4);
    }
    c.wasAir = !onFeet;
  }

  removeCharacter(id) {
    const c = this.characters.get(id);
    if (!c) return;
    this.scene.remove(c.g);
    c.label.material.map.dispose();
    c.label.material.dispose();
    this.characters.delete(id);
  }

  swing(id) {
    const c = this.characters.get(id);
    if (c) c.swing = 1;
  }

  // ---------- effects ----------

  buildDebris() {
    const mesh = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.2), new THREE.MeshLambertMaterial(), 320);
    mesh.frustumCulled = false;
    this.debris = { mesh, next: 0, bits: [] };
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 320; i++) {
      mesh.setMatrixAt(i, zero);
      mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      this.debris.bits.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3() });
    }
    this.scene.add(mesh);
    this.dummy = new THREE.Object3D();
  }

  burst(at, color, count = 6, spread = 1) {
    const d = this.debris, c = new THREE.Color(color);
    for (let n = 0; n < count; n++) {
      const i = d.next++ % d.bits.length, b = d.bits[i];
      b.life = 0.6 + Math.random() * 0.5;
      b.p.set(at.x + (Math.random() - 0.5) * spread, at.y + (Math.random() - 0.3) * spread, at.z + (Math.random() - 0.5) * spread);
      b.v.set(Math.random() * 7 - 3.5, Math.random() * 6 + 1, Math.random() * 7 - 3.5);
      d.mesh.setColorAt(i, c);
    }
    d.mesh.instanceColor.needsUpdate = true;
  }

  effect(object, life, update) {
    this.scene.add(object);
    this.effects.push({ object, life, max: life, update });
  }

  sprite(at, color, size, additive) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.position.set(at.x, at.y, at.z);
    s.scale.setScalar(size);
    return s;
  }

  puff(at, color, count, size, life) {
    for (let i = 0; i < count; i++) {
      const s = this.sprite({ x: at.x + (Math.random() - 0.5) * size, y: at.y + Math.random() * 0.2, z: at.z + (Math.random() - 0.5) * size }, color, size * 0.4, false);
      this.effect(s, life * (0.7 + Math.random() * 0.6), (e, k, dt) => {
        e.object.position.y += dt * 0.7;
        e.object.scale.setScalar(size * (0.4 + (1 - k) * 0.9));
        e.object.material.opacity = k * 0.6;
      });
    }
  }

  tracer(a, b, color = 0xfff0a0) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const len = from.distanceTo(to);
    if (len < 0.1) return;
    const beam = new THREE.Mesh(this.tracerGeo ||= new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const dir = to.clone().sub(from).normalize();
    beam.lookAt(dir);
    const streak = Math.min(len, 9);
    beam.userData.shared = true;
    this.effect(beam, 0.11, (e, k) => {
      const head = Math.min(len, (1 - k) * len * 1.3 + streak);
      e.object.scale.set(0.05, 0.05, streak);
      e.object.position.copy(from).addScaledVector(dir, Math.max(streak / 2, head - streak / 2));
      e.object.material.opacity = 0.35 + k * 0.65;
    });
    this.effect(this.sprite(to, 0xffb13d, 0.6, true), 0.16, (e, k) => { e.object.material.opacity = k; e.object.scale.setScalar(0.3 + (1 - k) * 0.8); });
  }

  // Recoil and a flash at the end of the barrel.
  shot(id, weapon) {
    const c = this.characters.get(id);
    if (!c) return;
    c.kick = 1;
    if (!MUZZLE[weapon]) return;
    c.g.updateMatrixWorld(true);
    const at = new THREE.Vector3(0, weapon === 'boomtube' ? 0.14 : 0.06, -MUZZLE[weapon]).applyMatrix4(c.item.matrixWorld);
    const flash = this.sprite(at, 0xffc55a, weapon === 'scatter' || weapon === 'drum' || weapon === 'longshot' ? 1.3 : 0.75, true);
    flash.material.rotation = Math.random() * 6;
    this.effect(flash, 0.06, (e, k) => (e.object.material.opacity = k));
  }

  hitSpark(at, shield) {
    this.effect(this.sprite(at, shield ? 0x6fd8ff : 0xffffff, 1, true), 0.14, (e, k) => (e.object.material.opacity = k));
    this.burst(at, shield ? 0x6fd8ff : 0xfff3c4, 4, 0.3);
  }

  damageNumber(at, amount, head, shield) {
    const map = canvasTexture((g, w, h) => {
      g.font = `bold ${head ? 76 : 62}px "Lilita One", "Trebuchet MS", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 10;
      g.strokeStyle = '#0c1433';
      g.strokeText(amount, w / 2, h / 2);
      g.fillStyle = head ? '#ffd23f' : shield ? '#6fd8ff' : '#ffffff';
      g.fillText(amount, w / 2, h / 2);
    }, 192, 96);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, sizeAttenuation: false }));
    s.position.set(at.x + (Math.random() - 0.5) * 0.7, at.y, at.z + (Math.random() - 0.5) * 0.7);
    s.renderOrder = 10;
    s.userData.ownMap = true;
    this.effect(s, 0.8, (e, k, dt) => {
      e.object.position.y += dt * (k > 0.5 ? 1.8 : 0.4);
      const pop = k > 0.85 ? 1 + (k - 0.85) * 3 : 1;
      e.object.scale.set(0.13 * pop, 0.065 * pop, 1);
      e.object.material.opacity = Math.min(1, k * 2.5);
    });
  }

  rocket(id, o, v) {
    const m = new THREE.Mesh(this.rocketGeo ||= merge([part(cyl(0.11, 0.11, 0.5, 8), 0x5a7d3c, [0, 0, 0], [Math.PI / 2, 0, 0]), part(cone(0.13, 0.25, 8), 0xd8483f, [0, 0, -0.36], [-Math.PI / 2, 0, 0]), part(cone(0.16, 0.2, 4), 0xffd23f, [0, 0, 0.28], [-Math.PI / 2, 0, 0])]), this.material);
    m.position.set(...o);
    m.lookAt(o[0] - v[0], o[1] - v[1], o[2] - v[2]);
    this.scene.add(m);
    this.rockets.set(id, { m, v: new THREE.Vector3(...v), life: 5, smoke: 0 });
  }

  boom(id, at) {
    const r = this.rockets.get(id);
    if (r) this.scene.remove(r.m);
    this.rockets.delete(id);
    const p = { x: at[0], y: at[1], z: at[2] };
    this.effect(this.sprite(p, 0xffd27a, 3, true), 0.3, (e, k) => { e.object.scale.setScalar(3 + (1 - k) * 9); e.object.material.opacity = k; });
    this.puff(p, 0x6a6470, 14, 4, 1.1);
    this.puff(p, 0xff8a3d, 9, 3, 0.45);
    this.burst(p, 0xffb13d, 30, 1.5);
    const d = this.camera.position.distanceTo(new THREE.Vector3(...at));
    this.shake = Math.max(this.shake, Math.max(0, 1 - d / 40));
  }

  knockout(at) {
    const p = { x: at[0], y: at[1] + 1, z: at[2] };
    this.burst(p, 0x7ee8ff, 34, 1);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 12, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0x7ee8ff, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    column.position.set(p.x, p.y + 4, p.z);
    this.effect(column, 0.7, (e, k) => { e.object.scale.set(k, 1 + (1 - k), k); e.object.material.opacity = k * 0.7; });
  }

  updateEffects(dt) {
    this.effects = this.effects.filter((e) => {
      e.life -= dt;
      if (e.life > 0) {
        e.update(e, e.life / e.max, dt);
        return true;
      }
      this.scene.remove(e.object);
      const o = e.object;
      if (!o.isSprite && !o.userData.shared) o.geometry.dispose();
      if (o.userData.ownMap) o.material.map.dispose();
      o.material.dispose();
      return false;
    });

    const d = this.debris;
    let moved = false;
    for (let i = 0; i < d.bits.length; i++) {
      const b = d.bits[i];
      if (b.life <= 0) continue;
      moved = true;
      b.life -= dt;
      b.v.y -= 16 * dt;
      b.p.addScaledVector(b.v, dt);
      this.dummy.position.copy(b.p);
      this.dummy.rotation.set(b.life * 9 + i, b.life * 7, i);
      this.dummy.scale.setScalar(Math.max(0, Math.min(1, b.life * 2.5)));
      this.dummy.updateMatrix();
      d.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (moved) d.mesh.instanceMatrix.needsUpdate = true;

    for (const [id, r] of this.rockets) {
      r.m.position.addScaledVector(r.v, dt);
      r.life -= dt;
      if ((r.smoke += dt) > 0.035) {
        r.smoke = 0;
        this.puff(r.m.position, 0xe6e2da, 1, 0.9, 0.6);
      }
      if (r.life <= 0) {
        this.scene.remove(r.m);
        this.rockets.delete(id);
      }
    }
  }

  // Hide small things that are too far away to see, to save draw calls.
  updateLoot(dt) {
    this.cull -= dt;
    const recheck = this.cull <= 0;
    if (recheck) this.cull = 0.3;
    const cam = this.camera.position, t = this.time.value;
    for (const i of this.items.values()) {
      if (recheck) i.g.visible = Math.hypot(i.it.x - cam.x, i.it.z - cam.z) < 90;
      if (i.t < 1) {
        i.t = Math.min(1, i.t + dt * 2.6);
        i.g.position.set(i.from.x + (i.it.x - i.from.x) * i.t, i.from.y + (i.it.y - i.from.y) * i.t + Math.sin(i.t * Math.PI) * 1.8, i.from.z + (i.it.z - i.from.z) * i.t);
      }
      if (!i.g.visible) continue;
      i.mesh.rotation.y = t * 1.4 + i.it.id;
      i.mesh.position.y = 0.65 + Math.sin(t * 2.4 + i.it.id) * 0.1;
    }
    if (recheck) for (const c of this.chests.values()) c.g.visible = c.c.supply || Math.hypot(c.c.x - cam.x, c.c.z - cam.z) < 170;
  }

  // ---------- frame ----------

  render(dt, focus = this.camera.position) {
    this.time.value += dt;
    const t = this.time.value;
    for (const d of this.drops) {
      d.left = Math.max(0, d.left - dt);
      d.g.position.y = d.ground + (90 * d.left) / d.total;
      d.chute.visible = d.left > 0;
    }
    for (const p of this.pads) {
      p.arrow.position.y = 0.9 + ((t * 1.6) % 1) * 0.8;
      p.arrow.material.opacity = 0.75 * (1 - ((t * 1.6) % 1));
    }
    for (const a of this.anim) a(t);
    this.structures.tick(dt);
    this.forest.tick(dt);
    this.updateEffects(dt);
    this.updateLoot(dt);

    this.focus.set(focus.x, focus.y, focus.z);
    this.sky.position.copy(this.camera.position);
    // The shadow box follows the player, snapped to whole texels so edges don't crawl.
    const texel = (this.q.range * 2) / (this.q.shadow || 1024);
    const sx = Math.round(focus.x / texel) * texel, sz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(sx, focus.y, sz);
    this.sun.position.set(sx, focus.y, sz).addScaledVector(SUN, 160);

    const cam = this.camera;
    let jx = 0, jy = 0;
    if (this.shake > 0.01) {
      jx = (Math.random() - 0.5) * this.shake * 0.5;
      jy = (Math.random() - 0.5) * this.shake * 0.5;
      cam.position.x += jx;
      cam.position.y += jy;
      this.shake *= Math.pow(0.02, dt);
    }
    if (this.composer) this.composer.render(dt);
    else this.gl.render(this.scene, cam);
    cam.position.x -= jx;
    cam.position.y -= jy;
    this.watchSpeed(dt);
  }

  // In auto mode, step the quality down if the frame rate stays low.
  watchSpeed(dt) {
    if (!this.auto || document.hidden || this.quality === 'low') return;
    this.frameTime += dt;
    if (++this.frames < 90 && this.frameTime < 4) return;
    const fps = this.frames / this.frameTime;
    this.frames = 0;
    this.frameTime = 0;
    if (this.warm && fps < 36) this.setQuality(this.quality === 'high' ? 'medium' : 'low');
    this.warm = true; // the first window includes loading stutter
  }

  // Free GPU memory between matches; the WebGL context itself is reused.
  dispose() {
    this.disposeComposer();
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) {
        o.material.map?.dispose();
        o.material.dispose();
      }
      if (o.isInstancedMesh) o.dispose();
    });
    this.sun.shadow.map?.dispose();
    this.gl.renderLists.dispose();
    this.gl.clear();
  }
}
