// Everything drawn in 3D. All shapes and textures are made in code.
import * as THREE from 'three';
import { CELL, LEVEL, HALF, HOUSE_COLORS, PLACES, rng } from '../shared/world.js';

const BODY_COLORS = [0xff6b6b, 0x4dabf7, 0xffd43b, 0x69db7c, 0xda77f2, 0xff922b, 0x3bc9db, 0xf783ac];

function canvasTexture(draw, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const woodTexture = () => canvasTexture((g, s) => {
  g.fillStyle = '#b9824c';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#6d4523';
  g.lineWidth = 4;
  for (let y = 0; y <= s; y += s / 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
  g.lineWidth = 9;
  g.strokeRect(0, 0, s, s);
});

const stoneTexture = () => canvasTexture((g, s) => {
  g.fillStyle = '#a9adb8';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#6b707d';
  g.lineWidth = 4;
  for (let row = 0; row < 4; row++) {
    const y = (row * s) / 4;
    g.strokeRect(-2, y, s + 4, s / 4);
    for (let x = row % 2 ? s / 4 : 0; x <= s; x += s / 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + s / 4); g.stroke(); }
  }
});

const sidingTexture = () => canvasTexture((g, s) => {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#d5d5d5';
  for (let y = 0; y < s; y += 16) g.fillRect(0, y, s, 3);
  g.strokeStyle = '#ffffff';
  g.lineWidth = 14;
  g.strokeRect(0, 0, s, s);
});

const groundTexture = () => canvasTexture((g, s) => {
  const rand = rng(5);
  const px = (v) => ((v + HALF) / (HALF * 2)) * s;
  g.fillStyle = '#68b84d';
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = ['#5fad46', '#73c456', '#62b34a', '#7ccb5c'][i % 4];
    g.beginPath();
    g.arc(rand() * s, rand() * s, 3 + rand() * 9, 0, 7);
    g.fill();
  }
  g.strokeStyle = '#d9c28a';
  g.lineWidth = 11;
  g.lineCap = 'round';
  const hub = PLACES.find((p) => p.x === 0 && p.z === 0);
  for (const p of PLACES) {
    if (p === hub) continue;
    g.beginPath();
    g.moveTo(px(hub.x), px(hub.z));
    g.quadraticCurveTo(px(p.x * 0.7), px(p.z * 0.2), px(p.x), px(p.z));
    g.stroke();
  }
  g.strokeStyle = '#ecd9a0';
  g.lineWidth = 30;
  g.strokeRect(10, 10, s - 20, s - 20);
}, 1024);

