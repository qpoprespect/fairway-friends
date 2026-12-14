// The Pro Shop: money earned after every round, things to spend it on, and what they do.
// Money and items live in the player's profile (localStorage, like XP). Equipped gear is copied into
// profile.cosmetics.gear so friends' games see it too (e.g. a Monster Cart can't be tipped by anyone).
import { saveProfile, weightAdjust } from './cosmetics.js';

export const START_MONEY = 100;

// cat: 'beer' | 'zyn' | 'recovery' | 'cart' | 'party'
// kind: 'equip' (buy once, then pick one per category) | 'consumable' (buy packs, used up in-game) | 'tool' (buy once, always yours)
export const SHOP_ITEMS = [
  // ---- beer: which beer your beer button shotguns
  { id: 'beer-basic', cat: 'beer', kind: 'equip', name: 'Bogey Light', icon: '🍺', price: 0, desc: 'The house beer. Does the job.' },
  { id: 'beer-ultra', cat: 'beer', kind: 'equip', name: 'Ultra Light', icon: '🥛', price: 600, desc: 'Half as drowsy per beer — sway less, still counts for Beer Mulligans.' },
  { id: 'beer-ipa', cat: 'beer', kind: 'equip', name: 'Hazy IPA', icon: '🍻', price: 1100, desc: 'Liquid Courage kicks in twice as fast: max bonus distance after fewer beers.' },
  { id: 'beer-champ', cat: 'beer', kind: 'equip', name: 'Champagne', icon: '🍾', price: 2400, desc: 'Classy. Never makes you puke, and the cart girl gives you 15 instead of 10.' },
  // ---- recovery: press P during a round
  { id: 'pedialyte', cat: 'recovery', kind: 'consumable', qty: 3, name: 'Pedialyte (3)', icon: '🧃', price: 450, desc: 'Press P mid-round: cures a hangover instantly. Does nothing if you\'re not hungover (it won\'t sober you up).' },
  // ---- shots: press L during a round
  { id: 'fireball', cat: 'shots', kind: 'consumable', qty: 3, name: 'Fireball Shots (3)', icon: '🔥', price: 700, desc: 'Press L mid-round: one shot counts as 10 beers. Instant Liquid Courage and Mulligan progress, and instant regret.' },
  // ---- lifesaver: used up automatically
  { id: 'angel', cat: 'life', kind: 'consumable', qty: 1, name: 'Guardian Angel', icon: '😇', price: 1200, desc: 'If the blackout coin lands on the skull, your angel flips it: you black out hungover instead of dying. Works once, then buy another.' },
  // ---- trip: press M during a round
  { id: 'shroom', cat: 'trip', kind: 'consumable', qty: 3, name: 'Magic Mushrooms (3)', icon: '🍄', price: 900, desc: 'Press M mid-round: trip for the rest of the hole. +15% distance and steadier hands, but your screen goes purple and you start seeing things.' },
  // ---- zyns: press Z during a round to pop one
  { id: 'zyn', cat: 'zyn', kind: 'consumable', qty: 5, name: 'Pillow Pouches Wintergreen (5)', icon: '🟢', price: 300, desc: 'Press Z mid-round: steady hands — drunk sway halved for the rest of the hole.' },
  { id: 'zyn-max', cat: 'zyn', kind: 'consumable', qty: 5, name: 'Pillow Pouches Cool Mint 15mg (5)', icon: '🧊', price: 750, desc: 'Press Z mid-round: dead calm — no drunk sway at all for the rest of the hole.' },
  // ---- carts: your golf cart
  { id: 'cart-basic', cat: 'cart', kind: 'equip', name: 'Club Cart', icon: '🛺', price: 0, desc: 'Standard issue.' },
  { id: 'cart-turbo', cat: 'cart', kind: 'equip', name: 'Turbo Cart', icon: '🏎️', price: 1500, desc: '+40% top speed and quicker off the line.' },
  // ---- party gear: buy once, use with its key
  { id: 'bong', cat: 'party', kind: 'tool', name: 'Beer Bong', icon: '🎺', price: 1650, desc: 'Press H mid-round: chug 4 beers in one go (uses 4 from your cooler). Up to 5 times per hole, and it hits you harder than drinking them one by one.' },
  { id: 'cart-monster', cat: 'cart', kind: 'equip', name: 'Monster Cart', icon: '🛻', price: 3400, desc: '+20% speed, nobody can tip you over, and you tip others at lower speed.' },
];
export const DEFAULT_GEAR = { beer: 'beer-basic', cart: 'cart-basic' };
export const itemById = (id) => SHOP_ITEMS.find((i) => i.id === id) || null;

