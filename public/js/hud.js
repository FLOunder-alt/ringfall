// Everything drawn over the game: bars, hotbar, compass, maps, inventory and messages.
import { HALF, PLACES, HOUSE_COLORS, pieceBox } from '../shared/world.js';
import { WEAPONS, CONSUMABLES, AMMO, RARITY, isGun, damageOf, reloadOf, itemName } from '../shared/items.js';
import { paintMap } from './gfx/scenery.js';

const $ = (s) => document.querySelector(s);
let cache = {};
let icons = {};
const timers = {};

// Only touch the DOM when something changed.
function set(sel, prop, value) {
  const key = sel + prop;
  if (cache[key] === value) return;
  cache[key] = value;
  const el = $(sel);
  if (prop === 'text') el.textContent = value;
  else if (prop === 'html') el.innerHTML = value;
  else el.style[prop] = value;
}

function briefly(name, el, cls, ms) {
  el.classList.add(cls);
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => el.classList.remove(cls), ms);
}

const iconKey = (it) => (it.k === 'ammo' ? `ammo:${it.type}` : it.k);
const img = (key) => (icons[key] ? `<img src="${icons[key]}" alt="" draggable="false">` : '');
const rarityOf = (it) => (it && isGun(it.k) ? RARITY[it.r].color : it ? '#e8eefc' : 'transparent');

function slotCount(it, me) {
  if (!it) return '';
  if (!isGun(it.k)) return `×${it.n}`;
  return `${it.mag}<small>/${me.ammo[WEAPONS[it.k].ammo]}</small>`;
}

function hotbar(me, slot) {
  let html = '';
  for (let i = 0; i < 6; i++) {
    const it = i ? me.inv[i - 1] : { k: 'hatchet' };
    const label = it ? (it.k === 'hatchet' ? 'Hatchet' : itemName(it)) : 'Empty';
    html += `<button class="slot${i === slot ? ' sel' : ''}${it ? '' : ' empty'}" data-slot="${i}" style="--rarity:${it && it.k !== 'hatchet' ? rarityOf(it) : '#8393b8'}" aria-label="${label}">
      <span class="key">${i + 1}</span>${it ? img(it.k) : ''}<b>${it && it.k !== 'hatchet' ? slotCount(it, me) : ''}</b></button>`;
  }
  return html;
}

function card(it, i, me, picked) {
  if (!it) return `<div class="card empty${picked ? ' picked' : ''}" data-card="${i}"><span class="key">${i + 1}</span><p>Empty</p></div>`;
  let stats, tag;
  if (isGun(it.k)) {
    const w = WEAPONS[it.k];
    const each = damageOf(it.k, it.r);
    const rate = ((w.burst ? w.pellets : 1) / w.rate).toFixed(1);
    tag = RARITY[it.r].name;
    stats = `<dt>Damage</dt><dd>${w.pellets > 1 && !w.burst ? `${each} × ${w.pellets}` : each}</dd><dt>Shots/s</dt><dd>${rate}</dd><dt>Reload</dt><dd>${reloadOf(it.k, it.r)}s</dd><dt>Ammo</dt><dd>${it.mag} + ${me.ammo[w.ammo]} ${AMMO[w.ammo].name.toLowerCase()}</dd>`;
  } else {
    const c = CONSUMABLES[it.k];
    tag = 'Healing';
    stats = `<dt>${c.hp ? 'Health' : 'Shield'}</dt><dd>+${c.hp || c.sh}, up to ${c.cap}</dd><dt>Takes</dt><dd>${c.time}s</dd><dt>Carried</dt><dd>${it.n} of ${c.stack}</dd>`;
  }
  return `<div class="card${picked ? ' picked' : ''}" data-card="${i}" draggable="true" style="--rarity:${rarityOf(it)}">
    <span class="key">${i + 1}</span>${img(it.k)}<h3>${itemName(it)}</h3><em>${tag}</em><dl>${stats}</dl><button data-drop="${i}">Drop</button></div>`;
}

// ---------- maps ----------

let island = null;        // the painted ground plus this match's houses, trees and rocks