export class Renderer {
  constructor(canvas, world) {
    this.world = world;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.scene = new THREE.Scene();
    this.gl.shadowMap.enabled = !matchMedia('(pointer: coarse)').matches; // phones skip shadows
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    this.time = 0;
    this.drops = [];
    this.scene.fog = new THREE.Fog(0xcfe6f2, 110, 340);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.1, 700);
    this.scene.add(new THREE.HemisphereLight(0xdff2ff, 0x56774a, 1.5));
    const sun = (this.sun = new THREE.DirectionalLight(0xffe2ae, 2.3));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 300 });
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);

    this.characters = new Map();
    this.pieceMeshes = new Map();
    this.chestMeshes = new Map();
    this.effects = [];
    this.materials = new Map();
    this.textures = { wood: woodTexture(), stone: stoneTexture(), house: sidingTexture() };
    const slope = Math.atan(LEVEL / CELL);
    this.geo = {
      wall: new THREE.BoxGeometry(CELL, LEVEL, 0.3),
      floor: new THREE.BoxGeometry(CELL, 0.24, CELL),
      ramp: new THREE.BoxGeometry(CELL, 0.24, Math.hypot(CELL, LEVEL)),
      slope,
    };

    this.buildScenery();
    for (const p of world.pieces.values()) this.addPiece(p);
    this.buildNodes();
    this.buildDetails();
    for (const c of world.chests) this.addChest(c);
    this.ghost = new THREE.Mesh(this.geo.wall, new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ghost.visible = false;
    this.scene.add(this.ghost);
    this.ring = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 130, 96, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x9b4dff, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false, fog: false }),
    );
    this.ring.position.y = 60;
    this.scene.add(this.ring);
    this.resize();
  }

  resize() {
    this.gl.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  buildScenery() {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 8, HALF * 2 + 8), new THREE.MeshLambertMaterial({ map: groundTexture() }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshPhongMaterial({ color: 0x2f9ed1, shininess: 90, specular: 0x99ccdd, map: (this.ripples = canvasTexture((g, s) => {
      const r = rng(3);
      g.fillStyle = '#dde8ee';
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 40; i++) g.fillRect(r() * s, r() * s, 8 + r() * 20, 2);
    })) }));
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.4;
    this.scene.add(water);
    this.ripples.wrapS = this.ripples.wrapT = THREE.RepeatWrapping;
    this.ripples.repeat.set(60, 60);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec3 d; void main(){
        vec3 c = mix(vec3(.62,.79,.89), vec3(.12,.38,.78), pow(max(d.y, 0.), .6));
        float s = max(dot(normalize(d), normalize(vec3(50., 90., 30.))), 0.);
        c += vec3(1.,.85,.55) * (pow(s, 600.) + pow(s, 12.) * .25);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`,
    }));
    this.scene.add(this.sky);
    const rand = rng(9);
    const puff = new THREE.SphereGeometry(1, 8, 6);
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(puff, white);
      m.scale.set(8 + rand() * 14, 3 + rand() * 3, 6 + rand() * 9);
      m.position.set(rand() * 500 - 250, 105 + rand() * 30, rand() * 500 - 250);
      this.scene.add(m);
    }
  }

  // Grass tufts, flowers and jump pads.
  buildDetails() {
    const rand = rng(21), dummy = new THREE.Object3D(), color = new THREE.Color();
    const scatter = (geo, count, colors, y) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), count);
      for (let i = 0; i < count; i++) {
        const x = rand() * 392 - 196, z = rand() * 392 - 196;
        const busy = this.world.grid.has(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
        dummy.position.set(x, y, z);
        dummy.scale.setScalar(busy ? 0 : 0.7 + rand() * 0.7);
        dummy.rotation.y = rand() * 6;
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, color.set(colors[i % colors.length]));
      }
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    scatter(new THREE.ConeGeometry(0.16, 0.45, 4), 9000, [0x5ea843, 0x79c255, 0x4f9a3c], 0.2);
    scatter(new THREE.OctahedronGeometry(0.11), 900, [0xffffff, 0xffd43b, 0xf783ac, 0xb197fc], 0.22);
    for (const p of this.world.pads) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 0.24, 24), new THREE.MeshLambertMaterial({ color: 0x2d3a5c }));
      const glow = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.13, 8, 32), new THREE.MeshBasicMaterial({ color: 0x3df5d0 }));
      base.position.set(p.x, 0.12, p.z);
      glow.position.set(p.x, 0.27, p.z);
      glow.rotation.x = Math.PI / 2;
      base.receiveShadow = true;
      this.scene.add(base, glow);
    }
  }

  material(p, stage) {
    const key = p.house !== undefined ? `h${p.house}:${p.mat}:${stage}` : `${p.mat}:${stage}`;
    let m = this.materials.get(key);
    if (!m) {
      // Floors and roofs of houses keep their wood or stone look.
      const painted = p.house !== undefined && p.type === 'wall';
      const color = new THREE.Color(painted ? HOUSE_COLORS[p.house] : 0xffffff).multiplyScalar([1, 0.72, 0.48][stage]);
      m = new THREE.MeshLambertMaterial({ map: this.textures[painted ? 'house' : p.mat], color });
      this.materials.set(painted ? key : `${p.mat}:${stage}`, m);
    }
    return m;
  }

  pieceMaterial(p) {
    const stage = p.hp > p.max * 0.66 ? 0 : p.hp > p.max * 0.33 ? 1 : 2;
    if (p.house !== undefined && p.type === 'wall') return this.material(p, stage);
    return this.material({ mat: p.mat, type: p.type }, stage);
  }

  placeMesh(mesh, p) {
    const x = p.ix * CELL, z = p.iz * CELL, y = p.l * LEVEL;
    mesh.geometry = this.geo[p.type];
    mesh.rotation.set(0, 0, 0, 'YXZ');
    if (p.type === 'wall') {
      mesh.position.set(p.r === 0 ? x + CELL / 2 : x, y + LEVEL / 2, p.r === 0 ? z : z + CELL / 2);
      mesh.rotation.y = p.r === 0 ? 0 : Math.PI / 2;
    } else if (p.type === 'floor') {
      mesh.position.set(x + CELL / 2, y - 0.07, z + CELL / 2);
    } else {
      mesh.position.set(x + CELL / 2, y + LEVEL / 2 - 0.1, z + CELL / 2);
      mesh.rotation.set(this.geo.slope, (p.r * Math.PI) / 2, 0, 'YXZ');
    }
  }

  addPiece(p) {
    const mesh = new THREE.Mesh(this.geo[p.type], this.pieceMaterial(p));
    this.placeMesh(mesh, p);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.pieceMeshes.set(p.id, mesh);
  }

  updatePiece(p) {
    const m = this.pieceMeshes.get(p.id);
    if (m) m.material = this.pieceMaterial(p);
  }

  removePiece(id) {
    const m = this.pieceMeshes.get(id);
    if (!m) return;
    this.burst(m.position, 0xc99a63);
    this.scene.remove(m);
    this.pieceMeshes.delete(id);
  }

  showGhost(p, ok) {
    this.ghost.visible = !!p;
    if (!p) return;
    this.placeMesh(this.ghost, p);
    this.ghost.material.color.set(ok ? 0x4da3ff : 0xff4d4d);
  }

  buildNodes() {
    const trees = [...this.world.nodes.values()].filter((n) => n.kind === 'tree');
    const rocks = [...this.world.nodes.values()].filter((n) => n.kind === 'rock');
    const make = (geo, color, list, y, sy = 1) => {
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), list.length);
      const dummy = new THREE.Object3D();
      list.forEach((n, i) => {
        dummy.position.set(n.x, y * n.s, n.z);
        dummy.scale.set(n.s, n.s * sy, n.s);
        dummy.rotation.y = n.id;
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        // Vary the shade so forests don't look stamped out.
        mesh.setColorAt(i, new THREE.Color().setScalar(0.78 + ((n.id * 37) % 45) / 100));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.scene.add(mesh);
      return mesh;
    };
    this.nodeParts = new Map();
    const treeMeshes = [
      make(new THREE.CylinderGeometry(0.3, 0.45, 3, 7), 0x8a5a35, trees, 1.5),
      make(new THREE.ConeGeometry(2.1, 3.2, 8), 0x2f8f4e, trees, 3.9),
      make(new THREE.ConeGeometry(1.5, 2.6, 8), 0x3aa85c, trees, 5.6),
      make(new THREE.ConeGeometry(0.9, 1.9, 8), 0x55c06a, trees, 6.9),
    ];
    const rockMeshes = [make(new THREE.DodecahedronGeometry(1.35, 0), 0x8d95a5, rocks, 0.7, 0.8)];
    trees.forEach((n, i) => this.nodeParts.set(n.id, { meshes: treeMeshes, i }));
    rocks.forEach((n, i) => this.nodeParts.set(n.id, { meshes: rockMeshes, i }));
  }

  removeNode(id) {
    const part = this.nodeParts.get(id);
    if (!part) return;
    const gone = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const m of part.meshes) {
      m.setMatrixAt(part.i, gone);
      m.instanceMatrix.needsUpdate = true;
    }
  }

  addChest(c, fall = 0) {
    const g = new THREE.Group();
    const gold = new THREE.MeshLambertMaterial({ color: 0xffc933, emissive: 0x664400 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.7), new THREE.MeshLambertMaterial({ color: c.supply ? 0xd6453d : 0x7a4a9e }));
    base.position.y = 0.3;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.22, 0.75), gold);
    lid.position.y = 0.68;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.5, 2.2, 8, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffe680, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 1.7;
    g.add(base, lid, beam);
    g.position.set(c.x, c.y, c.z);
    g.traverse((o) => (o.castShadow = o !== beam));
    if (c.supply) {
      beam.scale.set(2, 9, 2);
      beam.position.y = 10;
    }
    if (fall) {
      const chute = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xfff1d6, side: THREE.DoubleSide }));
      chute.position.y = 2.4;
      g.add(chute);
      g.position.y = 70;
      this.drops.push({ g, chute, left: fall, total: fall });
    }
    this.scene.add(g);
    this.chestMeshes.set(c.id, { lid, beam });
  }

  openChest(id) {
    const c = this.chestMeshes.get(id);
    if (!c) return;
    c.beam.visible = false;
    c.lid.rotation.x = -1.2;
    c.lid.position.set(0, 0.8, -0.35);
  }

  createCharacter(id, name) {
    const color = BODY_COLORS[id % BODY_COLORS.length];
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    const box = (w, h, d, c, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
      m.position.set(x, y, z);
      return m;
    };
    const g = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.45, 4, 10), mat(color));
    torso.position.y = 1.05;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.33, 16, 12), mat(0xffd9b3));
    head.position.y = 1.7;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.1), mat(color));
    cap.position.y = 1.75;
    const visor = box(0.42, 0.12, 0.1, 0x22304f, 0, 1.72, -0.3);
    const pack = box(0.42, 0.5, 0.22, 0x44506b, 0, 1.15, 0.38);
    const leg = (x) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.72, 0);
      pivot.add(box(0.24, 0.72, 0.28, 0x2d3a5c, 0, -0.36, 0));
      return pivot;
    };
    const legs = [leg(-0.17), leg(0.17)];
    const arms = new THREE.Group();
    arms.position.y = 1.3;
    arms.add(box(0.16, 0.16, 0.55, color, -0.4, 0, -0.2), box(0.16, 0.16, 0.55, color, 0.4, 0, -0.2));
    const items = [
      new THREE.Group().add(box(0.08, 0.08, 0.75, 0x8a5a35, 0, 0, -0.15), box(0.08, 0.36, 0.18, 0xcfd6e6, 0, 0.08, -0.5)),
      box(0.12, 0.18, 0.85, 0x3b4256, 0, 0, -0.1),
      box(0.2, 0.2, 0.62, 0x8b3f34, 0, 0, 0),
      new THREE.Group().add(box(0.1, 0.14, 1.25, 0x2f5d50, 0, 0, -0.3), box(0.1, 0.12, 0.3, 0x111111, 0, 0.15, -0.1)),
      box(0.34, 0.26, 0.3, 0xffffff, 0, 0, 0),
      box(0.22, 0.34, 0.22, 0x3bb8ff, 0, 0, 0),
    ];
    for (const item of items) {
      item.position.set(0.3, -0.02, -0.5);
      item.visible = false;
      arms.add(item);
    }
    const glider = new THREE.Group();
    const sail = new THREE.Mesh(new THREE.ConeGeometry(1.9, 0.7, 4), mat(color));
    sail.position.y = 3.1;
    sail.scale.z = 0.55;
    glider.add(sail, box(0.05, 1.3, 0.05, 0x222222, -0.5, 2.2, 0), box(0.05, 1.3, 0.05, 0x222222, 0.5, 2.2, 0));

    g.add(torso, head, cap, visor, pack, ...legs, arms, glider);
    g.traverse((o) => (o.castShadow = true));
    const label = new THREE.Sprite(new THREE.SpriteMaterial({
      map: canvasTexture((ctx, s) => {
        ctx.font = 'bold 34px Trebuchet MS, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#0c1533';
        ctx.strokeText(name, s / 2, s / 2);
        ctx.fillStyle = '#fff';
        ctx.fillText(name, s / 2, s / 2);
      }, 256),
      transparent: true,
    }));
    label.scale.set(3, 3, 1);
    label.position.y = 2.35;
    g.add(label);
    this.scene.add(g);
    const c = { g, legs, arms, items, glider, label, phase: 0, swing: 0 };
    this.characters.set(id, c);
    return c;
  }

  poseCharacter(id, name, s, dt, isMe) {
    const c = this.characters.get(id) || this.createCharacter(id, name);
    c.g.visible = true;
    c.g.position.set(s.x, s.y, s.z);
    c.g.rotation.y = s.yaw;
    c.glider.visible = s.gliding;
    c.phase = s.moving && !s.gliding ? c.phase + dt * 11 : 0;
    const swing = Math.sin(c.phase) * 0.7;
    c.legs[0].rotation.x = swing;
    c.legs[1].rotation.x = -swing;
    c.swing = Math.max(0, c.swing - dt * 3.5);
    c.arms.rotation.x = s.gliding ? 1.9 : s.pitch - Math.sin(c.swing * Math.PI) * 1.3;
    c.items.forEach((item, i) => (item.visible = i === s.slot && !s.gliding));
    c.label.visible = !isMe && this.camera.position.distanceTo(c.g.position) < 38;
  }

  removeCharacter(id) {
    const c = this.characters.get(id);
    if (!c) return;
    this.burst(c.g.position, 0x8fe3ff);
    this.scene.remove(c.g);
    this.characters.delete(id);
  }

  swing(id) {
    const c = this.characters.get(id);
    if (c) c.swing = 1;
  }

  addEffect(object, life) {
    this.scene.add(object);
    this.effects.push({ object, life, max: life });
  }

  tracer(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a), new THREE.Vector3(...b)]);
    this.addEffect(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfff2a8, transparent: true })), 0.12);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffb13d, transparent: true }));
    spark.position.set(...b);
    this.addEffect(spark, 0.18);
  }

  burst(at, color) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), new THREE.MeshBasicMaterial({ color, transparent: true }));
      m.position.set(at.x + Math.random() - 0.5, at.y + 0.5 + Math.random(), at.z + Math.random() - 0.5);
      m.userData.v = new THREE.Vector3(Math.random() * 6 - 3, Math.random() * 5, Math.random() * 6 - 3);
      this.addEffect(m, 0.5);
    }
  }

  setRing(x, z, r) {
    this.ring.position.x = x;
    this.ring.position.z = z;
    this.ring.scale.set(Math.max(r, 0.1), 1, Math.max(r, 0.1));
  }

  render(dt) {
    this.effects = this.effects.filter((e) => {
      e.life -= dt;
      if (e.object.userData.v) {
        e.object.userData.v.y -= 14 * dt;
        e.object.position.addScaledVector(e.object.userData.v, dt);
      }
      e.object.material.opacity = Math.max(0, e.life / e.max);
      if (e.life > 0) return true;
      this.scene.remove(e.object);
      e.object.geometry.dispose();
      e.object.material.dispose();
      return false;
    });
    this.time += dt;
    this.ripples.offset.set(this.time * 0.012, this.time * 0.007);
    for (const d of this.drops) {
      d.left = Math.max(0, d.left - dt);
      d.g.position.y = (70 * d.left) / d.total;
      d.chute.visible = d.left > 0;
    }
    const cam = this.camera.position, x = Math.round(cam.x), z = Math.round(cam.z);
    this.sky.position.copy(cam);
    this.sun.position.set(x + 50, 90, z + 30);
    this.sun.target.position.set(x, 0, z);
    this.gl.render(this.scene, this.camera);
  }

  // Free GPU memory between matches; the WebGL context itself is reused.
  dispose() {
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      if (o.material) {
        o.material.map?.dispose();
        o.material.dispose();
      }
    });
    Object.values(this.textures).forEach((t) => t.dispose());
    this.gl.renderLists.dispose();
    this.gl.clear();
  }
}
