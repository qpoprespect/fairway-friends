// Season leaderboard: a season is a calendar month. Your own season stats live in your profile and ride along
// with your cosmetics (so friends' games see them); everyone you've played with is remembered on this device,
// so the board shows your whole crew, not just who's in the room right now.

const BOOK_KEY = 'fairwayFriends.season.v1';
// stat -> short key used in cosmetics.season (kept tiny: it's sent with every profile update)
export const STATS = [
  ['wins', 'w', '🏆', 'Wins'],
  ['matches', 'p', '⛳', 'Played'],
  ['beers', 'b', '🍺', 'Beers'],
  ['blackouts', 'o', '💀', 'Blackouts'],
  ['slaps', 's', '🖐️', 'Slaps'],
  ['aces', 'a', '🎯', 'Aces'],
  ['crashes', 'c', '💥', 'Crashes'],
];

export const seasonId = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const seasonName = (id = seasonId()) => {
  const [y, m] = id.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
};

/** My season (a new month starts a fresh one). Also mirrored, compact, into cosmetics.season. */
export function ensureSeason(p) {
  const id = seasonId();
  if (!p.season || p.season.id !== id) p.season = { id, ...Object.fromEntries(STATS.map(([k]) => [k, 0])) };
  syncCosmetics(p);
  return p.season;
}

function syncCosmetics(p) {
  const s = p.season, c = { m: s.id };
  for (const [k, short] of STATS) c[short] = s[k] | 0;
  p.cosmetics.season = c;
}

/** Add to one of my season stats. Returns true if it changed. (The caller saves the profile.) */
export function seasonAdd(p, key, n = 1) {
  if (!p || !STATS.some(([k]) => k === key) || !(n > 0)) return false;
  const s = ensureSeason(p);
  s[key] = (s[key] | 0) + Math.round(n);
  syncCosmetics(p);
  return true;
}

// ---------------------------------------------------------------- the crew you've played with
function loadBook() { try { return JSON.parse(localStorage.getItem(BOOK_KEY) || '{}') || {}; } catch { return {}; } }
function saveBook(b) { try { localStorage.setItem(BOOK_KEY, JSON.stringify(b)); } catch {} }

/** Remember these players' season stats (from a lobby / match player list). */
export function rememberPlayers(players, myName) {
  if (!Array.isArray(players)) return;
  const b = loadBook();
  let changed = false;
  for (const pl of players) {
    const c = pl?.cosmetics?.season, name = String(pl?.name || '').slice(0, 16);
    if (!name || name === myName || !c || typeof c.m !== 'string') continue;
    const prev = b[name];
    // keep the newest season (a friend whose month rolled over starts again)
    if (prev && prev.m > c.m) continue;
    const row = { m: c.m, seen: Date.now(), rank: pl.cosmetics.rank || null };
    for (const [, short] of STATS) row[short] = Math.max(0, Math.min(1e6, +c[short] || 0));
    if (!prev || JSON.stringify({ ...prev, seen: 0 }) !== JSON.stringify({ ...row, seen: 0 })) changed = true;
    b[name] = row;
  }
  if (changed || players.length) saveBook(b);
}

/** Rows for this season's board (you + everyone you've played with this month), best first. */
export function seasonRows(p) {
  const id = seasonId(), b = loadBook();
  const mine = ensureSeason(p);
  const rows = [{ name: p.name, me: true, rank: p.cosmetics.rank, ...Object.fromEntries(STATS.map(([k, short]) => [short, mine[k] | 0])) }];
  for (const [name, r] of Object.entries(b)) if (r.m === id && name !== p.name) rows.push({ name, ...r });
  rows.sort((a, z) => z.w - a.w || (z.w / Math.max(1, z.p)) - (a.w / Math.max(1, a.p)) || z.p - a.p || z.b - a.b);
  return rows;
}
