// Authoritative room logic: lobby, match flow, turn order, stroke counting and scoring.
// Runs on the Node server for online play, and inside the browser for offline modes (same code).
import { COURSE_MAP, buildSchedule, maxStrokesFor, GOLF_COURSE_IDS } from './courses.js';
import { installBots } from './bots.js';

export const MAX_PLAYERS = 8;
const HOLE_INTRO_MS = 3200;
const HOLE_END_MS = 3800;
const AFTER_SHOT_MS = 900;
const QUICK_AUTOSTART_MS = 20000;
const RACE_COUNTDOWN_MS = 5500;
// drinking games between holes (lobby option): a party table on the green once everyone has putted out
export const PARTY_GAMES = ['chug']; // (flip cup and beer pong retired: chug race only)
const PARTY_INTRO_MS = 4500, PARTY_PLAY_MS = 22000, PARTY_RESULT_MS = 6000;
const RACE_HEADSTART_S = 1.5; // per place in the round
const RACE_MAX_MS = 80000; // the race home ends after this long, whoever is still on the road gets a DNF
const ROAM_FALLBACK_MS = +(globalThis.process?.env?.ROAM_FALLBACK_MS || 90000); // a player who never walks to their ball is moved there after this long

// Orbital strike: on about 1 golf hole in 10 one drops on the course (spot s0, laid out by the clients from a seed).
// Whoever grabs it first holds it; calling it in goes through the server, which stamps the time; the victim reports
// where it locked on. It doesn't come back once taken.
export const BET_AMOUNTS = [50, 100, 250, 500];
/** 😈 Dares: what you can dare a friend to do, and what you pay them if they do it. `shot` dares apply to their next swing. */
export const DARES = {
  gag: { label: 'Gag it up', amt: 300 },
  nobeer: { label: 'No beer next hole', amt: 500 },
  blackout: { label: 'Black out right now', amt: 1000 },
  eyes: { label: 'Hit your next shot with your eyes closed', amt: 750, shot: true },
  putter: { label: 'Hit your next shot with the putter', amt: 600, shot: true },
};
export const DARE_MS = 15000;
// 🦯 the gimme stick: after this many beers, a ball that stops within 10 ft of the cup is picked up (one more stroke, holed)
export const GIMME_BEERS = 25;
export const GIMME_M = 3.05; // 10 ft
export const GIMME_BIG_BEERS = 40;
export const GIMME_BIG_M = 6.1; // 20 ft, the long stick
export const gimmeReach = (beers) => (beers >= GIMME_BIG_BEERS ? GIMME_BIG_M : beers >= GIMME_BEERS ? GIMME_M : 0);
const STRIKE_CHANCE = +(globalThis.process?.env?.STRIKE_CHANCE ?? 0.1); // (tests can force it)
const ITEM_GONE_MS = 1e9; // 'until it comes back' for a pickup that never does
const FIRE_GAP_MS = 1200;

export const DEFAULT_SETTINGS = { mode: 'friends', courseId: 'country', holes: 'front', shotClock: 60, beer: true, drinkGames: false };

let idCounter = 1;

export class Room {
  /**
   * @param {object} o
   * @param {string} o.code
   * @param {boolean} o.isPublic
   * @param {(playerId:string, msg:object)=>void} o.send
   * @param {()=>number} [o.now]
   */
  constructor({ code, isPublic = false, send, now = () => Date.now(), settings = {} }) {
    this.code = code;
    this.isPublic = isPublic;
    this.send = (pid, msg) => { if (!this.players.get(pid)?.bot) send(pid, msg); }; // (bots have no screen)
    this.now = now;
    this.players = new Map(); // id -> {id,name,cosmetics,connected,joinedAt}
    this.hostId = null;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.state = 'lobby';
    this.match = null;
    this.timers = new Set();
    this.autoStartAt = null;
    this.chatLog = [];
    this.destroyed = false;
  }

  // ---------------------------------------------------------------- helpers
  _timeout(fn, ms) {
    const h = setTimeout(() => { this.timers.delete(h); if (!this.destroyed) try { fn(); } catch (e) { console.error('room timer error', e); } }, ms); // one bad tick must not take the server down
    this.timers.add(h);
    return h;
  }
  _clearTimers() { for (const h of this.timers) clearTimeout(h); this.timers.clear(); }
  destroy() { this.destroyed = true; this._clearTimers(); for (const d of Object.values(this.match?.dares || {})) clearTimeout(d.timer); }

  broadcast(msg, exceptId = null) {
    for (const p of this.players.values()) if (p.connected && p.id !== exceptId) this.send(p.id, msg);
  }

  get connectedCount() { let n = 0; for (const p of this.players.values()) if (p.connected && !p.bot) n++; return n; } // (real people)
  get humanCount() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  _nextJoin() { return idCounter++; }

