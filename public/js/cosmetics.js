// Cosmetic catalogue, player profile persistence and XP / level progression.

export const CATALOG = {
  character: [
    { id: 'ace', name: 'Ace', unlock: 1, desc: 'Classic golfer' },
    { id: 'bree', name: 'Bree', unlock: 1, desc: 'Sun-kissed pro' },
    { id: 'cole', name: 'Cole', unlock: 1, desc: 'Smooth swinger' },
    { id: 'maya', name: 'Maya', unlock: 2, desc: 'Fearless off the tee' },
    { id: 'kenji', name: 'Kenji', unlock: 4, desc: 'Surgical with irons' },
    { id: 'rosa', name: 'Rosa', unlock: 6, desc: 'Silky short game' },
    { id: 'gus', name: 'Gus', unlock: 9, desc: 'Forty years of course knowledge' },
  ],
  hat: [
    { id: 'none', name: 'No Hat', unlock: 1 },
    { id: 'cap', name: 'Ball Cap', unlock: 1 },
    { id: 'visor', name: 'Pro Visor', unlock: 1 },
    { id: 'bucket', name: 'Bucket Hat', unlock: 2 },
    { id: 'beanie', name: 'Propeller Beanie', unlock: 3 },
    { id: 'cowboy', name: 'Cowboy Hat', unlock: 4 },
    { id: 'party', name: 'Party Hat', unlock: 5 },
    { id: 'tophat', name: 'Top Hat', unlock: 7 },
    { id: 'viking', name: 'Viking Helm', unlock: 8 },
    { id: 'crown', name: 'Golden Crown', unlock: 10 },
    { id: 'halo', name: 'Halo', unlock: 12 },
  ],
  pattern: [
    { id: 'solid', name: 'Solid Polo', unlock: 1 },
    { id: 'stripes', name: 'Stripes', unlock: 1 },
    { id: 'argyle', name: 'Argyle', unlock: 2 },
    { id: 'polka', name: 'Polka Dots', unlock: 3 },
    { id: 'plaid', name: 'Tartan Plaid', unlock: 5 },
    { id: 'hawaiian', name: 'Hawaiian', unlock: 6 },
    { id: 'tuxedo', name: 'Tuxedo', unlock: 11 },
  ],
  club: [
    { id: 'classic', name: 'Classic Steel', unlock: 1 },
    { id: 'black', name: 'Stealth Black', unlock: 1 },
    { id: 'wood', name: 'Hickory Wood', unlock: 2 },
    { id: 'candy', name: 'Candy Cane', unlock: 4 },
    { id: 'neon', name: 'Neon Blade', unlock: 6 },
    { id: 'lava', name: 'Magma Forge', unlock: 9 },
    { id: 'gold', name: 'Solid Gold', unlock: 12 },
  ],
  ball: [
    { id: 'white', name: 'Tour White', unlock: 1, color: '#ffffff', trail: '#ffffff' },
    { id: 'yellow', name: 'Hi-Vis Yellow', unlock: 1, color: '#ffe23d', trail: '#ffe23d' },
    { id: 'pink', name: 'Bubblegum', unlock: 2, color: '#ff7ac8', trail: '#ff7ac8' },
    { id: 'orange', name: 'Tangerine', unlock: 3, color: '#ff8a1f', trail: '#ffb15c' },
    { id: 'neon', name: 'Neon Green', unlock: 5, color: '#59ff6a', trail: '#59ff6a', glow: true },
    { id: 'ice', name: 'Ice Blue', unlock: 7, color: '#8fe8ff', trail: '#4fd2ff', glow: true },
    { id: 'galaxy', name: 'Galaxy', unlock: 10, color: '#6a3dff', trail: '#c06bff', glow: true },
    { id: 'gold', name: '24K Gold', unlock: 13, color: '#ffc83d', trail: '#ffe08a', glow: true },
  ],
  victory: [
    { id: 'jump', name: 'Fist Pump Jump', unlock: 1 },
    { id: 'dance', name: 'Happy Dance', unlock: 1 },
    { id: 'spin', name: 'Spin Move', unlock: 3 },
    { id: 'flex', name: 'Flex', unlock: 5 },
    { id: 'twirl', name: 'Club Twirl', unlock: 8 },
    { id: 'backflip', name: 'Backflip', unlock: 11 },
  ],
};

