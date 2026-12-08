// 🤖 Bots: computer golfers you can add to a lobby (or play solo with). They live inside the Room (server, or the
// browser for solo play) and act like a player would: line up and hit their shots, walk to their ball, crack a
// beer now and then, play the drinking games and answer dares. They skip the drive home.
import { getField } from './field.js';
import { simulateShot } from './physics.js';

export const BOT_NAMES = ['Bogey Bot', 'Caddy 3000', 'Shanky', 'Sir Slice', 'Tin Tiger', 'Chip', 'Mulligan', 'Robo Rory', 'Birdie Bot', 'Duffy'];
const CHARS = ['ace', 'bree', 'cole', 'maya', 'kenji', 'rosa', 'gus'];
const HATS = ['none', 'cap', 'visor', 'bucket', 'beanie', 'cowboy', 'party', 'tophat'];
const PANTS = ['#c9b28a', '#2a2f3a', '#3d4b6b', '#7a6248', '#5b6e3a', '#9c2f3a', '#ece6d6'];
const SHIRTS = ['#e94b4b', '#3ccf6e', '#3a7bff', '#f2a93b', '#9b59ff', '#16b3b3', '#ff6fb0', '#d9d9d9'];
const WINDUP = 0.38;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; // about -1..1, mostly near 0

