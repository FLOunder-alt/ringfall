// Sky, land, water, plants and landmarks.
import * as THREE from 'three';
import { part, merge, box, rbox, ball, cyl, cone, vertexMaterial, canvasTexture } from './geo.js';
import { HALF, PLACES, HILLS, KEEP, LAKE, groundHeight, biomeAt, rng } from '../../shared/world.js';

export const SUN = new THREE.Vector3(0.48, 0.7, 0.36).normalize();
export const HORIZON = 0xc4e4f4;

// ---------- the painted map (ground texture and minimap) ----------

const BIOMES = { grass: [98, 176, 72], autumn: [186, 160, 66], snow: [226, 236, 246], desert: [227, 190, 118] };

function noise2(seed) {
  const rand = rng(seed), t = new Float32Array(256 * 256);
  for (let i = 0; i < t.length; i++) t[i] = rand();
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const at = (a, b) => t[((b & 255) << 8) | (a & 255)];
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
}

let painted = null;
export function paintMap() {
  if (painted) return painted;
  const S = 2048, B = 512;
  const px = (v) => ((v + HALF) / (HALF * 2)) * S;
  const base = document.createElement('canvas');
  base.width = base.height = B;
  const bg = base.getContext('2d');
  const img = bg.createImageData(B, B);
  const n = noise2(7);
  for (let j = 0; j < B; j++) {
    for (let i = 0; i < B; i++) {
      const x = (i / B) * HALF * 2 - HALF, z = (j / B) * HALF * 2 - HALF;
      // Blend neighbouring biomes so borders are soft.
      let r = 0, g = 0, b = 0;
      for (const [ox, oz] of [[-7, 0], [7, 0], [0, -7], [0, 7]]) {
        const c = BIOMES[biomeAt(x + ox, z + oz)];
        r += c[0] / 4; g += c[1] / 4; b += c[2] / 4;
      }
      let shade = 0.9 + n(x * 0.06, z * 0.06) * 0.14 + n(x * 0.35, z * 0.35) * 0.08;
      const h = groundHeight(x, z);
      const slope = (groundHeight(x - 2, z - 2) - groundHeight(x + 2, z + 2)) / 6;
      shade += Math.max(-0.22, Math.min(0.14, slope * -0.3));
      // Rocky tops on the taller hills.
      const rocky = Math.max(0, Math.min(1, (h - 15) / 7));
      r += (150 - r) * rocky; g += (146 - g) * rocky; b += (150 - b) * rocky;
      const edge = Math.max(Math.abs(x), Math.abs(z)) + n(x * 0.08, z * 0.08) * 10;
      if (edge > HALF - 12) { r = 236; g = 214; b = 150; }
      if (h < -0.15) { r = 190; g = 172; b = 120; }
      const k = (j * B + i) * 4;
      img.data[k] = r * shade;
      img.data[k + 1] = g * shade;
      img.data[k + 2] = b * shade;
      img.data[k + 3] = 255;
    }
  }
  bg.putImageData(img, 0, 0);

  const color = document.createElement('canvas');
  color.width = color.height = S;
  const g = color.getContext('2d');
  g.drawImage(base, 0, 0, S, S);
  const grass = document.createElement('canvas');   // white where tufts may grow
  grass.width = grass.height = S / 4;
  const m = grass.getContext('2d');
  m.fillStyle = '#fff';
  m.fillRect(0, 0, S / 4, S / 4);
  m.fillStyle = m.strokeStyle = '#000';
  m.scale(0.25, 0.25);
  const rand = rng(5);

  // Roads from the square to every place.
  const road = (width, style, ctx) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = px(width - HALF);
    ctx.lineCap = 'round';
    for (const p of PLACES) {
      if (p.x === 0 && p.z === 0) continue;
      ctx.beginPath();
      ctx.moveTo(px(0), px(0));
      ctx.quadraticCurveTo(px(p.x * 0.65), px(p.z * 0.2), px(p.x), px(p.z));
      ctx.stroke();
    }
  };
  road(8, 'rgba(150,120,80,.55)', g);
  road(5.5, '#d8bf8c', g);
  road(7, '#000', m);

  const patch = (x, z, r, style) => {
    const grad = g.createRadialGradient(px(x), px(z), 0, px(x), px(z), px(r - HALF));
    grad.addColorStop(0.55, style);
    grad.addColorStop(1, style.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(px(x), px(z), px(r - HALF), 0, 7);
    g.fill();
  };
  for (const p of PLACES) {
    if (p.kind === 'city') {
      patch(p.x, p.z, p.r, 'rgba(170,166,158,.95)');
      g.strokeStyle = 'rgba(80,76,72,.16)';
      g.lineWidth = 1;
      for (let v = -44; v <= 44; v += 4) {
        g.beginPath(); g.moveTo(px(p.x + v), px(p.z - 44)); g.lineTo(px(p.x + v), px(p.z + 44)); g.stroke();
        g.beginPath(); g.moveTo(px(p.x - 44), px(p.z + v)); g.lineTo(px(p.x + 44), px(p.z + v)); g.stroke();
      }
      m.beginPath(); m.arc(px(p.x), px(p.z), px(46 - HALF), 0, 7); m.fill();
    } else if (p.kind === 'works' || p.kind === 'harbor') patch(p.x, p.z, p.r, 'rgba(140,132,120,.8)');
    else if (p.kind === 'keep') patch(p.x, p.z, 36, 'rgba(176,160,132,.85)');
    else if (p.kind === 'farm') {
      // Ploughed fields with crop rows.
      for (const [fx, fz] of [[-42, 22], [8, 30], [28, -8]]) {
        g.fillStyle = '#9a6b3f';
        g.fillRect(px(p.x + fx), px(p.z + fz), px(24 - HALF), px(20 - HALF));
        g.fillStyle = '#d9b840';
        for (let r = 1; r < 20; r += 2.6) g.fillRect(px(p.x + fx + 1), px(p.z + fz + r), px(22 - HALF), px(1.1 - HALF));
        m.fillRect(px(p.x + fx), px(p.z + fz), px(24 - HALF), px(20 - HALF));
      }
    } else patch(p.x, p.z, p.r * 0.7, 'rgba(188,158,108,.45)');
  }
  // Fine grain.
  for (let i = 0; i < 26000; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(20,50,10,.09)' : 'rgba(255,255,220,.1)';
    g.fillRect(rand() * S, rand() * S, 2 + rand() * 5, 2 + rand() * 5);
  }

  // Height and grass data for the grass shader.
  const I = 384, info = document.createElement('canvas');
  info.width = info.height = I;
  const ig = info.getContext('2d');
  const mask = m.getImageData(0, 0, S / 4, S / 4).data;
  const out = ig.createImageData(I, I);
  for (let j = 0; j < I; j++) {
    for (let i = 0; i < I; i++) {
      const x = ((i + 0.5) / I) * HALF * 2 - HALF, z = ((j + 0.5) / I) * HALF * 2 - HALF;
      const h = groundHeight(x, z), biome = biomeAt(x, z);
      const mi = ((Math.floor((j / I) * (S / 4)) * (S / 4)) + Math.floor((i / I) * (S / 4))) * 4;
      let grow = biome === 'snow' || biome === 'desert' ? 0.14 : 1;
      if (mask[mi] < 128 || h < -0.1 || h > 17 || Math.max(Math.abs(x), Math.abs(z)) > HALF - 18) grow = 0;
      const k = (j * I + i) * 4;
      out.data[k] = Math.round((h + 4) * 6);
      out.data[k + 1] = grow * 255;
      out.data[k + 3] = 255;
    }
  }
  ig.putImageData(out, 0, 0);
  return (painted = { color, info });
}

