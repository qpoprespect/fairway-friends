// Networking: NetClient talks to the Node server over WebSockets; LocalClient runs the very same
// authoritative Room logic inside the browser for offline modes (practice, solo tournament, solo mini golf).
import { Room } from '/shared/room.js';

class Emitter {
  constructor() { this.handlers = {}; }
  on(type, fn) { (this.handlers[type] ||= new Set()).add(fn); return () => this.handlers[type].delete(fn); }
  emit(type, data) { for (const fn of this.handlers[type] || []) { try { fn(data); } catch (e) { console.error(e); } } for (const fn of this.handlers['*'] || []) fn(data); }
}

// not worth sending late after a reconnect / only the newest one matters
const SKIP_OFFLINE = new Set(['aim', 'ping', 'emote', 'grab']);
const LATEST_ONLY = new Set(['move', 'raceMove']);

export class NetClient extends Emitter {
  constructor() {
    super();
    this.ws = null;
    this.playerId = null;
    this.token = sessionStorage.getItem('ff.token') || null;
    this.offset = 0;
    this.status = 'offline';
    this.wantOpen = false;
    this.profile = null;
    this.online = true;
    this.queue = [];
  }

  serverNow() { return Date.now() + this.offset; }

  connect(profile) {
    this.profile = profile;
    this.wantOpen = true;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return this.ready || Promise.resolve();
    this.ready = new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      let ws;
      try { ws = new WebSocket(window.bbDesktop?.server || `${proto}//${location.host}`); /* the desktop app plays online via the shared server */ } catch (e) { reject(e); return; }
      this.ws = ws;
      this._setStatus('connecting');
      let settled = false;
      const to = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Could not reach the game server.')); try { ws.close(); } catch {} } }, 7000);
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'hello', name: profile.name, cosmetics: profile.cosmetics, token: this.token }));
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === 'welcome') {
          this.playerId = msg.playerId;
          this.token = msg.token;
          sessionStorage.setItem('ff.token', msg.token);
          this.offset = msg.serverTime - Date.now();
          this._setStatus('online');
          this._syncClock();
          for (const m of this.queue.splice(0)) this.send(m);
          if (!settled) { settled = true; clearTimeout(to); resolve(); }
        }
        if (msg.t === 'pong') {
          const now = Date.now();
          const rtt = now - msg.c;
          this.rtt = rtt;
          if (!this.bestRtt || rtt <= this.bestRtt) { this.bestRtt = rtt; this.offset = msg.s + rtt / 2 - now; }
          return;
        }
        this.emit(msg.t, msg);
      };
      ws.onclose = () => {
        clearTimeout(to);
        if (!settled) { settled = true; reject(new Error('Could not reach the game server.')); }
        this._setStatus('offline');
        if (this.wantOpen) setTimeout(() => { if (this.wantOpen) this.connect(this.profile).catch(() => {}); }, 2000);
      };
      ws.onerror = () => {};
    });
    return this.ready;
  }

  _syncClock() {
    this.bestRtt = null;
    for (let i = 0; i < 4; i++) setTimeout(() => this.send({ t: 'ping', c: Date.now() }), i * 300);
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.send({ t: 'ping', c: Date.now() }), 8000);
  }

  _setStatus(s) { this.status = s; this.emit('status', s); }

  send(msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
    else if (!SKIP_OFFLINE.has(msg.t)) {
      // while the connection is down: positions only need the latest one (not a replay of the whole outage)
      if (LATEST_ONLY.has(msg.t)) this.queue = this.queue.filter((q) => q.t !== msg.t);
      this.queue.push(msg);
      if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
    }
  }

  disconnect() {
    this.wantOpen = false;
    clearInterval(this.pingTimer);
    try { this.ws?.close(); } catch {}
  }
}

export class LocalClient extends Emitter {
  constructor(profile) {
    super();
    this.online = false;
    this.playerId = 'local-1';
    this.status = 'online';
    this.room = new Room({
      code: 'SOLO',
      send: (pid, msg) => setTimeout(() => this.emit(msg.t, JSON.parse(JSON.stringify(msg))), 0),
    });
    this.profile = profile;
  }
  serverNow() { return Date.now(); }
  connect() { return Promise.resolve(); }
  send(msg) {
    switch (msg.t) {
      case 'create':
        this.room.settings = { ...this.room.settings, ...msg.settings };
        this.room.addPlayer(this.playerId, this.profile.name, this.profile.cosmetics);
        for (let i = 0; i < Math.min(3, +msg.settings?.bots || 0); i++) this.room.addBot(this.playerId); // 🤖 solo with bots
        break;
      case 'leave':
        this.room.destroy();
        break;
      case 'profile':
        this.room.handle(this.playerId, msg);
        break;
      default:
        this.room.handle(this.playerId, msg);
    }
  }
  disconnect() { this.room.destroy(); }
}