/** Mix the bot behaviour into the Room class. */
export function installBots(Room) {
  const P = Room.prototype;

  /** Host adds a bot to the lobby. Returns an error string or null. */
  P.addBot = function addBot(byId) {
    if (byId && byId !== this.hostId) return 'Only the host can add bots.';
    if (this.state !== 'lobby') return 'The match has already started.';
    if (this.players.size >= 8) return 'Lobby is full (8 players max).';
    if (this.settings.mode === 'race') return 'Bots can\'t drive — add them in a golf lobby.';
    if (this.isPublic) return 'No bots in Quick Match.';
    const used = new Set([...this.players.values()].map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot ' + (this.players.size + 1);
    const id = 'bot-' + Math.random().toString(36).slice(2, 9);
    const skill = 0.25 + Math.random() * 0.55; // (from hacker to decent)
    this.players.set(id, { id, name, bot: true, skill, connected: true, joinedAt: this._nextJoin(), cosmetics: { character: pick(CHARS), hat: pick(HATS), shirt: pick(SHIRTS), pants: pick(PANTS), bot: true } });
    this.sendLobby();
    this.broadcast({ t: 'chat', system: true, text: `🤖 ${name} joined the lobby` });
    return null;
  };

  P.removeBot = function removeBot(byId, botId) {
    if (byId && byId !== this.hostId) return;
    const p = this.players.get(botId);
    if (!p?.bot || this.state !== 'lobby') return;
    this.players.delete(botId);
    this.sendLobby();
    this.broadcast({ t: 'chat', system: true, text: `🤖 ${p.name} left` });
  };

  P._isBot = function _isBot(pid) { return !!this.players.get(pid)?.bot; };

  P._botField = function _botField() {
    const m = this.match, s = m.schedule[m.holeNum];
    return getField(s.courseId, s.hole);
  };

  // ---------------------------------------------------------------- taking a shot
  /** It's a bot's turn: think for a moment (searching for a good shot a few tries per tick), then swing. */
  P._botTurn = function _botTurn(pid) {
    const m = this.match, shotId = m.shotId, holeNum = m.holeNum;
    const still = () => this.match === m && this.state === 'playing' && m.turn === pid && m.shotId === shotId && !m.shotInProgress && m.holeNum === holeNum;
    if (m.out?.[pid]) { this._timeout(() => { if (still()) this._botTurn(pid); }, 1500); return; } // (passed out: wait for them to come round)
    let f;
    try { f = this._botField(); } catch (e) { console.error('bot field', e); return; }
    const b = m.balls[pid];
    const start = b.pos ? b.pos.slice() : [f.tee.x, f.tee.y, f.tee.z];
    const dPin = Math.hypot(f.pin.x - start[0], f.pin.z - start[2]);
    const surf = b.pos ? String(b.surface || f.surface(start[0], start[2])) : 'tee';
    const dare = m.dares?.[pid];
    const mini = f.kind === 'mini';
    let clubs;
    if (dare?.accepted && dare.kind === 'putter') clubs = ['putter'];
    else if (mini || surf === 'green') clubs = ['putter'];
    else if (dPin < 14 && surf !== 'sand') clubs = ['putter', 'wedge'];
    else if (dPin < 100) clubs = ['wedge'];
    else if (dPin < 165) clubs = ['iron', 'wedge'];
    else clubs = ['driver', 'iron'];
    const reach = { driver: 235, iron: 155, wedge: 95, putter: 1e9 };
    const cands = [];
    for (const club of clubs) {
      const t = club === 'putter' ? { x: f.pin.x, z: f.pin.z } : f.aimTarget(start[0], start[2], reach[club]);
      const base = Math.atan2(t.x - start[0], t.z - start[2]);
      const putt = club === 'putter';
      const yaws = putt ? (mini ? [0, -0.03, 0.03, -0.07, 0.07] : [0, -0.015, 0.015, -0.035, 0.035]) : [0, -0.05, 0.05];
      const powers = [];
      if (putt) for (let p = mini ? 0.06 : 0.04; p <= (mini ? 1 : 0.85); p += mini ? 0.05 : 0.035) powers.push(p);
      else for (let p = 0.2; p <= 1.001; p += 0.08) powers.push(Math.min(1, p));
      for (const dy of yaws) for (const power of powers) cands.push({ club, yaw: base + dy, power });
    }
    const wind = m.wind;
    let best = null, i = 0;
    const score = (r) => {
      const fp = r.final;
      if (fp.holed) return -100;
      let s = Math.hypot(fp.pos[0] - f.pin.x, fp.pos[2] - f.pin.z);
      if (fp.penalty) s += 400;
      const su = fp.surface;
      if (su === 'sand' || su === 'waste') s += 10;
      else if (su === 'rough' || su === 'deep') s += 4;
      return s;
    };
    const step = () => {
      if (!still()) return;
      const t0 = this.now() / 1000 + WINDUP;
      for (let n = 0; n < 6 && i < cands.length; n++, i++) {
        const c = cands[i];
        try {
          const r = simulateShot(f, { start, yaw: c.yaw, club: c.club, power: c.power, spin: 0, side: 0, wind, t0, seed: 7 });
          const sc = score(r);
          if (!best || sc < best.sc) best = { ...c, sc };
        } catch (e) { /* a bad candidate: skip it */ }
      }
      if (i < cands.length) { this._timeout(step, 0); return; }
      if (!best) best = { club: clubs[0], yaw: Math.atan2(f.pin.x - start[0], f.pin.z - start[2]), power: 0.5 };
      // show them lining it up, then swing (a little human error, more for worse bots)
      this.broadcast({ t: 'aim', playerId: pid, yaw: best.yaw, club: best.club, power: 0, charging: false, spin: 0 });
      this._timeout(() => {
        if (!still()) return;
        this.broadcast({ t: 'aim', playerId: pid, yaw: best.yaw, club: best.club, power: best.power, charging: true, spin: 0 });
      }, 900);
      this._timeout(() => {
        if (!still()) return;
        const sk = this.players.get(pid)?.skill ?? 0.7, err = 1 - sk, putt = best.club === 'putter';
        const drunk = Math.min(0.6, (this.match.beers?.[pid] || 0) * 0.04); // beers make them sloppier too
        const miniX = f.kind === 'mini' ? 1.6 : 1; // (mini golf is easy to solve: make them miss more)
        const yaw = best.yaw + gauss() * (putt ? 0.05 : 0.11) * (err + drunk) * miniX;
        const power = Math.max(0.03, Math.min(1, best.power * (1 + gauss() * (putt ? 0.22 : 0.14) * (err + drunk) * miniX)));
        const t0 = this.now() / 1000 + WINDUP;
        try {
          const r = simulateShot(f, { start, yaw, club: best.club, power, spin: 0, side: 0, wind, t0, seed: (Math.random() * 1e9) | 0 });
          const shot = { frames: r.frames, events: r.events, final: r.final, club: best.club, power: Math.round(power * 1000) / 1000, yaw, spin: 0, t0, windup: WINDUP, carry: Math.round(r.carry) };
          this._onShot(pid, { shot });
        } catch (e) { console.error('bot shot', e); }
        // the shot didn't go through (never should): count it like running out of time so nobody's left waiting
        if (still()) this._onTimeout(pid, shotId);
      }, 2100);
    };
    this._timeout(step, 400 + Math.random() * 600);
  };

  // ---------------------------------------------------------------- getting to the ball
  /** After a bot's shot: stroll over to the ball (sending positions so everyone sees it), then it's 'at its ball'. */
  P._botWalk = function _botWalk(pid) {
    const m = this.match;
    if (!m?.roam) return;
    const b = m.balls[pid];
    if (!b || b.done || !b.pos) return;
    const strokes = b.strokes, holeNum = m.holeNum;
    let f;
    try { f = this._botField(); } catch { return; }
    const from = m.pos[pid] ? { x: m.pos[pid].x, z: m.pos[pid].z } : { x: f.tee.x - 2, z: f.tee.z - 2 };
    const to = { x: b.pos[0] - 1.2, z: b.pos[2] - 1.2 };
    // the route: straight there if it's dry, else down the middle of the hole; any water left on it they hop across
    const wet = (x, z) => f.surface(x, z) === 'water';
    const dryLine = (a, c) => { const n = Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 2); for (let k = 1; k < n; k++) if (wet(a.x + (c.x - a.x) * k / n, a.z + (c.z - a.z) * k / n)) return false; return true; };
    let pts = [from, to];
    if (!dryLine(from, to) && f.segs?.length) {
      const s0 = f.pathInfo(from.x, from.z).s, s1 = f.pathInfo(to.x, to.z).s, dir = s1 >= s0 ? 1 : -1;
      pts = [from];
      for (let sv = s0 + dir * 6; dir > 0 ? sv < s1 - 3 : sv > s1 + 3; sv += dir * 6) { const p = f.pointAt(sv); pts.push({ x: p.x, z: p.z }); }
      pts.push(to);
    }
    const legs = [];
    let total = 0;
    for (let k = 1; k < pts.length; k++) { const len = Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z); legs.push({ a: pts[k - 1], c: pts[k], s: total, len }); total += len; }
    const at = (d) => {
      const lg = legs.find((l) => d <= l.s + l.len) || legs[legs.length - 1];
      const k = lg.len ? Math.max(0, Math.min(1, (d - lg.s) / lg.len)) : 1;
      return { x: lg.a.x + (lg.c.x - lg.a.x) * k, z: lg.a.z + (lg.c.z - lg.a.z) * k, yaw: Math.atan2(lg.c.x - lg.a.x, lg.c.z - lg.a.z) };
    };
    const secs = Math.max(2, Math.min(12, total / 9)); // (a brisk jog: nobody wants to wait on a bot)
    const t0 = this.now();
    const ok = () => this.match === m && m.holeNum === holeNum && this.state === 'playing' && b.strokes === strokes && !b.done;
    const tick = () => {
      if (!ok()) return;
      const k = Math.min(1, (this.now() - t0) / (secs * 1000));
      let d = k * total, p = at(d);
      while (k < 1 && wet(p.x, p.z) && d < total) { d += 1; p = at(d); } // (hop over the water)
      const mv = { x: +p.x.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(2), sp: k < 1 ? 5 : 0, cart: null, seat: null };
      m.pos[pid] = mv;
      this.broadcast({ t: 'move', playerId: pid, ...mv });
      if (k < 1) { this._timeout(tick, 350); return; }
      // there: maybe a beer, then line up
      this._botBeer(pid, 0.3);
      if (m.turn === pid || m.ready.includes(pid)) return;
      m.ready.push(pid);
      if (!m.turn && !m.shotInProgress) this._nextTurn();
      else this._sendMatch({ type: 'ready', playerId: pid });
    };
    this._timeout(tick, 1200);
  };

  /** Sometimes a bot cracks a beer (beer golf only). */
  P._botBeer = function _botBeer(pid, chance, n = 1) {
    const m = this.match;
    if (!m?.beer || m.mode === 'mini' || m.dead?.[pid] || m.out?.[pid] || m.noBeer?.[pid] === m.holeNum || Math.random() >= chance) return;
    m.beers[pid] = (m.beers[pid] || 0) + n;
    this.broadcast({ t: 'act', playerId: pid, act: 'drink', v: Math.min(1, m.beers[pid] * 0.06), n: m.beers[pid] });
  };

  // ---------------------------------------------------------------- the drinking games
  P._botParty = function _botParty() {
    const m = this.match, pa = m?.party;
    if (!pa) return;
    for (const pid of pa.players) {
      if (!this._isBot(pid)) continue;
      const sk = this.players.get(pid)?.skill ?? 0.7;
      const start = pa.at - this.now();
      let score, secs;
      if (pa.game === 'pong') { const hits = Math.max(0, Math.min(6, Math.round(1 + sk * 3 + gauss() * 1.5))); secs = 7 + Math.random() * 6; score = hits * 10 + 0.05; }
      else { secs = (pa.game === 'chug' ? 8 : 5.5) + (1 - sk) * 6 + Math.random() * 3; score = 100 - secs; if (Math.random() < 0.12) { secs = 20; score = 3 + Math.random() * 4; } } // sometimes they choke
      const ev = pa.game === 'chug' ? 'chug' : pa.game === 'flip' ? 'flip' : 'hit';
      for (let k = 1; k <= 4; k++) {
        this._timeout(() => { if (this.state === 'party' && this.match?.party === pa && !pa.result) this.broadcast({ t: 'partyProg', playerId: pid, v: k / 4, ev: pa.game === 'pong' && Math.random() < 0.5 ? 'miss' : ev }); }, start + (secs * 1000 * k) / 4);
      }
      this._timeout(() => this._onPartyScore(pid, { score }), start + secs * 1000 + 100);
    }
  };

  // ---------------------------------------------------------------- dares
  P._botDare = function _botDare(pid) {
    const m = this.match, dare = m?.dares?.[pid];
    if (!dare) return;
    const shot = dare.kind === 'eyes' || dare.kind === 'putter';
    const yes = Math.random() < (shot ? 0.5 : { gag: 0.75, nobeer: 0.6, blackout: 0.4 }[dare.kind] ?? 0.6);
    this._timeout(() => {
      if (this.match !== m || m.dares?.[pid] !== dare) return;
      this._onDareAnswer(pid, { accept: yes });
      if (!yes || shot) return;
      this._timeout(() => {
        if (this.match !== m || m.dares?.[pid] !== dare) return;
        if (dare.kind === 'gag') this.broadcast({ t: 'act', playerId: pid, act: 'puke', v: 0 });
        else if (dare.kind === 'blackout') {
          this.handle(pid, { t: 'act', act: 'dead' }); // (+2 strokes, like anyone who blacks out)
          // (a plain timer: the room's own timers get cleared when the hole ends, and then the bot would never get up)
          setTimeout(() => { if (!this.destroyed && this.match === m && m.out?.[pid]) this.handle(pid, { t: 'act', act: 'wake' }); }, 8000);
        }
        this._onDareDone(pid);
      }, 2500);
    }, 1500 + Math.random() * 2500);
  };
}
