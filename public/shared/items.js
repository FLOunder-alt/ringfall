// Weapons, ammo, healing items and loot tables. Shared by the browser and the Worker.

export const RARITY = [
  { name: 'Common', color: '#aab6c8' },
  { name: 'Uncommon', color: '#5fd35a' },
  { name: 'Rare', color: '#3ea6ff' },
  { name: 'Epic', color: '#bd6bff' },
  { name: 'Legendary', color: '#ffb02e' },
];

export const AMMO = {
  light: { name: 'Light', max: 300, pack: 36, color: '#ffd23f' },
  medium: { name: 'Medium', max: 240, pack: 30, color: '#ff8a3d' },
  shells: { name: 'Shells', max: 60, pack: 10, color: '#ff4f6d' },
  heavy: { name: 'Heavy', max: 30, pack: 6, color: '#7ee0ff' },
  rockets: { name: 'Rockets', max: 12, pack: 3, color: '#9dff6b' },
};

// rate = seconds between shots, spread in radians, min/max = rarity range.
export const WEAPONS = {
  hatchet: { name: 'Hatchet', dmg: 20, rate: 0.45, range: 3.4, auto: true },
  pistol: { name: 'Sidekick', ammo: 'light', dmg: 24, rate: 0.26, mag: 14, reload: 1.3, spread: 0.012, pellets: 1, range: 120, auto: false, min: 0, max: 3, weight: 14 },
  revolver: { name: 'Hand Cannon', ammo: 'medium', dmg: 52, rate: 0.7, mag: 6, reload: 2.1, spread: 0.01, pellets: 1, range: 150, auto: false, min: 1, max: 4, weight: 7 },
  smg: { name: 'Buzzer', ammo: 'light', dmg: 14, rate: 0.085, mag: 34, reload: 1.8, spread: 0.033, pellets: 1, range: 85, auto: true, min: 0, max: 4, weight: 14 },
  rifle: { name: 'Ranger Rifle', ammo: 'medium', dmg: 22, rate: 0.17, mag: 30, reload: 2.0, spread: 0.014, pellets: 1, range: 220, auto: true, min: 0, max: 4, weight: 17 },
  burst: { name: 'Triple Tap', ammo: 'medium', dmg: 21, rate: 0.48, mag: 24, reload: 2.0, spread: 0.016, pellets: 3, burst: true, range: 200, auto: true, min: 0, max: 4, weight: 9 },
  marksman: { name: 'Hawkeye', ammo: 'medium', dmg: 44, rate: 0.45, mag: 10, reload: 2.3, spread: 0.006, pellets: 1, range: 320, auto: false, min: 1, max: 4, weight: 8, zoom: 34 },
  scatter: { name: 'Pump Scatter', ammo: 'shells', dmg: 11, rate: 0.9, mag: 5, reload: 2.4, spread: 0.062, pellets: 9, range: 36, auto: false, min: 0, max: 4, weight: 14 },
  drum: { name: 'Drum Scatter', ammo: 'shells', dmg: 7, rate: 0.32, mag: 9, reload: 2.8, spread: 0.08, pellets: 8, range: 28, auto: true, min: 1, max: 4, weight: 7 },
  chaingun: { name: 'Rattler', ammo: 'medium', dmg: 17, rate: 0.1, mag: 80, reload: 4.2, spread: 0.03, pellets: 1, range: 180, auto: true, min: 2, max: 4, weight: 5 },
  longshot: { name: 'Longshot', ammo: 'heavy', dmg: 95, rate: 1.4, mag: 3, reload: 2.6, spread: 0.02, pellets: 1, range: 420, auto: false, min: 2, max: 4, weight: 6, zoom: 20 },
  boomtube: { name: 'Boomtube', ammo: 'rockets', dmg: 85, rate: 1.1, mag: 1, reload: 2.7, spread: 0.004, pellets: 1, range: 250, auto: false, min: 3, max: 4, weight: 2, rocket: 48 },
};

export const CONSUMABLES = {
  bandage: { name: 'Bandage', stack: 10, give: 4, time: 1.6, hp: 15, cap: 75 },
  medkit: { name: 'Medkit', stack: 3, give: 1, time: 3.6, hp: 100, cap: 100 },
  mini: { name: 'Shield Sip', stack: 6, give: 2, time: 1.4, sh: 25, cap: 50 },
  jug: { name: 'Shield Jug', stack: 3, give: 1, time: 3, sh: 50, cap: 100 },
};

export const SLOTS = 6;   // slot 0 is the hatchet, 1-5 hold items
export const HELD = ['hatchet', ...Object.keys(WEAPONS).slice(1), ...Object.keys(CONSUMABLES), 'none'];

export const isGun = (k) => k !== 'hatchet' && !!WEAPONS[k];
export const itemName = (it) => (it.k === 'ammo' ? `${AMMO[it.type].name} ammo` : (WEAPONS[it.k] || CONSUMABLES[it.k]).name);
export const damageOf = (k, r) => Math.round(WEAPONS[k].dmg * (1 + 0.08 * r) * 10) / 10;
export const reloadOf = (k, r) => Math.round(WEAPONS[k].reload * (1 - 0.05 * r) * 100) / 100;

export function makeGun(k, r) {
  const w = WEAPONS[k];
  return { k, r: Math.max(w.min, Math.min(w.max, r)), mag: w.mag };
}

function pick(rand, entries) {
  let total = 0;
  for (const [, w] of entries) total += w;
  let roll = rand() * total;
  for (const [v, w] of entries) if ((roll -= w) <= 0) return v;
  return entries[0][0];
}

export function randomGun(rand, bonus = 0) {
  const k = pick(rand, Object.entries(WEAPONS).filter(([, w]) => w.weight).map(([id, w]) => [id, w.weight]));
  const r = pick(rand, [[0, 36], [1, 30], [2, 20], [3, 10], [4, 4]]);
  return makeGun(k, r + bonus);
}

export function randomConsumable(rand) {
  const k = pick(rand, [['bandage', 35], ['mini', 30], ['jug', 20], ['medkit', 15]]);
  return { k, n: CONSUMABLES[k].give };
}

export const ammoPack = (type, mult = 1) => ({ k: 'ammo', type, n: AMMO[type].pack * mult });

// What bursts out of a chest or supply crate.
export function chestLoot(rand, supply) {
  if (supply) {
    const k = ['boomtube', 'longshot', 'chaingun', 'marksman'][Math.floor(rand() * 4)];
    const gun = makeGun(k, rand() < 0.5 ? 3 : 4);
    return [gun, ammoPack(WEAPONS[k].ammo, 3), { k: 'jug', n: 2 }, { k: 'medkit', n: 1 }];
  }
  const gun = randomGun(rand, rand() < 0.3 ? 1 : 0);
  const out = [gun, ammoPack(WEAPONS[gun.k].ammo, 2)];
  if (rand() < 0.65) out.push(randomConsumable(rand));
  return out;
}