function drawIsland(world) {
  const base = paintMap().color;
  const canvas = Object.assign(document.createElement('canvas'), { width: base.width, height: base.height });
  const g = canvas.getContext('2d'), m = base.width / (HALF * 2);
  g.drawImage(base, 0, 0);
  for (const n of world.nodes.values()) {
    g.fillStyle = n.kind === 'tree' ? 'rgba(28,82,42,.8)' : 'rgba(95,100,115,.85)';
    g.beginPath();
    g.arc((n.x + HALF) * m, (n.z + HALF) * m, (n.kind === 'tree' ? 1.7 : 1.2) * n.s * m, 0, 7);
    g.fill();
  }
  const houses = [...world.pieces.values()].filter((p) => p.house !== undefined).sort((a, b) => a.l - b.l);
  for (const p of houses) {
    if (p.type === 'wall' ? p.l > 0 && !p.roof : !p.roof) continue;
    const b = pieceBox(p);
    const x = (b.x0 + HALF) * m, z = (b.z0 + HALF) * m, w = (b.x1 - b.x0) * m, d = (b.z1 - b.z0) * m;
    g.fillStyle = p.type === 'wall' ? '#2a2f45' : `#${HOUSE_COLORS[p.house].toString(16).padStart(6, '0')}`;
    g.fillRect(x, z, Math.max(w, 3), Math.max(d, 3));
  }
  return canvas;
}

function drawMap(canvas, view, state) {
  const { ring, x, z, yaw, chests } = state;
  const g = canvas.getContext('2d'), size = canvas.width, map = island || paintMap().color;
  const full = !view.span;
  const span = view.span || HALF * 2;
  const x0 = full ? -HALF : x - span / 2, z0 = full ? -HALF : z - span / 2;
  const scale = size / span;
  const px = (v) => (v - x0) * scale, pz = (v) => (v - z0) * scale;
  g.fillStyle = '#2a7fb5';
  g.fillRect(0, 0, size, size);
  const m = map.width / (HALF * 2);
  g.drawImage(map, 0, 0, map.width, map.height, px(-HALF), pz(-HALF), map.width / m * scale, map.height / m * scale);

  const [cx, cz, r, nx, nz, nr] = ring;
  g.save();
  g.fillStyle = 'rgba(125,50,215,.48)';
  g.beginPath();
  g.rect(0, 0, size, size);
  g.arc(px(cx), pz(cz), r * scale, 0, Math.PI * 2, true);
  g.fill();
  g.restore();
  if (nr > 0) {
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(px(nx), pz(nz), nr * scale, 0, 7);
    g.stroke();
  }
  for (const c of chests) {
    if (c.open) continue;
    if (!c.supply && (full || Math.hypot(c.x - x, c.z - z) > 60)) continue;
    g.fillStyle = c.supply ? '#ff5340' : '#ffd23f';
    const s = c.supply ? 9 : 5;
    g.fillRect(px(c.x) - s / 2, pz(c.z) - s / 2, s, s);
  }
  g.font = `${full ? 17 : 13}px "Lilita One", sans-serif`;
  g.textAlign = 'center';
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(12,20,50,.85)';
  g.fillStyle = '#fff';
  for (const p of PLACES) {
    g.strokeText(p.name, px(p.x), pz(p.z));
    g.fillText(p.name, px(p.x), pz(p.z));
  }
  g.save();
  g.translate(px(x), pz(z));
  g.rotate(-yaw);
  g.fillStyle = '#ffd23f';
  g.strokeStyle = '#10182f';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, -11);
  g.lineTo(8, 8);
  g.lineTo(0, 4);
  g.lineTo(-8, 8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

function drawCompass({ ring, x, z, yaw }) {
  const c = $('#compass'), g = c.getContext('2d'), w = c.width, h = c.height;
  const heading = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
  const at = (deg) => w / 2 + ((((deg - heading) % 360) + 540) % 360 - 180) * (w / 140);
  g.clearRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = 0; d < 360; d += 15) {
    const px = at(d);
    if (px < -20 || px > w + 20) continue;
    g.fillStyle = names[d] ? '#fff' : 'rgba(255,255,255,.6)';
    g.font = `${names[d]?.length === 1 ? 24 : 17}px "Lilita One", sans-serif`;
    if (names[d]) g.fillText(names[d], px, h / 2);
    else g.fillRect(px - 1, h / 2 - 7, 2, 14);
  }
  // A marker pointing at the next safe circle.
  const [, , , nx, nz, nr] = ring;
  if (Math.hypot(x - nx, z - nz) > nr) {
    const bearing = (Math.atan2(nx - x, -(nz - z)) * 180) / Math.PI;
    const px = Math.max(8, Math.min(w - 8, at(bearing)));
    g.fillStyle = '#d9a0ff';
    g.beginPath();
    g.moveTo(px - 8, 0);
    g.lineTo(px + 8, 0);
    g.lineTo(px, 11);
    g.fill();
  }
}