  lobbySnapshot() {
    return {
      code: this.code,
      isPublic: this.isPublic,
      hostId: this.hostId,
      state: this.state,
      settings: this.settings,
      autoStartAt: this.autoStartAt,
      maxPlayers: MAX_PLAYERS,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cosmetics: p.cosmetics, connected: p.connected, bot: !!p.bot })),
    };
  }

  sendLobby() { this.broadcast({ t: 'room', room: this.lobbySnapshot() }); }

  // ---------------------------------------------------------------- membership
  addPlayer(id, name, cosmetics) {
    if (this.players.size >= MAX_PLAYERS) return 'Lobby is full (8 players max).';
    if (this.state !== 'lobby') return 'That match has already started.';
    this.players.set(id, { id, name: sanitizeName(name), cosmetics: cleanCosmetics(cosmetics) || {}, connected: true, joinedAt: idCounter++ });
    if (!this.hostId) this.hostId = id;
    this._updateAutoStart();
    this.sendLobby();
    this.broadcast({ t: 'chat', system: true, text: `${this.players.get(id).name} joined the lobby` }, id);
    return null;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    if (this.hostId === id) {
      const next = [...this.players.values()].filter((q) => q.connected && !q.bot).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      this.hostId = next ? next.id : null;
    }
    if (this.match) {
      this.match.order = this.match.order.filter((x) => x !== id);
      delete this.match.balls[id];
      // the last one still alive walked out: only the dead are left, so the round's over
      if (this.match.order.length && this.match.order.every((pid) => this.match.dead?.[pid] || this._isBot(pid)) && ['playing', 'holeEnd', 'party'].includes(this.state)) { this._clearTimers(); this._endMatch(); }
      else if (this.match.turn === id && !this.match.shotInProgress) this._nextTurn();
      else if (this.match.order.length === 0) this.state = 'lobby';
      // free roam with nobody up: the one who left may have been the last one still playing the hole
      else if (this.state === 'playing' && !this.match.turn && !this.match.shotInProgress) this._nextTurn();
    }
    this._updateAutoStart();
    this.broadcast({ t: 'chat', system: true, text: `${p.name} left` });
    this.sendLobby();
    if (this.match) this._sendMatch({ type: 'playerLeft', playerId: id });
    if (this.state === 'race') this._raceCheckDone();
  }

  setConnected(id, connected) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = connected;
    // came back (page refresh) while blacked out: your fresh page isn't lying down, so don't keep you marked out cold
    if (connected && this.match?.out?.[id]) { this.match.out[id] = false; this.broadcast({ t: 'act', playerId: id, act: 'wake', v: 0 }, id); }
    // (in the lobby a dropped player keeps their spot, shown as 'reconnecting', until the server gives up on them,
    // so a page refresh puts you straight back in)
    // the host left while everyone was away: whoever comes back first runs the lobby
    if (connected && !this.players.get(this.hostId)?.connected && !this.players.get(id)?.bot) this.hostId = id;
    if (!connected && this.hostId === id) {
      const next = [...this.players.values()].filter((q) => q.connected && !q.bot).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) this.hostId = next.id;
    }
    if (this.state === 'lobby') this._updateAutoStart();
    this.sendLobby();
    if (this.match && (this.state === 'playing' || this.state === 'holeEnd' || this.state === 'party')) {
      this.broadcast({ t: 'chat', system: true, text: `${p.name} ${connected ? 'reconnected' : 'disconnected'}` });
      if (connected) this.send(id, { t: 'match', match: this.matchSnapshot(), event: { type: 'resync' } });
      if (this.state === 'party') {
        // the drinking game: don't keep the table waiting on someone who's gone
        const pa = this.match.party;
        if (!connected && pa && !pa.result && pa.players.every((pid) => pa.scores[pid] != null || !this.players.get(pid)?.connected)) this._timeout(() => this._endParty(), 900);
      } else if (!connected && this.match.turn === id && !this.match.shotInProgress) this._nextTurn();
      else if (connected && !this.match.turn && !this.match.shotInProgress) this._nextTurn();
    } else if (this.match && (this.state === 'race' || this.state === 'raceEnd')) {
      // the drive home: a dropped racer doesn't hold everyone up, and a returning one is put back on the road
      this.broadcast({ t: 'chat', system: true, text: `${p.name} ${connected ? 'reconnected' : 'disconnected'}` });
      if (connected) this.send(id, { t: 'match', match: this.matchSnapshot(), event: { type: 'resync' } });
      else this._raceCheckDone();
    }
  }

  _updateAutoStart() {
    if (!this.isPublic || this.state !== 'lobby') { this.autoStartAt = null; return; }
    if (this.connectedCount >= 2) {
      if (!this.autoStartAt) {
        this.autoStartAt = this.now() + QUICK_AUTOSTART_MS;
        const at = this.autoStartAt;
        this._timeout(() => { if (this.state === 'lobby' && this.autoStartAt === at) this.startMatch(); }, QUICK_AUTOSTART_MS);
      }
    } else this.autoStartAt = null;
  }

  // ---------------------------------------------------------------- messages
  handle(id, msg) {
    const p = this.players.get(id);
    if (!p) return;
    switch (msg.t) {
      case 'settings':
        if (id !== this.hostId || this.state !== 'lobby') return;
        this.settings = cleanSettings({ ...this.settings, ...msg.settings });
        if (this.settings.mode === 'race') for (const q of [...this.players.values()]) if (q.bot) this.players.delete(q.id); // (bots can't drive)
        this.sendLobby();
        break;
      case 'profile':
        p.name = sanitizeName(msg.name || p.name);
        p.cosmetics = cleanCosmetics(msg.cosmetics) || p.cosmetics;
        this.sendLobby();
        if (this.match) this._sendMatch({ type: 'profile' });
        break;
      case 'addBot': { const err = this.addBot(id); if (err) this.send(id, { t: 'error', message: err }); break; }
      case 'kickBot': this.removeBot(id, String(msg.id || '')); break;
      case 'start':
        if (id !== this.hostId || this.state !== 'lobby') return;
        this.startMatch();
        break;
      case 'shot':
        this._onShot(id, msg);
        break;
      case 'aim':
        if (this.match && this.match.turn === id) this.broadcast({ t: 'aim', playerId: id, yaw: +msg.yaw || 0, club: msg.club, power: +msg.power || 0, charging: !!msg.charging, spin: +msg.spin || 0 }, id);
        break;
      case 'chat': {
        const text = String(msg.text || '').slice(0, 140).trim();
        if (!text) return;
        this.broadcast({ t: 'chat', playerId: id, name: p.name, text });
        break;
      }
      case 'emote':
        this.broadcast({ t: 'emote', playerId: id, emote: String(msg.emote || '').slice(0, 16) });
        break;
      case 'act': { // beer button: drink / throw up / black out
        if (!['drink', 'puke', 'dead', 'died', 'wake', 'rizz', 'tip', 'knock', 'zyn', 'shroom', 'slip', 'slap'].includes(msg.act)) return;
        const m = this.match;
        if (msg.act === 'slap') {
          // the cart girl slaps ONE person a round, and they're cut off for the rest of that hole
          if (!m || m.slapUsed || !m.beer) return;
          m.slapped = id; m.slapUsed = id;
          this.broadcast({ t: 'act', playerId: id, act: 'slap', v: 0 });
          return;
        }
        const out = { t: 'act', playerId: id, act: msg.act, v: Math.max(0, Math.min(1, +msg.v || 0)) };
        if (msg.act === 'drink' && m && m.noBeer?.[id] === m.holeNum && this.state === 'playing') return; // (dared: no beer this hole)
        if (msg.act === 'drink' && m) { m.beers[id] = (m.beers[id] || 0) + Math.max(1, Math.min(10, msg.count | 0)); out.n = m.beers[id]; } // (a beer bong is 4, a Fireball shot 10)
        if (msg.act === 'puke' && msg.gag && m) { m.beers[id] = Math.max(0, (m.beers[id] || 0) - 5); out.n = m.beers[id]; } // gagging: 5 beers come off the board
        if (msg.act === 'slip') out.dir = +msg.dir || 0;
        if (msg.act === 'tip' || msg.act === 'knock') {
          // ramming: target is a cart id or a golfer id; dir is the push direction
          out.target = msg.act === 'tip' ? +msg.target : String(msg.target || '').slice(0, 40);
          out.dir = +msg.dir || 0;
          if (msg.act === 'tip' && m) {
            (m.tipped ||= {})[out.target] = this.now();
            const c = m.carts[out.target];
            if (c) { c.driver = null; c.pass = null; }
          }
          this.broadcast(out); // everyone, including the rammer, so it plays the same everywhere
        } else this.broadcast(out, id);
        if (m && (msg.act === 'dead' || msg.act === 'wake')) (m.out ||= {})[id] = msg.act === 'dead';
        if (msg.act === 'died' && m && !m.dead?.[id] && ['playing', 'holeEnd', 'party'].includes(this.state)) this._died(id);
        if (msg.act === 'dead' && m && this.state === 'playing') {
          const b = m.balls[id];
          this.broadcast({ t: 'chat', system: true, text: `💀 ${this.players.get(id)?.name || 'Someone'} drank too much and blacked out${b && !b.done ? ' (+2 strokes)' : ''}` });
          if (b && !b.done) {
            b.strokes += 2; this._checkMax(id);
            this._sendMatch({ type: 'penalty', playerId: id });
            if (b.done && !m.shotInProgress && (m.turn === id || !m.turn)) this._nextTurn();
          }
        }
        break;
      }
      case 'move': {
        // free-roam position of a golfer (walking or riding a cart)
        const m = this.match;
        if (!m || !m.roam) return;
        const mv = { x: +msg.x || 0, z: +msg.z || 0, yaw: +msg.yaw || 0, sp: +msg.sp || 0, cart: msg.cart == null ? null : +msg.cart, seat: msg.seat === 'driver' || msg.seat === 'pass' ? msg.seat : null };
        m.pos[id] = mv;
        this.broadcast({ t: 'move', playerId: id, ...mv }, id);
        break;
      }
      case 'cart': {
        const m = this.match;
        if (!m || !m.roam) return;
        const cid = +msg.id;
        if (!(cid >= 0 && cid < 8)) return;
        const cur = m.carts[cid] || { driver: null, pass: null };
        if (m.tipped?.[cid] && this.now() - m.tipped[cid] < 4000) return; // tipped over: nobody's getting in yet
        // seats: you can only take an empty seat or leave your own
        const mineToUse = !m.cartOwners || !m.cartOwners[cid] || m.cartOwners[cid] === id; // no stealing friends' carts
        const seat = (want, have) => (want === id && !have && mineToUse ? id : want == null && have === id ? null : have);
        const next = { id: cid, x: +msg.x || 0, z: +msg.z || 0, yaw: +msg.yaw || 0, sp: +msg.sp || 0, driver: seat(msg.driver ?? null, cur.driver), pass: seat(msg.pass ?? null, cur.pass) };
        // only the driver (or someone getting in/out) can move it
        if (cur.driver && cur.driver !== id) { next.x = cur.x; next.z = cur.z; next.yaw = cur.yaw; next.sp = cur.sp; }
        if (next.driver && next.driver === next.pass) next.pass = null;
        m.carts[cid] = next;
        this.broadcast({ t: 'cart', ...next, by: id, seq: +msg.seq || 0 });
        break;
      }
      case 'grab':
        this._onGrab(id, msg);
        break;
      case 'fire':
        this._onFire(id, msg);
        break;
      case 'boom':
        this._onBoom(id, msg);
        break;
      case 'partyScore': this._onPartyScore(id, msg); break;
      case 'partyProg': { // live progress at the party table, just relayed for the looks
        const pa = this.match?.party;
        if (this.state !== 'party' || !pa?.players.includes(id)) break;
        this.broadcast({ t: 'partyProg', playerId: id, v: Math.max(0, Math.min(1, +msg.v || 0)), ev: ['hit', 'miss', 'flip', 'chug'].includes(msg.ev) ? msg.ev : null }, id);
        break;
      }
      case 'race':
        this._onRace(id, msg);
        break;
      case 'raceMove': {
        const m = this.match;
        if (!m || this.state !== 'race' || !m.race.racers.includes(id)) return;
        m.race.pos[id] = { x: +msg.x || 0, z: +msg.z || 0, yaw: +msg.yaw || 0 };
        this.broadcast({ t: 'raceMove', playerId: id, x: +msg.x || 0, z: +msg.z || 0, yaw: +msg.yaw || 0, sp: +msg.sp || 0, crash: !!msg.crash }, id);
        break;
      }
      case 'atBall': {
        const m = this.match;
        if (!m || !m.roam || this.state !== 'playing') return;
        const b = m.balls[id];
        if (!b || b.done || !b.pos || m.turn === id || m.ready.includes(id)) return;
        m.ready.push(id);
        if (!m.turn && !m.shotInProgress) this._nextTurn();
        else this._sendMatch({ type: 'ready', playerId: id });
        break;
      }
      case 'dare': this._onDare(id, msg); break;
      case 'dareAnswer': this._onDareAnswer(id, msg); break;
      case 'dareDone': this._onDareDone(id); break;
      case 'bet':
        this._onBet(id, msg);
        break;
      case 'resync': {
        // the Unstuck button: send this player a fresh copy of the match, and nudge the turn order if nobody's up
        const m = this.match;
        if (!m) { this.send(id, { t: 'room', room: this.lobbySnapshot() }); break; }
        this.send(id, { t: 'match', match: this.matchSnapshot(), event: { type: 'resync' } });
        if (this.state === 'playing' && !m.turn && !m.shotInProgress) this._nextTurn();
        break;
      }
      case 'skipHole':
        // practice convenience: only allowed when solo
        if (this.settings.mode === 'practice' && this.match && this.state === 'playing') this._endHole();
        break;
      case 'resetBall':
        if (this.settings.mode === 'practice' && this.match && this.state === 'playing' && !this.match.shotInProgress) {
          const b = this.match.balls[id];
          if (b && !b.done) { b.pos = null; b.strokes = 0; b.lastPos = null; this._sendMatch({ type: 'reset', playerId: id }); this._nextTurn(); }
        }
        break;
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- match flow
  startMatch() {
    if (this.state !== 'lobby' || this.connectedCount === 0) return;
    this._clearTimers();
    this.autoStartAt = null;
    let settings = { ...this.settings };
    if (this.isPublic && !settings.courseId) settings.courseId = GOLF_COURSE_IDS[Math.floor(Math.random() * GOLF_COURSE_IDS.length)];
    // Drunk Drive Home: no golf, just the race (one hole is loaded for the scenery and the golfers)
    const schedule = settings.mode === 'race' ? buildSchedule({ ...settings, holes: 'short' }).slice(0, 1) : buildSchedule(settings);
    // anyone still 'reconnecting' in the lobby misses this one (they'd come back into a match they're not in)
    for (const p of [...this.players.values()]) if (!p.connected) this.players.delete(p.id);
    const order = [...this.players.values()].filter((p) => p.connected).sort((a, b) => a.joinedAt - b.joinedAt).map((p) => p.id);
    this.state = 'playing';
    this.match = {
      id: Math.random().toString(36).slice(2, 10), // (clients remember which hole's bet payouts they've applied)
      schedule,
      holeNum: -1,
      order,
      balls: {},
      scores: Object.fromEntries(order.map((pid) => [pid, schedule.map(() => null)])),
      beers: {},
      turn: null,
      turnEndsAt: null,
      wind: { x: 0, z: 0 },
      shotInProgress: false,
      shotId: 0,
      mode: settings.mode,
      beer: !!settings.beer,
      names: Object.fromEntries(order.map((pid) => [pid, { name: this.players.get(pid).name, cosmetics: this.players.get(pid).cosmetics }])),
    };
    this.sendLobby();
    this._startHole(0);
  }

  _startHole(n) {
    const m = this.match;
    m.party = null;
    m.slapped = null; // a slap only cuts you off for the hole it happened on
    m.holeNum = n;
    const { courseId, hole } = m.schedule[n];
    const def = COURSE_MAP[courseId].holes[hole];
    // honors: order by previous hole score
    if (n > 0) {
      const prev = n - 1;
      m.order.sort((a, b) => (m.scores[a][prev] ?? 99) - (m.scores[b][prev] ?? 99));
    }
    m.balls = {};
    for (const pid of m.order) m.balls[pid] = { pos: null, lastPos: null, strokes: 0, holed: false, done: false, surface: 'tee' };
    const course = COURSE_MAP[courseId];
    m.wind = { x: 0, z: 0 }; // no wind (kept in the snapshot so old shots / physics calls still work)
    m.par = def.par;
    m.maxStrokes = maxStrokesFor(def.par, m.mode);
    for (const pid of m.order) if (m.dead?.[pid]) Object.assign(m.balls[pid], { strokes: m.maxStrokes, done: true });
    // golf holes: after the tee shots everyone walks / drives to their ball, first one there plays
    m.roam = course.kind !== 'mini';
    m.ready = [];
    m.carts = {};
    m.cartOwners = m.order.slice(); // cart i is order[i]'s (as parked at the start of the hole)
    m.pos = {};
    m.items = m.roam && m.mode !== 'race' && m.order.length > 1 && Math.random() < STRIKE_CHANCE ? { seed: (Math.random() * 1e9) >>> 0, taken: {}, n: 0, lastFire: {} } : null;
    m.turn = null;
    m.shotInProgress = false;
    // bets on who wins the hole: open from the start of the hole until the first tee shot (2+ players)
    (m.bets ||= {})[n] = {};
    m.daresSent = {}; // one dare per player per hole
    m.betsOpen = m.mode !== 'race' && m.mode !== 'practice' && m.order.length > 1;
    this.state = 'playing';
    this._sendMatch({ type: 'holeStart', holeNum: n });
    if (m.mode === 'race') { this._startRace(); return; } // Driving: straight onto the road, no tee
    this._timeout(() => this._nextTurn(), HOLE_INTRO_MS);
  }

  // ---------------------------------------------------------------- orbital strike pickup
  /** Someone drove / walked through the orbital strike: first one wins. */
  _onGrab(id, msg) {
    const m = this.match, it = m?.items;
    if (!it || this.state !== 'playing' || !m.order.includes(id)) return;
    const key = String(msg.id || '').slice(0, 8), now = this.now();
    if (key !== 's0' || it.taken[key]) return; // too late, somebody beat you to it
    it.taken[key] = now + ITEM_GONE_MS;
    this.broadcast({ t: 'grab', id: key, playerId: id, ms: ITEM_GONE_MS });
  }

  /** Call in the orbital strike (the client holds it; we rate-limit and stamp the time everyone plays it from). */
  _onFire(id, msg) {
    const m = this.match, it = m?.items;
    if (!it || this.state !== 'playing' || !m.order.includes(id)) return;
    const now = this.now();
    if (now - (it.lastFire[id] || 0) < FIRE_GAP_MS) return;
    const out = { t: 'fire', id: 'f' + it.n, kind: msg.kind, by: id, at: now };
    if (msg.kind !== 'strike' || !m.order.includes(msg.target) || msg.target === id) return;
    out.target = msg.target;
    it.n++;
    it.lastFire[id] = now;
    this.broadcast(out);
  }

  /** The victim's screen reports where the orbital strike locked on, or that they dodged it. */
  _onBoom(id, msg) {
    const m = this.match;
    if (!m?.items || this.state !== 'playing' || !['lock', 'dodge'].includes(msg.kind)) return;
    const x = +msg.x, z = +msg.z;
    if (!isFinite(x) || !isFinite(z)) return;
    this.broadcast({ t: 'boom', id: String(msg.id || '').slice(0, 12), kind: msg.kind, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, by: String(msg.by || '').slice(0, 40), playerId: id }, id);
  }

  _itemsSnapshot() {
    const it = this.match?.items;
    if (!it) return null;
    const now = this.now();
    const taken = {};
    for (const [k, until] of Object.entries(it.taken)) if (until > now) taken[k] = until - now; // ms until it comes back
    return { seed: it.seed, taken };
  }

  _distToPin(pid) {
    const b = this.match.balls[pid];
    const { courseId, hole } = this.match.schedule[this.match.holeNum];
    const def = COURSE_MAP[courseId].holes[hole];
    const g = def.greenAt || def.path[def.path.length - 1];
    const pin = [g[0] + (def.pin ? def.pin[0] : 0), g[1] + (def.pin ? def.pin[1] : 0)];
    const p = b.pos ? [b.pos[0], b.pos[2]] : def.path[0];
    return Math.hypot(pin[0] - p[0], pin[1] - p[1]);
  }

  _nextTurn() {
    const m = this.match;
    if (!m || this.state !== 'playing') return;
    m.shotInProgress = false;
    const active = m.order.filter((pid) => !m.balls[pid].done);
    if (active.length === 0) { this._endHole(); return; }
    const connected = active.filter((pid) => this.players.get(pid)?.connected);
    if (connected.length === 0) { m.turn = null; m.turnEndsAt = null; return; } // wait for reconnects
    // Everyone tees off in honor order; afterwards farthest from the hole plays
    // (or, on golf holes, whoever got to their ball first).
    let next = null;
    if (m.rehit) {
      // a penalty: same player re-hits straight away from where they played
      const r = m.rehit;
      m.rehit = null;
      if (connected.includes(r) && !m.balls[r].done) { next = r; m.ready = m.ready.filter((pid) => pid !== r); }
    }
    if (!next) next = connected.find((pid) => m.balls[pid].strokes === 0 && !m.balls[pid].pos);
    if (!next && m.roam) {
      // (someone whose tee shot timed out is still on the tee with a stroke on the card: they're 'at their ball')
      next = m.ready.find((pid) => connected.includes(pid)) || connected.find((pid) => !m.balls[pid].pos && !m.balls[pid].done && m.balls[pid].strokes > 0);
      if (!next) {
        m.turn = null; m.turnEndsAt = null;
        this._sendMatch({ type: 'roam' });
        return;
      }
      m.ready = m.ready.filter((pid) => pid !== next);
    }
    if (!next) next = connected.slice().sort((a, b) => this._distToPin(b) - this._distToPin(a))[0];
    m.turn = next;
    m.shotId++;
    const clock = this.settings.mode === 'practice' ? 0 : +this.settings.shotClock || 0;
    m.turnEndsAt = clock ? this.now() + clock * 1000 : null;
    const shotId = m.shotId;
    if (clock) this._timeout(() => this._onTimeout(next, shotId), clock * 1000 + 500);
    this._sendMatch({ type: 'turn', playerId: next });
    if (this._isBot(next)) this._botTurn(next);
  }

  _onTimeout(pid, shotId) {
    const m = this.match;
    if (!m || m.turn !== pid || m.shotId !== shotId || m.shotInProgress) return;
    this._closeBets();
    const b = m.balls[pid];
    b.strokes += 1;
    this.broadcast({ t: 'chat', system: true, text: `${this.players.get(pid)?.name || 'Player'} ran out of time (+1 stroke)` });
    this._checkMax(pid);
    this._sendMatch({ type: 'timeout', playerId: pid });
    this._timeout(() => this._nextTurn(), 600);
  }

  _onShot(id, msg) {
    const m = this.match;
    if (!m || this.state !== 'playing' || m.turn !== id || m.shotInProgress) return;
    const shot = msg.shot;
    if (!shot || !Array.isArray(shot.frames) || !shot.final || !Array.isArray(shot.final.pos)) return;
    if (shot.frames.length > 30 * 3 * 40) return;
    m.shotInProgress = true;
    m.turnEndsAt = null;
    this._closeBets();
    this._dareShot(id, shot);
    const duration = Math.min(40, Math.max(0.5, (shot.frames.length / 3) / 30)) + (shot.windup || 0.35);
    this.broadcast({ t: 'shot', playerId: id, shot }, id);
    const shotId = m.shotId;
    this._timeout(() => {
      if (!this.match || m.shotId !== shotId) return;
      const b = m.balls[id];
      if (!b || b.done) { this._nextTurn(); return; } // left, died or blacked out past the max mid-shot: the shot doesn't count
      b.strokes += 1;
      const f = shot.final;
      let penalty = null;
      if (f.penalty === 'water' || f.penalty === 'ob') {
        penalty = f.penalty;
        b.strokes += 1; // stroke-and-distance penalty
        // ball returns to where it was played from, and they hit again right away
        m.rehit = id;
      } else if (f.holed) {
        b.holed = true; b.done = true;
        b.lastPos = b.pos;
        b.pos = f.pos.map(Number);
        b.surface = 'cup';
      } else {
        b.lastPos = b.pos;
        b.pos = f.pos.map(Number);
        b.surface = String(f.surface || 'rough');
      }
      let gimme = 0;
      if (!b.done && !penalty && m.beer && (m.beers?.[id] || 0) >= GIMME_BEERS && b.strokes + 1 <= m.maxStrokes) {
        const d = this._distToPin(id);
        if (d <= gimmeReach(m.beers[id])) { gimme = d; b.strokes += 1; b.holed = true; b.done = true; b.surface = 'cup'; } // tapped in with the stick
      }
      this._checkMax(id);
      m.ready = m.ready.filter((pid) => pid !== id);
      if (m.roam && !b.done && !penalty) {
        // if they never walk to the ball, bring them to it after a while
        const strokes = b.strokes;
        // ...but only when everyone is waiting on them, never while someone else is playing
        const check = () => {
          if (this.match !== m || this.state !== 'playing' || b.done || b.strokes !== strokes || m.turn === id || m.ready.includes(id)) return;
          if (m.turn || m.shotInProgress || m.ready.some((pid) => this.players.get(pid)?.connected)) { this._timeout(check, 10000); return; }
          m.ready.push(id);
          this._nextTurn();
        };
        this._timeout(check, ROAM_FALLBACK_MS);
      }
      const rel = b.strokes - m.par;
      this._sendMatch({ type: 'shotResult', playerId: id, penalty, holed: b.holed, strokes: b.strokes, rel, pickedUp: b.done && !b.holed, gimme: gimme ? Math.round(gimme * 3.281) || 1 : 0 });
      if (this._isBot(id) && !penalty) this._botWalk(id);
      this._timeout(() => this._nextTurn(), AFTER_SHOT_MS + (b.holed ? 2200 : 0));
    }, duration * 1000 + 700);
  }

  /** Drank past 50 and lost the coin flip: out for the rest of the round (max strokes every hole left).
   *  Multiplayer: you spectate. If nobody's left alive, the round ends right there. */
  _died(id) {
    const m = this.match;
    (m.dead ||= {})[id] = true;
    const b = m.balls[id];
    if (this.state === 'playing' && b && !b.done) { b.strokes = Math.max(b.strokes, m.maxStrokes); b.done = true; b.holed = false; }
    m.ready = (m.ready || []).filter((pid) => pid !== id);
    this.broadcast({ t: 'chat', system: true, text: `☠️ ${this.players.get(id)?.name || 'Someone'} drank ${m.beers?.[id] || 'way too many'} beers and didn't make it. RIP` });
    this._sendMatch({ type: 'died', playerId: id });
    if (m.order.every((pid) => m.dead[pid] || this._isBot(pid))) { // (nobody real left: the bots don't play on alone)
      // nobody left: finish the round now (this hole's card is filled in first)
      if (this.state === 'playing') for (const pid of m.order) { const bb = m.balls[pid]; m.scores[pid][m.holeNum] = bb.done ? bb.strokes : m.maxStrokes; }
      this._clearTimers();
      this._timeout(() => { if (this.match === m) this._endMatch(); }, 3500);
      return;
    }
    if (this.state === 'playing' && !m.shotInProgress && (m.turn === id || !m.turn)) this._nextTurn();
  }

  // ---------------------------------------------------------------- bets on the hole
  /** {t:'bet', on, amt}: who you think wins this hole (you can change it until the first tee shot). */
  _onBet(id, msg) {
    const m = this.match;
    if (!m || this.state !== 'playing' || !m.betsOpen || !m.order.includes(id)) return;
    const on = String(msg.on || ''), amt = +msg.amt;
    if (on !== id || m.dead?.[on] || !BET_AMOUNTS.includes(amt)) return; // (you can only bet on yourself)
    const bets = (m.bets ||= {})[m.holeNum] ||= {};
    const prev = bets[id];
    if (prev && prev.on === on && prev.amt === amt) return;
    bets[id] = { on, amt };
    const nm = (pid) => this.players.get(pid)?.name || m.names?.[pid]?.name || 'Player';
    this.broadcast({ t: 'chat', system: true, text: `💰 ${nm(id)} ${prev ? 'changed their bet to' : 'bet'} $${amt} on ${on === id ? 'themselves' : nm(on)}` });
    this._sendMatch({ type: 'bet', playerId: id });
  }

  // ---------------------------------------------------------------- dares
  _nm(pid) { return this.players.get(pid)?.name || this.match?.names?.[pid]?.name || 'Player'; }

  /** {t:'dare', to, kind}: dare a friend. One open dare per target, one sent per player per hole. */
  _onDare(id, msg) {
    const m = this.match;
    if (!m || this.state !== 'playing' || !m.beer || m.mode === 'race' || !m.order.includes(id)) return;
    const to = String(msg.to || ''), kind = String(msg.kind || ''), d = DARES[kind];
    if (!d || to === id || !m.order.includes(to) || m.dead?.[id] || m.dead?.[to] || m.out?.[to]) return;
    if ((m.dares ||= {})[to] || (m.daresSent ||= {})[id]) return;
    if (m.turn === to && m.shotInProgress) return; // not mid-swing
    if (d.shot && m.balls[to]?.done) return; // no next shot to dare
    if (kind === 'nobeer' && m.holeNum + 1 >= m.schedule.length) return; // (there is no next hole)
    m.daresSent[id] = true;
    const dare = m.dares[to] = { id: Math.random().toString(36).slice(2, 9), from: id, to, kind, amt: d.amt, accepted: false, expiresAt: this.now() + DARE_MS };
    dare.timer = setTimeout(() => { if (!this.destroyed && this.match === m && this.state === 'playing' && m.dares?.[to] === dare && !dare.accepted) this._chicken(to, 'chickened out (no answer)'); }, DARE_MS);
    this.broadcast({ t: 'chat', system: true, text: `😈 ${this._nm(id)} dared ${this._nm(to)}: ${d.label} ($${d.amt})` });
    this.broadcast({ t: 'dare', ev: 'new', ...this._dareOut(dare) });
    if (this._isBot(to)) this._botDare(to);
  }

  _dareOut(d) { return { id: d.id, from: d.from, to: d.to, kind: d.kind, amt: d.amt, accepted: d.accepted, left: Math.max(0, d.expiresAt - this.now()) }; }

  /** {t:'dareAnswer', accept}: the target says yes (do it) or chickens out (+1 stroke). */
  _onDareAnswer(id, msg) {
    const m = this.match, dare = m?.dares?.[id];
    if (!dare || dare.accepted || this.state !== 'playing') return;
    if (!msg.accept) { this._chicken(id, 'chickened out'); return; }
    clearTimeout(dare.timer);
    dare.accepted = true;
    this.broadcast({ t: 'chat', system: true, text: `😈 ${this._nm(id)} accepted the dare!` });
    this.broadcast({ t: 'dare', ev: 'accepted', ...this._dareOut(dare) });
  }

  /** {t:'dareDone'}: the target did a right-now dare (beers / gag). Shot dares finish on the shot itself. */
  _onDareDone(id) {
    const dare = this.match?.dares?.[id];
    if (!dare || !dare.accepted || DARES[dare.kind].shot) return;
    if (dare.kind === 'nobeer') (this.match.noBeer ||= {})[id] = this.match.holeNum + 1; // dry next hole
    this._dareFinish(dare);
  }

  _dareShot(id, shot) {
    const dare = this.match.dares?.[id];
    if (!dare || !dare.accepted || !DARES[dare.kind].shot) return;
    if (dare.kind === 'putter' && shot.club !== 'putter') { this._chicken(id, 'didn\'t use the putter'); return; }
    this._dareFinish(dare);
  }

  _dareFinish(dare) {
    const m = this.match;
    delete m.dares[dare.to];
    this.broadcast({ t: 'chat', system: true, text: `😈 ${this._nm(dare.to)} did it! ${this._nm(dare.from)} pays $${dare.amt}` });
    this.broadcast({ t: 'dare', ev: 'done', ...this._dareOut(dare) });
  }

  /** Refused, timed out or bailed: +1 stroke on this hole (if still playing it). */
  _chicken(pid, why) {
    const m = this.match, dare = m.dares?.[pid];
    if (!dare) return;
    clearTimeout(dare.timer);
    delete m.dares[pid];
    const b = m.balls[pid], pen = this.state === 'playing' && b && !b.done;
    this.broadcast({ t: 'chat', system: true, text: `🐔 ${this._nm(pid)} ${why}${pen ? ' (+1 stroke)' : ''}` });
    this.broadcast({ t: 'dare', ev: 'chicken', ...this._dareOut(dare) });
    if (pen) {
      b.strokes += 1; this._checkMax(pid);
      this._sendMatch({ type: 'penalty', playerId: pid });
      if (b.done && !m.shotInProgress && (m.turn === pid || !m.turn)) this._nextTurn();
    }
  }

  /** Hole over: any dare still hanging is called off (no penalty, no payment). */
  _cancelDares() {
    const m = this.match;
    for (const dare of Object.values(m.dares || {})) {
      clearTimeout(dare.timer);
      this.broadcast({ t: 'dare', ev: 'cancel', ...this._dareOut(dare) });
    }
    m.dares = {};
  }

  _closeBets() {
    const m = this.match;
    if (!m.betsOpen) return;
    m.betsOpen = false;
    const n = Object.keys(m.bets?.[m.holeNum] || {}).length;
    if (n) this.broadcast({ t: 'chat', system: true, text: `💰 Bets are closed (${n} on the hole)` });
    this._sendMatch({ type: 'betsClosed' });
  }

  /** Hole over: lowest strokes among those who holed out win (ties all win). Pari-mutuel: the whole pot is split
   *  between the right picks by stake. Nobody picked a winner (or nobody holed out): everyone gets their money back.
   *  The result goes in the snapshot (m.betResults[hole]); each client applies its own delta once. */
  _settleBets() {
    const m = this.match, h = m.holeNum;
    m.betsOpen = false;
    const bets = m.bets?.[h] || {};
    const ids = Object.keys(bets);
    if (!ids.length) return;
    const ok = m.order.filter((pid) => m.balls[pid]?.holed && !m.dead?.[pid]);
    const best = Math.min(...ok.map((pid) => m.balls[pid].strokes));
    const winners = ok.filter((pid) => m.balls[pid].strokes === best);
    const pot = ids.reduce((t, pid) => t + bets[pid].amt, 0);
    const right = ids.filter((pid) => winners.includes(bets[pid].on));
    const stake = right.reduce((t, pid) => t + bets[pid].amt, 0);
    const deltas = {};
    for (const pid of ids) deltas[pid] = !stake ? 0 : right.includes(pid) ? Math.floor((pot * bets[pid].amt) / stake) - bets[pid].amt : -bets[pid].amt;
    (m.betResults ||= {})[h] = { deltas, pot, winners, refund: !stake };
    const nm = (pid) => this.players.get(pid)?.name || m.names?.[pid]?.name || 'Player';
    const text = !stake ? `💰 Nobody picked the winner — all $${pot} refunded`
      : `💰 ${winners.map(nm).join(' & ')} won the hole! ` + right.map((pid) => `${nm(pid)} +$${deltas[pid]}`).join(', ');
    this.broadcast({ t: 'chat', system: true, text });
  }

  _checkMax(pid) {
    const m = this.match;
    const b = m.balls[pid];
    if (!b.done && b.strokes >= m.maxStrokes) { b.done = true; b.holed = false; }
  }

  _endHole() {
    const m = this.match;
    if (!m || this.state !== 'playing') return;
    this._clearTimers();
    for (const pid of m.order) {
      const b = m.balls[pid];
      m.scores[pid][m.holeNum] = b.done ? b.strokes : m.maxStrokes;
    }
    m.turn = null;
    m.turnEndsAt = null;
    this._settleBets();
    this._cancelDares();
    this.state = 'holeEnd';
    this._sendMatch({ type: 'holeEnd', holeNum: m.holeNum });
    this._timeout(() => {
      if (m.holeNum + 1 < m.schedule.length && m.order.length) {
        if (!this._startParty()) this._startHole(m.holeNum + 1);
      } else this._startRace();
    }, HOLE_END_MS);
  }

  /** Drinking game at the party table on the green (between holes). Returns false if there isn't one. */
  _startParty() {
    const m = this.match;
    const players = m.order.filter((pid) => this.players.get(pid)?.connected && !m.dead?.[pid]);
    if (!this.settings.drinkGames || !m.beer || !m.roam || m.mode !== 'friends' || players.length < 2) return false;
    this._clearTimers();
    this.state = 'party';
    m.partyN = (m.partyN ?? Math.floor(Math.random() * PARTY_GAMES.length)) + 1;
    const at = this.now() + PARTY_INTRO_MS;
    m.party = { game: PARTY_GAMES[m.partyN % PARTY_GAMES.length], at, ends: at + PARTY_PLAY_MS, players, scores: {}, result: null, seed: (Math.random() * 1e9) >>> 0 };
    this._sendMatch({ type: 'partyStart' });
    this._botParty();
    this._timeout(() => this._endParty(), PARTY_INTRO_MS + PARTY_PLAY_MS + 2500); // (late scores get a moment)
    return true;
  }

  _onPartyScore(id, msg) {
    const m = this.match, pa = m?.party;
    if (!pa || this.state !== 'party' || pa.result || !pa.players.includes(id) || pa.scores[id] != null) return;
    pa.scores[id] = Math.max(0, Math.min(1000, +msg.score || 0));
    const waiting = pa.players.filter((pid) => pa.scores[pid] == null && this.players.get(pid)?.connected);
    if (!waiting.length) this._timeout(() => this._endParty(), 900);
  }

  _endParty() {
    const m = this.match, pa = m?.party;
    if (!pa || this.state !== 'party' || pa.result) return;
    this._clearTimers();
    const sc = (pid) => pa.scores[pid] ?? -1;
    const best = Math.max(...pa.players.map(sc));
    const winners = best > 0 ? pa.players.filter((pid) => sc(pid) === best) : [];
    const losers = pa.players.filter((pid) => !winners.includes(pid));
    pa.result = { winners, losers };
    const names = (ids) => ids.map((pid) => this.players.get(pid)?.name || '?').join(' & ');
    const title = { chug: 'the Chug Race', flip: 'Flip Cup', pong: 'Beer Pong' }[pa.game];
    this.broadcast({ t: 'chat', system: true, text: winners.length ? `🍻 ${names(winners)} won ${title}! ${losers.length ? names(losers) + ' drink' + (losers.length === 1 ? 's' : '') + ' 🍺' : ''}` : `🍻 Nobody even tried at ${title}. Everybody drinks 🍺` });
    this._sendMatch({ type: 'partyEnd' });
    this._timeout(() => { if (this.match === m && this.state === 'party') this._startHole(m.holeNum + 1); }, PARTY_RESULT_MS);
  }

  /** After the round: everyone drives (drunk) home — first one home wins, crash and you're dead. */
  _startRace() {
    const m = this.match;
    const racers = m.order.filter((pid) => this.players.get(pid)?.connected && !m.dead?.[pid] && !this._isBot(pid)); // (bots get a ride home)
    if (!m.roam || m.mode === 'practice' || this.settings.raceHome === false || !racers.length) { this._endMatch(); return; }
    this._clearTimers();
    this.state = 'race';
    // the round's leader starts on pole and leaves first; everyone else waits a little longer per place
    const rank = this.standings().map((r) => r.id);
    const grid = m.mode === 'race' ? racers.slice().sort(() => Math.random() - 0.5) : racers.slice().sort((a, b) => rank.indexOf(a) - rank.indexOf(b));
    const hold = {};
    // Driving mode: everyone lines up side by side and goes together (fair); after a golf round the winner leaves first
    grid.forEach((pid, i) => { hold[pid] = m.mode === 'race' ? 0 : i * RACE_HEADSTART_S; });
    m.race = { at: this.now() + RACE_COUNTDOWN_MS, seed: (Math.random() * 1e9) >>> 0, racers: grid, hold, results: {}, pos: {} };
    this._sendMatch({ type: 'raceStart' });
    this._timeout(() => this._endRace(), RACE_COUNTDOWN_MS + RACE_MAX_MS);
  }

  _onRace(id, msg) {
    const m = this.match;
    if (!m || this.state !== 'race' || !m.race.racers.includes(id) || m.race.results[id]) return;
    // pulled over by the cops counts like a wreck (no time, no place), just flagged so it can say so
    const busted = !msg.crash && !!msg.busted, crash = !!msg.crash || busted;
    const time = crash ? null : Math.max(1, Math.min(RACE_MAX_MS / 1000, +msg.time || 0));
    m.race.results[id] = busted ? { time, crash, busted } : { time, crash };
    const name = this.players.get(id)?.name || 'Someone';
    if (busted) this.broadcast({ t: 'chat', system: true, text: `🚔 ${name} got BUSTED by the cops${msg.why ? ' (' + String(msg.why).slice(0, 40) + ')' : ''} 🚨` });
    else if (crash) this.broadcast({ t: 'chat', system: true, text: `💥 ${name} crashed the cart on the way home. RIP 💀` });
    else {
      const place = Object.values(m.race.results).filter((r) => !r.crash).length;
      this.broadcast({ t: 'chat', system: true, text: `🏠 ${name} made it home ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'][place - 1] || place + 'th'} (${time.toFixed(1)} s)` });
      // first one home calls the cops on everyone still on the road: they all get arrested
      if (place === 1) {
        const caught = m.race.racers.filter((pid) => pid !== id && !m.race.results[pid]);
        for (const pid of caught) {
          m.race.results[pid] = { time: null, crash: true, busted: true, arrested: true, by: name };
          this._sendMatch({ type: 'raceResult', playerId: pid });
        }
        if (caught.length) this.broadcast({ t: 'chat', system: true, text: `🚔 ${name} got home first — ${caught.map((pid) => this.players.get(pid)?.name || 'Player').join(', ')} got ARRESTED 🚨` });
      }
    }
    this._sendMatch({ type: 'raceResult', playerId: id });
    this._raceCheckDone();
  }

  /** Everyone still connected is home or wrecked: wrap the race up (also after someone leaves mid-race). */
  _raceCheckDone() {
    const m = this.match;
    if (!m || this.state !== 'race' || m.race.ending) return;
    const left = m.race.racers.filter((pid) => !m.race.results[pid] && this.players.get(pid)?.connected);
    if (left.length) return;
    m.race.ending = true;
    this._timeout(() => this._endRace(), 2500);
  }

  _endRace() {
    const m = this.match;
    if (!m || this.state !== 'race') return;
    this._clearTimers();
    this.state = 'raceEnd';
    const res = m.race.racers.map((pid) => ({ playerId: pid, name: this.players.get(pid)?.name || m.names[pid]?.name || 'Player', ...(m.race.results[pid] || { time: null, crash: false, dnf: true }) }));
    res.sort((a, b) => (a.time == null ? 1e9 : a.time) - (b.time == null ? 1e9 : b.time));
    m.race.final = res;
    this._sendMatch({ type: 'raceEnd', results: res });
    this._timeout(() => this._endMatch(), 6500);
  }

  _endMatch() {
    const m = this.match;
    const standings = this.standings();
    this.state = 'lobby';
    this._sendMatch({ type: 'matchEnd', standings });
    this.match = null;
    this.lastResults = standings;
    this._updateAutoStart();
    this.sendLobby();
    if (this.isPublic) this.isPublic = false; // quick match lobbies become private after a game
    return m;
  }

  standings() {
    const m = this.match;
    if (m.mode === 'race') {
      // Drunk Drive Home: fastest home wins, crashes and no-shows at the bottom
      const res = m.race?.results || {};
      const rows = m.order.map((pid) => {
        const p = this.players.get(pid) || m.names[pid];
        const r = res[pid] || { time: null, crash: false, dnf: true };
        return { id: pid, name: p?.name || 'Player', cosmetics: p?.cosmetics || {}, total: r.time, time: r.time, crash: !!r.crash, busted: !!r.busted, dnf: !!r.dnf, toPar: 0, played: 0, scores: m.scores[pid], beers: 0, mulligans: 0 };
      });
      rows.sort((a, b) => (a.time ?? 1e9) - (b.time ?? 1e9));
      // only the ones who made it home get a place; wrecks and no-shows share last (nobody wins if nobody made it)
      const home = rows.filter((r) => r.time != null).length;
      let rank = 0, prev;
      rows.forEach((r, i) => {
        if (r.time == null) { r.rank = rows.length > 1 ? Math.max(2, home + 1) : 1; return; }
        if (i === 0 || r.time !== prev) rank = i + 1;
        r.rank = rank; prev = r.time;
      });
      return rows;
    }
    const rows = Object.keys(m.scores).map((pid) => {
      const sc = m.scores[pid];
      let total = 0, par = 0, played = 0;
      sc.forEach((s, i) => {
        if (s == null) return;
        const { courseId, hole } = m.schedule[i];
        total += s; par += COURSE_MAP[courseId].holes[hole].par; played++;
      });
      const p = this.players.get(pid) || m.names[pid];
      // Beer Mulligans: every 10 beers slammed takes a stroke off (no cap)
      const beers = m.beers?.[pid] || 0, mulligans = mulligansFor(beers);
      total -= mulligans;
      return { id: pid, name: p?.name || 'Player', cosmetics: p?.cosmetics || {}, total, toPar: total - par, played, scores: sc, beers, mulligans, died: !!m.dead?.[pid] };
    });
    rows.sort((a, b) => b.played - a.played || a.total - b.total);
    let rank = 0, prev = null;
    rows.forEach((r, i) => { if (!prev || r.total !== prev.total || r.played !== prev.played) rank = i + 1; r.rank = rank; prev = r; });
    return rows;
  }

  matchSnapshot() {
    const m = this.match;
    if (!m) return null;
    return {
      schedule: m.schedule,
      holeNum: m.holeNum,
      order: m.order,
      balls: m.balls,
      scores: m.scores,
      beers: m.beers || {},
      slapped: m.slapped || null, // cut off from the cart girl this hole
      slapUsed: m.slapUsed || null, // who got slapped this round (she only slaps once a round)
      dead: m.dead || {},
      turn: m.turn,
      turnEndsAt: m.turnEndsAt,
      wind: m.wind,
      par: m.par,
      maxStrokes: m.maxStrokes,
      shotInProgress: m.shotInProgress,
      shotId: m.shotId,
      state: this.state,
      mode: m.mode,
      beer: !!m.beer,
      roam: !!m.roam,
      race: m.race ? { at: m.race.at, seed: m.race.seed, racers: m.race.racers, hold: m.race.hold, results: m.race.results, pos: m.race.pos, maxMs: RACE_MAX_MS } : null,
      ready: m.ready || [],
      party: m.party || null,
      carts: m.carts || {},
      pos: m.pos || {},
      items: this._itemsSnapshot(),
      bets: m.bets?.[m.holeNum] || {},
      dares: Object.fromEntries(Object.entries(m.dares || {}).map(([k, d]) => [k, this._dareOut(d)])),
      daresSent: m.daresSent || {},
      noBeer: m.noBeer || {},
      out: m.out || {},
      betsOpen: !!m.betsOpen,
      betResults: m.betResults || {},
      id: m.id,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cosmetics: p.cosmetics, connected: p.connected, bot: !!p.bot })),
    };
  }

  _sendMatch(event) {
    const snap = this.matchSnapshot();
    if (!snap) return;
    this.broadcast({ t: 'match', match: snap, event });
  }
}