export const SHIRT_COLORS = ['#e94b4b', '#ff8c2b', '#ffd23f', '#3ccf6e', '#2bb3c0', '#3a7bff', '#7b5cff', '#ff5fa2', '#ffffff', '#2a2f3a', '#8c5a3c', '#a4e04b'];
export const PANTS_COLORS = ['#34405e', '#c9b28a', '#ece6d6', '#2a2f3a', '#7a6248', '#5b6e3a', '#9c2f3a', '#4a90d9'];
export const HAT_COLORS = ['#ffffff', '#e94b4b', '#3a7bff', '#2a2f3a', '#3ccf6e', '#ffd23f', '#ff5fa2', '#7b5cff'];
export const PLAYER_COLORS = ['#ff5a5f', '#3aa0ff', '#ffc93c', '#4cd964', '#b36bff', '#ff8a3d', '#34e0d1', '#ff6fb5'];

export const DEFAULT_COSMETICS = {
  character: 'ace', hat: 'cap', hatColor: '#ffffff', pattern: 'solid', shirt: '#3a7bff', pants: '#34405e', club: 'classic', ball: 'white', victory: 'jump', weight: 'middle',
};

// Weight class (Customize): how hard the beers hit you, and how much cash & XP you get for putting up with it.
// drunk = each beer counts as this many toward sway / wasted / blackout; reward = cash & XP multiplier; size = body size.
export const WEIGHTS = [
  { id: 'light', name: 'Lightweight', icon: '🪶', drunk: 1.25, reward: 1.5, size: 0.94, desc: 'Gets drunk fast (blackout risk at 40 beers) • +50% cash & XP' },
  { id: 'middle', name: 'Middleweight', icon: '🍺', drunk: 1, reward: 1, size: 1, desc: 'Normal tolerance (blackout risk at 50 beers), normal pay' },
  { id: 'heavy', name: 'Heavyweight', icon: '🐻', drunk: 50 / 60, reward: 0.7, size: 1.07, desc: 'Holds their beer (blackout risk at 60 beers) • −30% cash & XP' },
];
export const weightOf = (cosmetics) => WEIGHTS.find((w) => w.id === cosmetics?.weight) || WEIGHTS[1];
/** The weight-class line for a reward breakdown, and the new total: [line or null, total]. */
export function weightAdjust(cosmetics, total, unit) {
  const w = weightOf(cosmetics);
  if (w.reward === 1 || total <= 0) return [null, total];
  const d = Math.round(total * (w.reward - 1));
  return [[`${w.icon} ${w.name} ${d > 0 ? '+' : '−'}${Math.round(Math.abs(w.reward - 1) * 100)}%`, d], total + d];
}

const KEY = 'fairwayFriends.profile.v1';
const SKEY = 'fairwayFriends.settings.v1';

const ADJ = ['Lucky', 'Swift', 'Mighty', 'Chill', 'Sunny', 'Turbo', 'Happy', 'Cosmic', 'Sneaky', 'Epic'];
const NOUN = ['Putter', 'Birdie', 'Eagle', 'Caddy', 'Bogey', 'Slicer', 'Driver', 'Wedge', 'Gopher', 'Albatross'];

export function xpForLevel(level) {
  return 220 + level * 110;
}

export const randomName = () => ADJ[Math.floor(Math.random() * ADJ.length)] + NOUN[Math.floor(Math.random() * NOUN.length)];

export function loadProfile() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
  if (!p) {
    p = {
      name: randomName(),
      level: 1, xp: 0,
      named: false, // a brand-new player picks their own name before they start
      cosmetics: { ...DEFAULT_COSMETICS, shirt: SHIRT_COLORS[Math.floor(Math.random() * 8)] },
      stats: { matches: 0, wins: 0, holes: 0, holeInOnes: 0, eagles: 0, birdies: 0, bestToPar: null },
    };
  }
  p.cosmetics = { ...DEFAULT_COSMETICS, ...p.cosmetics };
  if (!(p.level >= 1)) p.level = 1;
  if (!(p.xp >= 0)) p.xp = 0;
  // characters from before the realistic golfers
  const LEGACY = { robot: 'kenji', bear: 'gus', cat: 'rosa', alien: 'maya' };
  if (LEGACY[p.cosmetics.character]) p.cosmetics.character = LEGACY[p.cosmetics.character];
  if (p.cosmetics.pants === '#f4f1e8') p.cosmetics.pants = '#34405e'; // the old default (off-white pants) is now navy
  p.stats = { matches: 0, wins: 0, holes: 0, holeInOnes: 0, eagles: 0, birdies: 0, bestToPar: null, ...p.stats };
  // a private random id: lets the beer board follow you when you rename (never shown to anyone)
  if (typeof p.uid !== 'string' || !/^[a-z0-9]{8,32}$/.test(p.uid)) { p.uid = Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join(''); saveProfile(p); }
  return p;
}

