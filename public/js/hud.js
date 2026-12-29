// 2D overlay: bars, hotbar, minimap and messages.
import { WEAPONS, HALF, PLACES, SLOT_MED, SLOT_POT } from '../shared/world.js';

const $ = (s) => document.querySelector(s);
let toastTimer = 0, flashTimer = 0, hitTimer = 0;
let cache = {};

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

export const hud = {
  reset() {
    cache = {};
    $('#feed').replaceChildren();
    $('#toast').textContent = '';
    $('#scope').classList.remove('on');
  },

  update(me, ring, alive, slot, mat, inside) {
    set('#hpBar', 'width', `${me.hp}%`);
    set('#shBar', 'width', `${me.sh}%`);
    set('#hpText', 'text', `${me.hp} health`);
    set('#shText', 'text', `${me.sh} shield`);
    set('#aliveCount', 'text', `${alive} left`);
    set('#killCount', 'text', `${me.kills} KO${me.kills === 1 ? '' : 's'}`);
    const [, , , , , nr, shrinking, left] = ring;
    const text = shrinking ? `Ring closing ${left}s` : nr > 0 || left > 0 ? `Ring moves in ${left}s` : 'Final ring';
    set('#ringText', 'text', inside ? text : 'Get inside the ring!');
    set('#mats', 'html', ['wood', 'stone'].map((m) => `<div class="${m === mat ? 'sel' : ''}">${m} ${me[m]}</div>`).join(''));

    const slots = [...WEAPONS, { name: 'Medkit' }, { name: 'Shield' }].map((w, i) => {
      let count = '', has = i === 0;
      if (i === SLOT_MED) { count = me.med; has = me.med > 0; }
      else if (i === SLOT_POT) { count = me.pot; has = me.pot > 0; }
      else if (me.guns[i]) { count = `${me.guns[i].mag}/${me.guns[i].res}`; has = true; }
      return `<button class="slot${i === slot ? ' sel' : ''}${has ? '' : ' empty'}" data-slot="${i}"><span>${i + 1}</span><span>${w.name}</span><b>${count}</b></button>`;
    }).join('');
    set('#hotbar', 'html', slots);
  },

  progress(label, fraction) {
    $('#progress').classList.toggle('hidden', !label);
    if (!label) return;
    set('#progress span', 'text', label);
    $('#progress i').style.width = `${Math.min(1, Math.max(0, fraction)) * 100}%`;
  },

  toast(text) {
    $('#toast').textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ($('#toast').textContent = ''), 2200);
  },

  feed(text) {
    const li = document.createElement('li');
    li.textContent = text;
    $('#feed').prepend(li);
    while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
    setTimeout(() => li.remove(), 6000);
  },

  flash(fromRing) {
    const f = $('#flash');
    f.classList.toggle('ring', fromRing);
    f.classList.add('on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => f.classList.remove('on'), 90);
  },

  hitMarker() {
    $('#crosshair').classList.add('hit');
    clearTimeout(hitTimer);
    hitTimer = setTimeout(() => $('#crosshair').classList.remove('hit'), 120);
  },

  map(ring, x, z, yaw, chests) {
    const c = $('#map'), g = c.getContext('2d'), s = c.width / (HALF * 2);
    const px = (v) => (v + HALF) * s;
    g.fillStyle = '#4f9a42';
    g.fillRect(0, 0, c.width, c.height);
    g.font = 'bold 9px sans-serif';
    g.textAlign = 'center';
    for (const p of PLACES) {
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.beginPath();
      g.arc(px(p.x), px(p.z), 26 * s, 0, 7);
      g.fill();
      g.fillStyle = '#fff';
      g.fillText(p.name, Math.max(34, Math.min(c.width - 34, px(p.x))), px(p.z) + 3);
    }
    g.fillStyle = '#ffd23f';
    for (const ch of chests) if (!ch.open && Math.hypot(ch.x - x, ch.z - z) < 45) g.fillRect(px(ch.x) - 1.5, px(ch.z) - 1.5, 3, 3);
    const [cx, cz, r, nx, nz, nr] = ring;
    // Shade the area outside the ring.
    g.fillStyle = 'rgba(130,60,220,.5)';
    g.beginPath();
    g.rect(0, 0, c.width, c.height);
    g.arc(px(cx), px(cz), r * s, 0, Math.PI * 2, true);
    g.fill();
    if (nr > 0) {
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(px(nx), px(nz), nr * s, 0, 7);
      g.stroke();
    }
    g.save();
    g.translate(px(x), px(z));
    g.rotate(-yaw);
    g.fillStyle = '#fff';
    g.strokeStyle = '#000';
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(5, 5);
    g.lineTo(-5, 5);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  },
};
