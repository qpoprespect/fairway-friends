// Authoritative room logic: lobby, match flow, turn order, stroke counting and scoring.
// Runs on the Node server for online play, and inside the browser for offline modes (same code).
import { COURSE_MAP, buildSchedule, maxStrokesFor, GOLF_COURSE_IDS } from './courses.js';

export const MAX_PLAYERS = 8;
const HOLE_INTRO_MS = 4200;
const HOLE_END_MS = 7000;
const AFTER_SHOT_MS = 900;
const QUICK_AUTOSTART_MS = 20000;

export const DEFAULT_SETTINGS = { mode: 'friends', courseId: 'country', holes: 'front', shotClock: 60, beer: false };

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
    this.send = send;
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
    const h = setTimeout(() => { this.timers.delete(h); if (!this.destroyed) fn(); }, ms);
    this.timers.add(h);
    return h;
  }
  _clearTimers() { for (const h of this.timers) clearTimeout(h); this.timers.clear(); }
  destroy() { this.destroyed = true; this._clearTimers(); }

  broadcast(msg, exceptId = null) {
    for (const p of this.players.values()) if (p.connected && p.id !== exceptId) this.send(p.id, msg);
  }

  get connectedCount() { let n = 0; for (const p of this.players.values()) if (p.connected) n++; return n; }

  lobbySnapshot() {
    return {
      code: this.code,
      isPublic: this.isPublic,
      hostId: this.hostId,
      state: this.state,
      settings: this.settings,
      autoStartAt: this.autoStartAt,
      maxPlayers: MAX_PLAYERS,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cosmetics: p.cosmetics, connected: p.connected })),
    };
  }

  sendLobby() { this.broadcast({ t: 'room', room: this.lobbySnapshot() }); }

  // ---------------------------------------------------------------- membership
  addPlayer(id, name, cosmetics) {
    if (this.players.size >= MAX_PLAYERS) return 'Lobby is full (8 players max).';
    if (this.state !== 'lobby') return 'That match has already started.';
    this.players.set(id, { id, name: sanitizeName(name), cosmetics: cosmetics || {}, connected: true, joinedAt: idCounter++ });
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
      const next = [...this.players.values()].filter((q) => q.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      this.hostId = next ? next.id : null;
    }
    if (this.match) {
      this.match.order = this.match.order.filter((x) => x !== id);
      delete this.match.balls[id];
      if (this.match.turn === id && !this.match.shotInProgress) this._nextTurn();
      else if (this.match.order.length === 0) this.state = 'lobby';
    }
    this._updateAutoStart();
    this.broadcast({ t: 'chat', system: true, text: `${p.name} left` });
    this.sendLobby();
    if (this.match) this._sendMatch({ type: 'playerLeft', playerId: id });
  }

  setConnected(id, connected) {
    const p = this.players.get(id);
    if (!p) return;
    p.connected = connected;
    if (!connected && this.state === 'lobby') { this.removePlayer(id); return; }
    if (!connected && this.hostId === id) {
      const next = [...this.players.values()].filter((q) => q.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0];
      if (next) this.hostId = next.id;
    }
    this.sendLobby();
    if (this.match && this.state === 'playing') {
      this.broadcast({ t: 'chat', system: true, text: `${p.name} ${connected ? 'reconnected' : 'disconnected'}` });
      if (connected) this.send(id, { t: 'match', match: this.matchSnapshot(), event: { type: 'resync' } });
      if (!connected && this.match.turn === id && !this.match.shotInProgress) this._nextTurn();
      else if (connected && !this.match.turn && !this.match.shotInProgress) this._nextTurn();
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
        this.sendLobby();
        break;
      case 'profile':
        p.name = sanitizeName(msg.name || p.name);
        p.cosmetics = msg.cosmetics || p.cosmetics;
        this.sendLobby();
        if (this.match) this._sendMatch({ type: 'profile' });
        break;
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
    const schedule = buildSchedule(settings);
    const order = [...this.players.values()].filter((p) => p.connected).sort((a, b) => a.joinedAt - b.joinedAt).map((p) => p.id);
    this.state = 'playing';
    this.match = {
      schedule,
      holeNum: -1,
      order,
      balls: {},
      scores: Object.fromEntries(order.map((pid) => [pid, schedule.map(() => null)])),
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
    if (course.kind === 'mini') m.wind = { x: 0, z: 0 };
    else {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() < 0.15 ? 0 : 1 + Math.random() * (course.style === 'island' || course.style === 'mountain' ? 7 : 5);
      m.wind = { x: Math.round(Math.sin(a) * s * 10) / 10, z: Math.round(Math.cos(a) * s * 10) / 10 };
    }
    m.par = def.par;
    m.maxStrokes = maxStrokesFor(def.par, m.mode);
    m.turn = null;
    m.shotInProgress = false;
    this.state = 'playing';
    this._sendMatch({ type: 'holeStart', holeNum: n });
    this._timeout(() => this._nextTurn(), HOLE_INTRO_MS);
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
    // Everyone tees off in honor order; afterwards farthest from the hole plays.
    let next = connected.find((pid) => m.balls[pid].strokes === 0 && !m.balls[pid].pos);
    if (!next) next = connected.slice().sort((a, b) => this._distToPin(b) - this._distToPin(a))[0];
    m.turn = next;
    m.shotId++;
    const clock = this.settings.mode === 'practice' ? 0 : +this.settings.shotClock || 0;
    m.turnEndsAt = clock ? this.now() + clock * 1000 : null;
    const shotId = m.shotId;
    if (clock) this._timeout(() => this._onTimeout(next, shotId), clock * 1000 + 500);
    this._sendMatch({ type: 'turn', playerId: next });
  }

  _onTimeout(pid, shotId) {
    const m = this.match;
    if (!m || m.turn !== pid || m.shotId !== shotId || m.shotInProgress) return;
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
    const duration = Math.min(40, Math.max(0.5, (shot.frames.length / 3) / 30)) + (shot.windup || 0.35);
    this.broadcast({ t: 'shot', playerId: id, shot }, id);
    const shotId = m.shotId;
    this._timeout(() => {
      if (!this.match || m.shotId !== shotId) return;
      const b = m.balls[id];
      if (!b) { this._nextTurn(); return; }
      b.strokes += 1;
      const f = shot.final;
      let penalty = null;
      if (f.penalty === 'water' || f.penalty === 'ob') {
        penalty = f.penalty;
        b.strokes += 1; // stroke-and-distance penalty
        // ball returns to where it was played from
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
      this._checkMax(id);
      const rel = b.strokes - m.par;
      this._sendMatch({ type: 'shotResult', playerId: id, penalty, holed: b.holed, strokes: b.strokes, rel, pickedUp: b.done && !b.holed });
      this._timeout(() => this._nextTurn(), AFTER_SHOT_MS + (b.holed ? 2200 : 0));
    }, duration * 1000 + 700);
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
    this.state = 'holeEnd';
    this._sendMatch({ type: 'holeEnd', holeNum: m.holeNum });
    this._timeout(() => {
      if (m.holeNum + 1 < m.schedule.length && m.order.length) this._startHole(m.holeNum + 1);
      else this._endMatch();
    }, HOLE_END_MS);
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
    const rows = Object.keys(m.scores).map((pid) => {
      const sc = m.scores[pid];
      let total = 0, par = 0, played = 0;
      sc.forEach((s, i) => {
        if (s == null) return;
        const { courseId, hole } = m.schedule[i];
        total += s; par += COURSE_MAP[courseId].holes[hole].par; played++;
      });
      const p = this.players.get(pid) || m.names[pid];
      return { id: pid, name: p?.name || 'Player', cosmetics: p?.cosmetics || {}, total, toPar: total - par, played, scores: sc };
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
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, cosmetics: p.cosmetics, connected: p.connected })),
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

export function cleanSettings(s) {
  const out = { ...DEFAULT_SETTINGS };
  if (['friends', 'quick', 'tournament', 'practice', 'mini'].includes(s.mode)) out.mode = s.mode;
  if (COURSE_MAP[s.courseId]) out.courseId = s.courseId;
  if (['short', 'front', 'full'].includes(s.holes)) out.holes = s.holes;
  if ([0, 30, 45, 60, 90].includes(+s.shotClock)) out.shotClock = +s.shotClock;
  if (typeof s.startHole === 'number') out.startHole = s.startHole;
  out.beer = s.beer === true;
  return out;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(len = 5) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}