// ---------- public ----------

export const hud = {
  init(itemIcons) {
    icons = itemIcons;
  },

  reset(world) {
    cache = {};
    island = world ? drawIsland(world) : null;
    $('#feed').replaceChildren();
    $('#toast').textContent = '';
    $('#banner').classList.remove('on');
    $('#scope').classList.remove('on');
    $('#prompt').classList.add('hidden');
    $('#bag').classList.add('hidden');
    $('#bigmap').classList.add('hidden');
  },

  update(state) {
    const { me, ring, alive, slot, mat, inside } = state;
    set('#hpBar', 'width', `${me.hp}%`);
    set('#shBar', 'width', `${me.sh}%`);
    set('#hpText', 'text', `${me.hp}`);
    set('#shText', 'text', `${me.sh}`);
    set('#aliveCount', 'text', `${alive} alive`);
    set('#killCount', 'text', `${me.kills} KO${me.kills === 1 ? '' : 's'}`);
    const [, , , , , nr, shrinking, left] = ring;
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const text = shrinking ? `Ring closing ${clock}` : nr > 0 || left > 0 ? `Ring moves in ${clock}` : 'Final ring';
    set('#ringText', 'text', inside ? text : 'Get inside the ring!');
    $('#ringText').classList.toggle('danger', !inside);
    $('#lowHealth').classList.toggle('on', me.alive && me.hp <= 35);
    set('#mats', 'html', ['wood', 'stone'].map((m) => `<div class="mat ${m}${m === mat ? ' sel' : ''}"><i></i>${me[m]}<small>${m}</small></div>`).join(''));
    set('#hotbar', 'html', hotbar(me, slot));

    const it = slot ? me.inv[slot - 1] : null;
    set('#weapon', 'html', !it ? (slot === 0 ? '<span>Hatchet</span>' : '')
      : `<span style="color:${rarityOf(it)}">${isGun(it.k) ? `${RARITY[it.r].name} ` : ''}${itemName(it)}</span><b>${slotCount(it, me)}</b>`);
    drawCompass(state);
    drawMap($('#map'), { span: 230 }, state);
    if (!$('#bigmap').classList.contains('hidden')) drawMap($('#bigcanvas'), {}, state);
  },

  bag(me, picked) {
    const ammo = Object.entries(AMMO).map(([k, a]) => `<li style="--c:${a.color}">${img(`ammo:${k}`)}<b>${me.ammo[k]}</b><span>${a.name}</span></li>`).join('');
    set('#bagCards', 'html', me.inv.map((it, i) => card(it, i + 1, me, picked === i + 1)).join(''));
    set('#bagAmmo', 'html', ammo);
  },

  progress(label, fraction) {
    $('#progress').classList.toggle('hidden', !label);
    if (!label) return;
    set('#progress span', 'text', label);
    $('#progress i').style.width = `${Math.min(1, Math.max(0, fraction)) * 100}%`;
  },

  prompt(item, full) {
    const el = $('#prompt');
    el.classList.toggle('hidden', !item);
    if (!item) return;
    el.style.setProperty('--rarity', rarityOf(item));
    set('#prompt', 'html', `${img(iconKey(item))}<span><b>${itemName(item)}</b><small>${isGun(item.k) ? RARITY[item.r].name : `×${item.n}`}</small></span><kbd>X</kbd><em>${full ? 'Swap' : 'Take'}</em>`);
  },

  toast(text) {
    $('#toast').textContent = text;
    clearTimeout(timers.toast);
    timers.toast = setTimeout(() => ($('#toast').textContent = ''), 2200);
  },

  banner(title, sub) {
    $('#banner b').textContent = title;
    $('#banner span').textContent = sub;
    briefly('banner', $('#banner'), 'on', 2400);
  },

  feed(text, mine) {
    const li = document.createElement('li');
    li.textContent = text;
    if (mine) li.className = 'mine';
    $('#feed').prepend(li);
    while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
    setTimeout(() => li.remove(), 6000);
  },

  flash(fromRing) {
    $('#flash').classList.toggle('ring', fromRing);
    briefly('flash', $('#flash'), 'on', 90);
  },

  hurtFrom(angle) {
    $('#direction').style.transform = `rotate(${angle}rad)`;
    briefly('direction', $('#direction'), 'on', 700);
  },

  hitMarker(head) {
    $('#hitmark').classList.toggle('head', head);
    briefly('hit', $('#hitmark'), 'on', 130);
  },
};