export function sanitizeName(n) {
  const s = String(n || '').replace(/[<>&"'`]/g, '').trim().slice(0, 16);
  return s || 'Golfer';
}

/** Cosmetics are just a small bag of strings; anything else (or anything huge) is ignored. */
export function cleanCosmetics(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  const flat = (o, depth) => {
    const out = {};
    for (const [k, v] of Object.entries(o).slice(0, 24)) {
      if (typeof v === 'string') { if (/^[#\w\-. ]{0,32}$/.test(v)) out[String(k).slice(0, 24)] = v; } // ids and #colors only (these end up in HTML/CSS)
      else if (typeof v === 'number' || typeof v === 'boolean') out[String(k).slice(0, 24)] = v;
      else if (depth && v && typeof v === 'object' && !Array.isArray(v)) out[String(k).slice(0, 24)] = flat(v, depth - 1); // e.g. gear: { beer, cart }
    }
    return out;
  };
  return flat(c, 1);
}

export const MULLIGAN_BEERS = 10;
export const mulligansFor = (beers) => Math.floor((beers || 0) / MULLIGAN_BEERS); // no cap: every 10 beers all game long

export function cleanSettings(s) {
  const out = { ...DEFAULT_SETTINGS };
  // only two ways to play: Beer Golf (golf courses, a beer every hole) and Mini Golf
  if (COURSE_MAP[s.courseId]) out.courseId = s.courseId;
  out.mode = s.mode === 'mini' || out.courseId === 'mini' ? 'mini' : s.mode === 'race' ? 'race' : 'friends';
  if (out.mode === 'mini') out.courseId = 'mini';
  if (['short', 'front', 'full'].includes(s.holes)) out.holes = s.holes;
  if ([0, 30, 45, 60, 90].includes(+s.shotClock)) out.shotClock = +s.shotClock;
  if (typeof s.startHole === 'number') out.startHole = s.startHole;
  out.beer = out.mode !== 'mini';
  out.drinkGames = !!s.drinkGames && out.mode === 'friends';
  return out;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(len = 5) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

installBots(Room);