// ---------- terrain, sky, water ----------

function buildTerrain(scene, colorTex) {
  const size = HALF * 2 + 20, seg = 200;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const out = Math.max(Math.abs(x), Math.abs(z)) - HALF;
    pos.setY(i, out > 0 ? -out * 0.3 : groundHeight(x, z) - 0.02);
    uv.setXY(i, (x + HALF) / (HALF * 2), 1 - (z + HALF) / (HALF * 2));
  }
  geo.computeVertexNormals();
  const detail = canvasTexture((g, s) => {
    const rand = rng(17);
    g.fillStyle = '#d8d8d8';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1500; i++) {
      const v = 165 + rand() * 90;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rand() * s, rand() * s, 2, 2 + rand() * 6);
    }
  }, 256, 256, true);
  detail.colorSpace = THREE.NoColorSpace;
  const material = new THREE.MeshLambertMaterial({ map: colorTex });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = { value: detail };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float fine = texture2D(detailMap, vMapUv * 190.0).r;
        float coarse = texture2D(detailMap, vMapUv * 23.0).r;
        diffuseColor.rgb *= (0.55 + fine * 0.53) * (0.72 + coarse * 0.33);`);
  };
  const ground = new THREE.Mesh(geo, material);
  ground.receiveShadow = true;
  scene.add(ground);
}

const NOISE_GLSL = `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }`;

function buildSky(scene, time) {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { time, sun: { value: SUN }, horizon: { value: new THREE.Color(HORIZON) } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float time; uniform vec3 sun; uniform vec3 horizon; varying vec3 d; ${NOISE_GLSL}
      float fbm(vec2 p){ float v = 0., a = .5; for(int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 11.7; a *= .5; } return v; }
      void main(){
        vec3 n = normalize(d);
        float up = max(n.y, 0.);
        vec3 c = mix(horizon, vec3(.09,.34,.72), pow(up, .55));
        float s = max(dot(n, sun), 0.);
        c += vec3(1., .72, .4) * pow(s, 10.) * .22 + vec3(1., .93, .75) * (smoothstep(.9993, .9997, s) * 2.2 + pow(s, 250.) * .6);
        if (n.y > 0.01) {
          vec2 p = n.xz / (n.y + .16) * 1.7 + vec2(time * .006, time * .002);
          float f = fbm(p);
          float cover = smoothstep(.49, .72, f) * smoothstep(.01, .16, n.y);
          float lit = smoothstep(.5, .9, fbm(p + sun.xz * .14));
          vec3 cloud = mix(vec3(1.02, .99, .96), vec3(.62, .71, .86), lit);
          c = mix(c, cloud, cover * .95);
        }
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  return sky;
}

function buildWater(scene, time) {
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: `#include <fog_pars_vertex>
      varying vec3 w; void main(){ vec4 wp = modelMatrix * vec4(position, 1.); w = wp.xyz;
        vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float time; uniform vec3 sun; uniform float edge; varying vec3 w; ${NOISE_GLSL}
      #include <fog_pars_fragment>
      float wave(vec2 p){ return noise(p * .13 + vec2(time * .35, time * .2)) * .6 + noise(p * .37 - vec2(time * .25, -time * .4)) * .3 + noise(p * 1.1 + time * .5) * .1; }
      void main(){
        vec2 p = w.xz;
        float h = wave(p);
        vec3 n = normalize(vec3((h - wave(p + vec2(.6, 0.))) * 1.7, 1., (h - wave(p + vec2(0., .6))) * 1.7));
        vec3 v = normalize(cameraPosition - w);
        float fresnel = pow(1. - max(dot(v, n), 0.), 3.);
        float out_ = max(abs(p.x), abs(p.y)) - edge;
        vec3 deep = vec3(.015, .16, .34), shallow = vec3(.04, .5, .55);
        vec3 c = mix(shallow, deep, smoothstep(0., 55., out_));
        c = mix(c, vec3(.45, .68, .86), fresnel * .85);
        vec3 r = reflect(-sun, n);
        c += vec3(1., .9, .65) * pow(max(dot(r, v), 0.), 90.) * 1.4;
        // Surf rolling in along the beach.
        float surf = smoothstep(.55, .9, noise(p * .5 + time * .4) + .35 * sin(out_ * 1.3 - time * 2.));
        c = mix(c, vec3(.92, .97, 1.), surf * (1. - smoothstep(1.5, 7., out_)) * step(0., out_));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  material.uniforms.time = time;
  material.uniforms.sun = { value: SUN };
  material.uniforms.edge = { value: HALF + 1.2 };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), material);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.45;
  scene.add(water);
}