export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {}
}

// Chromebooks and low-core laptops start on medium graphics (changeable in Settings)
export const LIGHT_DEVICE = typeof navigator !== 'undefined' && (/CrOS/.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4);
export const DEFAULT_SETTINGS = { master: 0.8, music: 0.5, sfx: 0.9, quality: LIGHT_DEVICE ? 'medium' : 'high', sensitivity: 1, aimGuide: true, cameraShake: true, showFps: false };
export function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SKEY) || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; }
}
export function saveSettings(s) {
  try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch {}
}

export function isUnlocked(profile, category, id) {
  const item = CATALOG[category]?.find((i) => i.id === id);
  return !item || item.unlock <= profile.level;
}

export function itemsUnlockedAt(level) {
  const out = [];
  for (const [cat, list] of Object.entries(CATALOG)) for (const it of list) if (it.unlock === level) out.push({ cat, ...it });
  return out;
}

/**
 * Award XP after a match. `mine` = my standings row, `holes` = [{par, strokes}], `won` bool.
 * Returns breakdown + unlocks for the results screen.
 */
export function awardMatch(profile, { holes, won, playerCount, practice }) {
  const lines = [];
  let xp = 0;
  const add = (label, v) => { if (v > 0) { lines.push([label, v]); xp += v; } };
  add('Match completed', practice ? 40 : 100);
  add(`Holes played (${holes.length})`, holes.length * (practice ? 10 : 20));
  let hio = 0, eagles = 0, birdies = 0, pars = 0;
  for (const h of holes) {
    if (h.strokes == null) continue;
    const d = h.strokes - h.par;
    if (h.strokes === 1) hio++;
    else if (d <= -2) eagles++;
    else if (d === -1) birdies++;
    else if (d === 0) pars++;
  }
  add(`Pars (${pars})`, pars * 15);
  add(`Birdies (${birdies})`, birdies * 40);
  add(`Eagles (${eagles})`, eagles * 100);
  add(`Holes in one (${hio})`, hio * 300);
  if (won && playerCount > 1) add('Victory!', 150 + playerCount * 25);
  const [wline, wxp] = weightAdjust(profile.cosmetics, xp);
  if (wline) { lines.push(wline); xp = wxp; }
  const before = profile.level;
  profile.xp += xp;
  while (profile.xp >= xpForLevel(profile.level)) {
    profile.xp -= xpForLevel(profile.level);
    profile.level++;
  }
  const unlocked = [];
  for (let l = before + 1; l <= profile.level; l++) unlocked.push(...itemsUnlockedAt(l));
  const s = profile.stats;
  s.matches++;
  if (won && playerCount > 1) s.wins++;
  s.holes += holes.length;
  s.holeInOnes += hio; s.eagles += eagles; s.birdies += birdies;
  saveProfile(profile);
  return { xp, lines, levelUp: profile.level > before, newLevel: profile.level, unlocked };
}

export function scoreName(strokes, par) {
  if (strokes === 1) return 'HOLE IN ONE!';
  const d = strokes - par;
  if (d <= -3) return 'ALBATROSS!';
  if (d === -2) return 'EAGLE!';
  if (d === -1) return 'BIRDIE!';
  if (d === 0) return 'PAR';
  if (d === 1) return 'BOGEY';
  if (d === 2) return 'DOUBLE BOGEY';
  if (d === 3) return 'TRIPLE BOGEY';
  return `+${d}`;
}

export function fmtToPar(n) {
  if (n === 0) return 'E';
  return n > 0 ? `+${n}` : `${n}`;
}
