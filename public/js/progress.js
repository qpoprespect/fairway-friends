// Progression: achievements and ranks (Caddie → Legend). Everything lives in the profile (localStorage).
import { saveProfile } from './cosmetics.js';
import { addMoney } from './shop.js';
import { seasonAdd } from './season.js';

// ---------------------------------------------------------------- ranks
// Climb with your level. The badge shows next to your name for everyone (it rides along in cosmetics.rank).
export const RANKS = [
  { id: 'caddie', name: 'Caddie', badge: '🧢', level: 1 },
  { id: 'hacker', name: 'Weekend Hacker', badge: '⛳', level: 3 },
  { id: 'member', name: 'Club Member', badge: '🎫', level: 5 },
  { id: 'pro', name: 'Club Pro', badge: '🎖️', level: 8 },
  { id: 'tour', name: 'Tour Pro', badge: '🏅', level: 12 },
  { id: 'champ', name: 'Champion', badge: '🏆', level: 16 },
  { id: 'legend', name: 'Legend', badge: '👑', level: 20 },
];
export const rankForLevel = (level) => RANKS.reduce((r, k) => (level >= k.level ? k : r), RANKS[0]);
export const rankById = (id) => RANKS.find((r) => r.id === id) || null;
export const nextRank = (level) => RANKS.find((r) => r.level > level) || null;
/** The badge for someone's cosmetics (friends' too). */
export const badgeOf = (cosmetics) => rankById(cosmetics?.rank)?.badge || '';

// ---------------------------------------------------------------- achievements
export const ACHIEVEMENTS = [
  { id: 'drunk-ace', icon: '🍺', name: 'Hole-in-One Drunk', desc: 'Make a hole in one with 5+ beers in you', cash: 500 },
  { id: 'survive-50', icon: '🫡', name: 'Survived 50 Beers', desc: 'Finish a round alive after slamming 50+ beers', cash: 400 },
  { id: 'crash-10', icon: '💥', name: 'Crashed 10 Carts', desc: 'Wreck 10 carts (drive home crashes and tipped carts count)', cash: 300, goal: ['crashes', 10] },
  { id: 'ace', icon: '🎯', name: 'Ace', desc: 'Make a hole in one', cash: 250 },
  { id: 'eagle', icon: '🦅', name: 'Eagle Eye', desc: 'Make an eagle (or better)', cash: 150 },
  { id: 'birdie', icon: '🐦', name: 'Birdie!', desc: 'Make your first birdie', cash: 50 },
  { id: 'first-win', icon: '🥇', name: 'Winner Winner', desc: 'Win a match against friends', cash: 150 },
  { id: 'wins-10', icon: '🏆', name: 'Trophy Hunter', desc: 'Win 10 matches against friends', cash: 600, goal: ['wins', 10] },
  { id: 'cheap-date', icon: '🪶', name: 'Cheap Date', desc: 'Win a match as a Lightweight', cash: 200 },
  { id: 'home-first', icon: '🏁', name: 'Designated Driver', desc: 'Make it home first on the drive home (with friends)', cash: 150 },
  { id: 'home', icon: '🏠', name: 'Home Safe', desc: 'Make it home on the drive home', cash: 50 },
  { id: 'tipper', icon: '🐄', name: 'Cart Tipper', desc: "Tip over a friend's cart", cash: 75 },
  { id: 'gag', icon: '🤮', name: 'Tactical Chunder', desc: 'Gag it up (X) for a steady shot', cash: 40 },
  { id: 'rip', icon: '☠️', name: 'Gone Too Soon', desc: 'Drink yourself to death', cash: 50 },
  { id: 'beers-100', icon: '🍻', name: 'Frat Legend', desc: 'Slam 100 beers (all time)', cash: 300, goal: ['beers', 100] },
  { id: 'matches-10', icon: '📅', name: 'Regular', desc: 'Play 10 matches', cash: 150, goal: ['matches', 10] },
  { id: 'rich', icon: '💰', name: 'High Roller', desc: 'Have $2,000 at once', cash: 0 },
];
const ACH = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

export function ensureProgress(p) {
  p.ach = { done: {}, c: {}, ...(p.ach || {}) };
  p.ach.done ||= {}; p.ach.c ||= {};
  p.cosmetics.rank = rankForLevel(p.level).id;
  return p;
}

/** Achievements talk to the app (toast, sound, profile chip) through this. Set once at startup. */
export const progress = {
  app: null,
  has(id) { return !!this.app?.profile.ach?.done[id]; },
  count(key) { return this.app?.profile.ach?.c[key] || 0; },
  /** Unlock an achievement (once). Pays its cash reward and pops a toast. */
  unlock(id) {
    const app = this.app, a = ACH[id];
    if (!app || !a || this.has(id)) return false;
    const p = app.profile;
    p.ach.done[id] = Date.now();
    if (a.cash) addMoney(p, a.cash); else saveProfile(p);
    app.ui?.toast(`🏆 Achievement: ${a.icon} ${a.name}${a.cash ? ` (+$${a.cash})` : ''}`, 'ok');
    try { app.audio?.levelUp(); } catch {}
    app.ui?.refreshProfile?.();
    return true;
  },
  /** Add to a counter (crashes, beers, ...) and unlock whatever it completes. */
  bump(key, n = 1) {
    const app = this.app;
    if (!app) return;
    const c = app.profile.ach.c;
    c[key] = (c[key] || 0) + n;
    if (key === 'crashes' && app.game?.snap?.order?.length > 1) seasonAdd(app.profile, 'crashes', n);
    saveProfile(app.profile);
    for (const a of ACHIEVEMENTS) if (a.goal && a.goal[0] === key && c[key] >= a.goal[1]) this.unlock(a.id);
  },
  set(key, v) { // for counters that live elsewhere (wins, matches): keep the goals in sync
    const app = this.app;
    if (!app) return;
    app.profile.ach.c[key] = v;
    saveProfile(app.profile);
    for (const a of ACHIEVEMENTS) if (a.goal && a.goal[0] === key && v >= a.goal[1]) this.unlock(a.id);
  },
  /** After any money change. */
  /** A season stat that isn't an achievement counter (blackouts, aces): only vs friends. */
  season(key, n = 1) {
    const app = this.app;
    if (!app || !(app.game?.snap?.order?.length > 1)) return;
    if (seasonAdd(app.profile, key, n)) { saveProfile(app.profile); app.onProfileChanged?.(); }
  },
  money() { if ((this.app?.profile.money || 0) >= 2000) this.unlock('rich'); },
};

export const achProgress = (p, a) => (a.goal ? Math.min(a.goal[1], p.ach.c[a.goal[0]] || 0) : null);