// ---------- grass that follows the camera ----------

function buildGrass(scene, colorTex, time, focus) {
  const blade = [], rand = rng(31);
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI, ox = (rand() - 0.5) * 0.5, oz = (rand() - 0.5) * 0.5;
    const w = 0.045, h = 0.28 + rand() * 0.3, lean = (rand() - 0.5) * 0.25;
    const l = [ox - Math.cos(a) * w, 0, oz - Math.sin(a) * w], r = [ox + Math.cos(a) * w, 0, oz + Math.sin(a) * w], tip = [ox + lean, h, oz + lean * 0.5];
    blade.push(...l, ...r, ...tip, ...r, ...l, ...tip);  // both sides
  }
  const COUNT = 16000, PATCH = 76;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(blade, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(blade.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const offsets = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) offsets.set([rand() * PATCH, rand() * PATCH, rand()], i * 3);
  geo.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 3));
  geo.instanceCount = COUNT;

  const info = new THREE.CanvasTexture(paintMap().info);
  info.flipY = false;
  info.generateMipmaps = false;
  info.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { time, focus: { value: focus }, infoMap: { value: info }, colorMap: { value: colorTex } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 offset; uniform float time; uniform vec3 focus; uniform sampler2D infoMap; uniform sampler2D colorMap; varying vec3 vTuft;`)
      .replace('#include <begin_vertex>', `
        vec2 base = mod(offset.xy - focus.xz + ${(PATCH / 2).toFixed(1)}, ${PATCH.toFixed(1)}) - ${(PATCH / 2).toFixed(1)} + focus.xz;
        vec2 uvw = (base + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)};
        vec4 data = texture2D(infoMap, uvw);
        float ground = data.r * 255.0 / 6.0 - 4.0;
        float fade = 1.0 - smoothstep(${(PATCH * 0.32).toFixed(1)}, ${(PATCH * 0.49).toFixed(1)}, distance(base, focus.xz));
        float size = fade * step(offset.z, data.g) * (0.55 + fract(offset.z * 7.31) * 0.75);
        vec3 transformed = position * size;
        float sway = sin(time * 1.9 + base.x * 0.33 + base.y * 0.21) * 0.11 + sin(time * 3.7 + base.x) * 0.03;
        transformed.x += sway * position.y * 2.0 * size;
        transformed.xz += base;
        transformed.y += ground - 0.04;
        vec3 soil = texture2D(colorMap, vec2(uvw.x, 1.0 - uvw.y)).rgb;
        vTuft = soil * mix(0.8, 1.45, clamp(position.y * 2.2, 0.0, 1.0));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTuft;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTuft;');
  };
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, count: COUNT };
}