/** Fill in shop fields on an older profile. Call once after loadProfile(). */
export function ensureShop(p) {
  if (typeof p.money !== 'number' || !isFinite(p.money)) p.money = START_MONEY;
  p.owned = Array.isArray(p.owned) ? p.owned : [];
  for (const id of ['beer-basic', 'cart-basic']) if (!p.owned.includes(id)) p.owned.push(id);
  p.inv = { zyn: 0, 'zyn-max': 0, ...(p.inv || {}) };
  p.cosmetics.gear = { ...DEFAULT_GEAR, ...(p.cosmetics.gear || {}) };
  for (const cat of ['beer', 'cart']) if (!p.owned.includes(p.cosmetics.gear[cat])) p.cosmetics.gear[cat] = DEFAULT_GEAR[cat];
  return p;
}

export const owns = (p, id) => p.owned.includes(id);
export const equipped = (p, cat) => p.cosmetics.gear?.[cat] || DEFAULT_GEAR[cat];
export const count = (p, id) => p.inv?.[id] || 0;

/** Buy an item. Returns { ok, msg }. Saves the profile. */
export function buy(p, id) {
  const it = itemById(id);
  if (!it) return { ok: false, msg: 'Unknown item' };
  if ((it.kind === 'equip' || it.kind === 'tool') && owns(p, id)) return { ok: false, msg: 'You already own that' };
  if (p.money < it.price) return { ok: false, msg: `Need $${it.price - p.money} more` };
  p.money -= it.price;
  if (it.kind === 'equip') { p.owned.push(id); p.cosmetics.gear[it.cat] = id; }
  else if (it.kind === 'tool') p.owned.push(id);
  else p.inv[id] = count(p, id) + (it.qty || 1);
  saveProfile(p);
  if (it.kind === 'tool') return { ok: true, msg: `${it.name} is yours! Press H mid-round` };
  return { ok: true, msg: it.kind === 'equip' ? `${it.name} equipped!` : `+${it.qty || 1} ${it.name.replace(/\s*\(\d+\)$/, '')}` };
}

/** Equip an owned beer or cart. Returns true if it changed. Saves the profile. */
export function equip(p, id) {
  const it = itemById(id);
  if (!it || it.kind !== 'equip' || !owns(p, id)) return false;
  p.cosmetics.gear[it.cat] = id;
  saveProfile(p);
  return true;
}

/** Use one consumable (e.g. a zyn). Returns true if you had one. Saves the profile. */
export function consume(p, id) {
  if (count(p, id) <= 0) return false;
  p.inv[id]--;
  saveProfile(p);
  return true;
}

/** Add (or with a negative n, take) money. Never goes below 0. Saves the profile. */
export function addMoney(p, n) {
  if (!isFinite(n)) return p.money; // never let a bad number wipe out someone's savings
  p.money = Math.max(0, Math.round((isFinite(p.money) ? p.money : 0) + n));
  saveProfile(p);
  return p.money;
}

/** Money for finishing a round / race. Returns { money, lines:[[label, $]] } and adds it to the profile. */
export function awardMoney(p, { rank, playerCount, beers = 0, mode, crashed = false, died = false }) {
  // no finish, no cash: blacking out in golf or wrecking / getting busted in the drive pays nothing
  if (died || (mode === 'race' && crashed)) return { money: 0, lines: [[mode === 'race' ? "Didn't make it home — no cash" : 'Blacked out — no cash', 0]] };
  const lines = [];
  const add = (l, v) => { if (v > 0) lines.push([l, v]); };
  add(mode === 'race' ? 'Made the drive' : 'Round played', mode === 'race' ? 40 : 75);
  if (playerCount > 1 && rank) add(rank === 1 ? '1st place' : rank === 2 ? '2nd place' : rank === 3 ? '3rd place' : 'Showed up', Math.max(10, (playerCount - rank + 1) * 30));
  else if (rank === 1) add('Finished', 25);
  add(`Beers slammed (${beers})`, Math.min(20, beers) * 5);
  let money = lines.reduce((s, [, v]) => s + v, 0);
  const [wline, wmoney] = weightAdjust(p.cosmetics, money);
  if (wline) { lines.push(wline); money = wmoney; }
  addMoney(p, money);
  return { money, lines };
}

// ---- what gear does in-game (read by beer.js / roam.js / game.js). `gear` = someone's cosmetics.gear
export const gearOf = (cosmetics) => ({ ...DEFAULT_GEAR, ...(cosmetics?.gear || {}) });
export const beerFx = (gear) => ({
  drowsy: gear.beer === 'beer-ultra' ? 0.5 : 1, // drunkenness per beer
  courage: gear.beer === 'beer-ipa' ? 2 : 1, // how fast Liquid Courage builds
  noPuke: gear.beer === 'beer-champ',
  restock: gear.beer === 'beer-champ' ? 15 : 10,
});
export const cartFx = (gear) => ({
  speed: gear.cart === 'cart-turbo' ? 1.4 : gear.cart === 'cart-monster' ? 1.2 : 1,
  accel: gear.cart === 'cart-turbo' ? 1.5 : 1,
  untippable: gear.cart === 'cart-monster',
  tipAt: gear.cart === 'cart-monster' ? 3.5 : 6, // speed needed to tip someone
});
