// Save codes: copy your whole profile (level, XP, money, Pro Shop items, achievements, season book) as one
// code, and paste it into the game on another link or computer to carry on where you left off.
// Everything lives in this browser's storage, which belongs to one web address, so a new address starts
// empty: this is how you take your progress with you.
const KEYS = ['fairwayFriends.profile.v1', 'fairwayFriends.season.v1'];
const PREFIX = 'BB1-';

const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const fromB64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

async function pipe(bytes, stream) {
  const res = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

/** Your progress as one code. */
export async function exportSave() {
  const data = {};
  for (const k of KEYS) { try { const v = localStorage.getItem(k); if (v != null) data[k] = JSON.parse(v); } catch {} }
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, data }));
  const z = typeof CompressionStream === 'function' ? await pipe(json, new CompressionStream('gzip')) : null;
  return z ? PREFIX + 'z' + toB64(z) : PREFIX + 'j' + toB64(json);
}

/** Check a code and, if it's good, replace this browser's progress with it. Returns { ok, msg, name, level }. */
export async function importSave(code) {
  code = String(code || '').replace(/\s+/g, '');
  if (!code.startsWith(PREFIX) || code.length < 8) return { ok: false, msg: "That doesn't look like a save code (they start with BB1-)" };
  let obj;
  try {
    const kind = code[PREFIX.length], bytes = fromB64(code.slice(PREFIX.length + 1));
    const raw = kind === 'z' ? await pipe(bytes, new DecompressionStream('gzip')) : bytes;
    obj = JSON.parse(new TextDecoder().decode(raw));
  } catch { return { ok: false, msg: "That code is broken. Make sure you copied all of it" }; }
  const prof = obj?.data?.[KEYS[0]];
  if (obj?.v !== 1 || !prof || typeof prof !== 'object' || Array.isArray(prof)) return { ok: false, msg: "That code doesn't have a player in it" };
  for (const k of KEYS) { if (obj.data[k] !== undefined) localStorage.setItem(k, JSON.stringify(obj.data[k])); }
  return { ok: true, name: String(prof.name || 'Player').slice(0, 16), level: prof.level | 0 || 1 };
}