// ---------- trees and rocks ----------

function blob(r, x, y, z, color, squash = 0.82) {
  return part(new THREE.IcosahedronGeometry(r, 1), color, [x, y, z], [x, y * 2, z], [1, squash, 1]);
}

const TREES = {
  pine: () => [part(cyl(0.26, 0.44, 3, 7), 0x7a4e2e, [0, 1.5, 0]), ...[[2.3, 3, 3.2, 0x2f7f48], [1.85, 2.7, 4.5, 0x379150], [1.4, 2.4, 5.7, 0x43a45a], [0.9, 1.9, 6.8, 0x55b866]].map(([r, h, y, c], i) => part(cone(r, h, 9), c, [0, y, 0], [0, i * 0.7, 0]))],
  snowpine: () => [part(cyl(0.26, 0.44, 3, 7), 0x6a4630, [0, 1.5, 0]), ...[[2.2, 2.9, 3.2], [1.75, 2.6, 4.5], [1.3, 2.3, 5.7], [0.85, 1.8, 6.8]].flatMap(([r, h, y], i) => [part(cone(r, h, 9), 0x2d6650, [0, y, 0], [0, i * 0.7, 0]), part(cone(r * 0.72, h * 0.55, 9), 0xeef5fc, [0, y + h * 0.27, 0], [0, i * 0.7 + 0.2, 0])])],
  oak: () => [part(cyl(0.28, 0.5, 3.6, 8), 0x85562f, [0, 1.8, 0]), part(cyl(0.12, 0.2, 1.6, 6), 0x85562f, [0.6, 3.4, 0], [0, 0, -0.8]), part(cyl(0.12, 0.2, 1.5, 6), 0x85562f, [-0.55, 3.2, 0.2], [0.2, 0, 0.8]), blob(1.9, 0, 4.9, 0, 0x4ea646), blob(1.35, 1.45, 4.3, 0.4, 0x5fb84c), blob(1.3, -1.35, 4.5, -0.3, 0x439640), blob(1.2, 0.2, 6.2, -0.4, 0x72c957), blob(1.1, -0.3, 4.2, 1.3, 0x58ae47)],
  autumn: () => [part(cyl(0.28, 0.5, 3.6, 8), 0x6e4128, [0, 1.8, 0]), part(cyl(0.12, 0.2, 1.6, 6), 0x6e4128, [0.6, 3.4, 0], [0, 0, -0.8]), blob(1.85, 0, 4.9, 0, 0xe88a2a), blob(1.35, 1.4, 4.4, 0.3, 0xd95f2b), blob(1.3, -1.3, 4.5, -0.3, 0xf2b032), blob(1.15, 0.2, 6.2, -0.3, 0xf7c544), blob(1.05, -0.3, 4.1, 1.3, 0xc94b32)],
  palm: () => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push(part(cyl(0.22, 0.3, 1.05, 8), i % 2 ? 0xa9784a : 0x976a40, [i * i * 0.028, 0.5 + i * 0.95, 0], [0, 0, -i * 0.055]));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      out.push(part(cone(0.55, 2.4, 4), i % 2 ? 0x3fa052 : 0x55bb5c, [1 + Math.cos(a) * 1.1, 5.85, Math.sin(a) * 1.1], [0, -a, -1.82], [0.22, 1, 1]));
      out.push(part(cone(0.3, 1.2, 4), 0x6fce66, [1 + Math.cos(a) * 2.5, 5.3, Math.sin(a) * 2.5], [0, -a, -2.3], [0.2, 1, 1]));
    }
    for (const [x, z] of [[0.82, 0.24], [1.2, -0.2], [1.1, 0.3]]) out.push(part(ball(0.2, 8, 6), 0x6b4a2a, [x, 5.5, z]));
    return out;
  },
  cactus: () => {
    const c = 0x4c9a55, arm = (x, y, side) => [part(cyl(0.2, 0.2, 0.7, 9), c, [x, y, 0], [0, 0, Math.PI / 2]), part(cyl(0.2, 0.22, 1.4, 9), c, [x + side * 0.35, y + 0.65, 0]), part(ball(0.2, 9, 6), c, [x + side * 0.35, y + 1.35, 0])];
    return [part(cyl(0.36, 0.42, 4.2, 10), c, [0, 2.1, 0]), part(ball(0.36, 10, 8), c, [0, 4.2, 0]), ...arm(0.6, 2, 1), ...arm(-0.6, 2.7, -1), part(ball(0.13, 8, 6), 0xff7aa8, [0, 4.58, 0])];
  },
};

function rockGeometry(biome) {
  const g = new THREE.IcosahedronGeometry(1.3, 2);
  const p = g.attributes.position, rand = rng(3), moved = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    if (!moved.has(key)) moved.set(key, 0.76 + rand() * 0.42);
    const k = moved.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.82, p.getZ(i) * k);
  }
  const flat = g.index ? g.toNonIndexed() : g;
  flat.computeVertexNormals();
  const top = { grass: 0x76a84e, autumn: 0xc08a40, snow: 0xf2f7fd, desert: 0xd9a86a }[biome];
  const stone = { grass: 0x8f97a8, autumn: 0x97908a, snow: 0x8793ab, desert: 0xbd8d68 }[biome];
  const c = new THREE.Color(), colors = new Float32Array(flat.attributes.position.count * 3);
  for (let i = 0; i < flat.attributes.position.count; i += 3) {
    const y = (flat.attributes.position.getY(i) + flat.attributes.position.getY(i + 1) + flat.attributes.position.getY(i + 2)) / 3;
    c.set(y > 0.62 ? top : stone).multiplyScalar(0.86 + rand() * 0.24);
    for (let j = 0; j < 3; j++) c.toArray(colors, (i + j) * 3);
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

class Forest {
  constructor(scene, world, time) {
    this.parts = new Map();   // node id -> {mesh, index, node}
    this.shaking = new Map();
    this.dummy = new THREE.Object3D();
    const leaves = vertexMaterial({ flatShading: true });
    leaves.onBeforeCompile = (shader) => {
      shader.uniforms.time = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float time;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float bend = max(position.y - 2.4, 0.0) * 0.014;
            transformed.x += sin(time * 1.4 + instanceMatrix[3].x * 0.4 + instanceMatrix[3].z * 0.3) * bend;
            transformed.z += cos(time * 1.1 + instanceMatrix[3].z * 0.5) * bend * 0.6;
          #endif`);
    };
    const rocks = vertexMaterial({ flatShading: true });
    const groups = new Map();
    for (const n of world.nodes.values()) {
      const key = `${n.kind}:${n.v}:${Math.floor(n.x / 170)},${Math.floor(n.z / 170)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    }
    const geos = new Map();
    const color = new THREE.Color();
    for (const [key, list] of groups) {
      const [kind, v] = key.split(':');
      const id = `${kind}:${v}`;
      if (!geos.has(id)) geos.set(id, kind === 'tree' ? merge(TREES[v]()) : rockGeometry(v));
      const mesh = new THREE.InstancedMesh(geos.get(id), kind === 'tree' ? leaves : rocks, list.length);
      list.forEach((n, i) => {
        mesh.setMatrixAt(i, this.matrix(n));
        mesh.setColorAt(i, color.setScalar(0.84 + ((n.id * 37) % 33) / 100));
        this.parts.set(n.id, { mesh, index: i, node: n });
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      scene.add(mesh);
    }
  }

  matrix(n, tilt = 0) {
    const d = this.dummy;
    d.position.set(n.x, n.y + (n.kind === 'rock' ? 0.55 * n.s : -0.1), n.z);
    d.rotation.set(tilt, n.id * 2.4, tilt * 0.6);
    d.scale.setScalar(n.s);
    d.updateMatrix();
    return d.matrix;
  }

  set(id, matrix) {
    const p = this.parts.get(id);
    if (!p) return;
    p.mesh.setMatrixAt(p.index, matrix);
    p.mesh.instanceMatrix.needsUpdate = true;
  }

  shake(id) {
    if (this.parts.has(id)) this.shaking.set(id, 0.25);
  }

  remove(id) {
    const p = this.parts.get(id);
    if (!p) return null;
    this.set(id, new THREE.Matrix4().makeScale(0, 0, 0));
    this.parts.delete(id);
    this.shaking.delete(id);
    return p.node;
  }

  tick(dt) {
    for (const [id, t] of this.shaking) {
      const left = t - dt, n = this.parts.get(id).node;
      this.set(id, this.matrix(n, left > 0 ? Math.sin(left * 55) * left * 0.22 : 0));
      if (left > 0) this.shaking.set(id, left);
      else this.shaking.delete(id);
    }
  }
}

// ---------- decoration (nothing here blocks movement) ----------

function scatterDetails(scene, world) {
  const rand = rng(21), dummy = new THREE.Object3D(), color = new THREE.Color();
  const meshes = [];
  const scatter = (geo, count, pick, scale = 1) => {
    const mesh = new THREE.InstancedMesh(geo, vertexMaterial({ flatShading: true }), count);
    let n = 0;
    for (let tries = 0; n < count && tries < count * 4; tries++) {
      const x = rand() * (HALF * 2 - 24) - HALF + 12, z = rand() * (HALF * 2 - 24) - HALF + 12;
      const tint = pick(biomeAt(x, z));
      const y = groundHeight(x, z);
      if (tint === null || y < -0.1 || y > 18 || world.grid.has(`${Math.floor(x / 4)},${Math.floor(z / 4)}`)) continue;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(scale * (0.6 + rand() * 0.8));
      dummy.rotation.y = rand() * 6;
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      mesh.setColorAt(n, color.set(tint));
      n++;
    }
    mesh.count = n;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes.push(mesh);
  };
  const choose = (list) => list[Math.floor(rand() * list.length)];
  const flower = merge([part(cyl(0.015, 0.015, 0.3, 4), 0x3f7f35, [0, 0.15, 0]), part(new THREE.OctahedronGeometry(0.11), 0xffffff, [0, 0.34, 0], [0, 0, 0], [1, 0.6, 1])]);
  scatter(flower, 2600, (b) => (b === 'grass' ? choose([0xffffff, 0xffd43b, 0xf783ac, 0xb197fc, 0xff8787]) : null));
  const bush = merge([blob(0.6, 0, 0.3, 0, 0xffffff, 0.75), blob(0.42, 0.45, 0.22, 0.2, 0xdddddd), blob(0.4, -0.42, 0.2, -0.15, 0xeeeeee)]);
  scatter(bush, 900, (b) => ({ grass: choose([0x4f9c42, 0x62b04a]), autumn: choose([0xc9702c, 0xb0892f]), snow: 0xd5e6ee, desert: choose([0x8f9a52, 0xa9955a]) })[b], 0.85);
  scatter(merge([part(new THREE.DodecahedronGeometry(0.22), 0xffffff, [0, 0.07, 0], [0.4, 0, 0.3], [1, 0.65, 1])]), 1800, (b) => (b === 'snow' ? 0xc9d6ea : b === 'desert' ? 0xc9996c : 0x9aa0ad));
  return meshes;
}

function landmarks(scene) {
  const anim = [];
  const material = vertexMaterial({ flatShading: true });
  const add = (parts, x = 0, y = 0, z = 0, shadow = true) => {
    const m = new THREE.Mesh(merge(parts), material);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    scene.add(m);
    return m;
  };
  // Jetties and boats at Driftwood Pier.
  const pier = PLACES.find((p) => p.kind === 'harbor');
  for (const [dz, len] of [[-30, 52], [8, 40]]) {
    const planks = [];
    for (let i = 0; i < len; i += 2) planks.push(part(box(1.7, 0.18, 5), i % 4 ? 0xa9784a : 0x97693f, [HALF - 14 + i, 0.02, pier.z + dz]));
    for (let i = 4; i < len; i += 8) for (const s of [-2.6, 2.6]) planks.push(part(cyl(0.28, 0.28, 3, 8), 0x5e4330, [HALF - 14 + i, -0.7, pier.z + dz + s]));
    add(planks);
  }
  const boat = (x, z, hull, turn) => {
    const m = add([part(rbox(7, 1.3, 2.8, 0.6), hull, [0, 0.3, 0]), part(cone(1.4, 2.6, 4), hull, [4.5, 0.3, 0], [0, 0, -Math.PI / 2], [0.55, 1, 1]), part(box(6.6, 0.2, 2.5), 0xb98a58, [0, 1, 0]), part(cyl(0.12, 0.14, 7, 6), 0x6b4a30, [0.3, 4.4, 0]), part(cone(2.4, 5.4, 3), 0xfdf6e6, [1.35, 4.6, 0], [0, 0, 0], [1, 1, 0.08]), part(box(2.2, 1.3, 1.9), 0xf4f0e4, [-2, 1.7, 0])], x, -0.45, z);
    m.rotation.y = turn;
    anim.push((t) => { m.position.y = -0.45 + Math.sin(t * 1.3 + x) * 0.18; m.rotation.z = Math.sin(t * 0.9 + z) * 0.03; });
  };
  boat(HALF + 26, pier.z - 8, 0xd6553f, 0.4);
  boat(HALF + 45, pier.z + 45, 0x3f7fb5, -1.2);
  boat(-HALF - 40, 80, 0x4f9a6a, 1.9);
  boat(60, HALF + 55, 0xd6a33f, 0.2);

  // Hot air balloons drifting overhead.
  for (const [x, y, z, a, b] of [[-90, 92, 40, 0xf25f5c, 0xfff1d6], [140, 108, -40, 0x3b9df2, 0xffd23f], [30, 124, 190, 0xb565e0, 0x7ee0c0]]) {
    const parts = [part(box(2.2, 1.5, 2.2), 0x8a5a31, [0, -10.5, 0])];
    for (let i = 0; i < 10; i++) parts.push(part(new THREE.SphereGeometry(6, 4, 14, (i / 10) * Math.PI * 2, Math.PI / 5), i % 2 ? a : b, [0, 0, 0], [0, 0, 0], [1, 1.18, 1]));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.push(part(box(0.08, 4.4, 0.08), 0x5a4030, [sx * 1.3, -7.8, sz * 1.3]));
    const m = add(parts, x, y, z, false);
    anim.push((t) => { m.position.set(x + Math.sin(t * 0.05 + y) * 14, y + Math.sin(t * 0.4 + x) * 1.4, z + Math.cos(t * 0.04 + y) * 14); m.rotation.y = t * 0.04; });
  }

  // Wind turbines standing in the sea.
  for (const [x, z] of [[-HALF - 90, -150], [-HALF - 130, -40], [-HALF - 80, 190]]) {
    add([part(cyl(0.9, 1.9, 40, 10), 0xeef2fa, [0, 19, 0]), part(rbox(2.4, 2.2, 3.4), 0xdfe6f2, [0, 39.5, 0.4])], x, 0, z, false);
    const rotor = add([0, 1, 2].map((i) => part(box(1.1, 15, 0.25), 0xffffff, [Math.sin(i * 2.094) * -7.5, Math.cos(i * 2.094) * 7.5, 0], [0, 0, i * 2.094])), x, 39.5, z - 1.6, false);
    anim.push((t) => (rotor.rotation.z = t * 0.9 + x));
  }

  // Distant islands and a ring of mountains.
  const rand = rng(77);
  const far = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  const haze = new THREE.Color(HORIZON), c = new THREE.Color();
  const ranges = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + rand() * 0.1;
    const d = 760 + rand() * 260, h = 60 + rand() * 150, r = 70 + rand() * 90;
    const g = new THREE.ConeGeometry(r, h, 7, 4).toNonIndexed();
    const p = g.attributes.position, colors = new Float32Array(p.count * 3);
    const mix = 0.42 + (d - 760) / 700;
    for (let v = 0; v < p.count; v += 3) {
      const y = (p.getY(v) + p.getY(v + 1) + p.getY(v + 2)) / 3 / h + 0.5;
      const lit = 0.82 + (((v / 3) * 7919) % 10) * 0.036;
      c.set(y > 0.64 && h > 110 ? 0xf2f7ff : y > 0.25 ? 0x6d7fa6 : 0x4d8a68).multiplyScalar(lit).lerp(haze, mix);
      for (let k = 0; k < 3; k++) c.toArray(colors, (v + k) * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.translate(Math.cos(a) * d, h / 2 - 4, Math.sin(a) * d);
    g.deleteAttribute('uv');
    ranges.push(g);
  }
  scene.add(new THREE.Mesh(merge(ranges), far));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35, d = HALF + 120 + rand() * 110, s = 14 + rand() * 20;
    const parts = [part(cone(s * 1.4, 7, 9), 0xe6d091, [0, 1, 0]), part(ball(s * 0.8, 10, 6), 0x5fae4c, [0, 1, 0], [0, 0, 0], [1, 0.34, 1])];
    for (let t = 0; t < 6; t++) {
      const x = (rand() - 0.5) * s, z = (rand() - 0.5) * s;
      parts.push(part(cyl(0.5, 0.7, 5, 5), 0x7a4e2e, [x, s * 0.2 + 2, z]), part(cone(3.4, 9, 7), 0x3d9150, [x, s * 0.2 + 8, z]));
    }
    add(parts, Math.cos(a) * d, -1.5, Math.sin(a) * d, false);
  }
  return anim;
}

export function buildScenery(scene, world, time, focus) {
  const maps = paintMap();
  const colorTex = new THREE.CanvasTexture(maps.color);
  colorTex.colorSpace = THREE.SRGBColorSpace;
  colorTex.anisotropy = 8;
  buildTerrain(scene, colorTex);
  const sky = buildSky(scene, time);
  buildWater(scene, time);
  const grass = buildGrass(scene, colorTex, time, focus);
  const forest = new Forest(scene, world, time);
  const details = scatterDetails(scene, world);
  const anim = landmarks(scene);
  return { sky, grass, forest, details, anim };
}
