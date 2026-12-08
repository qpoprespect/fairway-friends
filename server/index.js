// Bogeys & Brews game server: serves the web client and hosts multiplayer rooms over WebSockets.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room, makeCode, sanitizeName, cleanSettings, cleanCosmetics } from '../shared/room.js';
import { GOLF_COURSE_IDS } from '../shared/courses.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.PORT || 3000;

const STATIC = [
  ['/vendor/three/', path.join(ROOT, 'node_modules/three/build/')],
  ['/vendor/three-addons/', path.join(ROOT, 'node_modules/three/examples/jsm/')],
  ['/shared/', path.join(ROOT, 'shared/')],
  ['/', path.join(ROOT, 'public/')],
];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent((req.url || '/').split('?')[0]); } catch { res.writeHead(400); res.end('Bad request'); return; } // a malformed %-escape used to crash the server
  if (url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, rooms: rooms.size, players: clients.size })); return; }
  for (const [prefix, dir] of STATIC) {
    if (!url.startsWith(prefix)) continue;
    let rel = url.slice(prefix.length) || 'index.html';
    const file = path.resolve(dir, rel);
    if (!file.startsWith(dir)) break;
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': prefix.startsWith('/vendor') ? 'public, max-age=86400' : 'no-cache' });
      fs.createReadStream(file).pipe(res);
    });
    return;
  }
  res.writeHead(404); res.end('Not found');
});

// ------------------------------------------------------------------ 🍺 most beers in one round
// Every player's best lives in their own profile and is re-sent each time they connect, so the board
// fills back up even when the host wipes this file (free hosting restarts on a clean disk).
const LEADERS_FILE = path.join(ROOT, 'data', 'leaders.json');
const MAX_ROUND_BEERS = 99;
const leaders = new Map(); // player id (or, for old entries, 'name:' + lower-cased name) -> { key, name, n, at }
const nameKey = (name) => 'name:' + name.toLowerCase();
try { for (const e of JSON.parse(fs.readFileSync(LEADERS_FILE, 'utf8'))) if (e?.name && e.n > 0) { e.key ||= nameKey(e.name); leaders.set(e.key, e); } } catch {}
const topLeaders = () => [...leaders.values()].sort((a, b) => b.n - a.n || a.at - b.at).slice(0, 10).map(({ name, n }) => ({ name, n }));
let leadersSave = null;
/** A player's best round. `uid` is a random id kept in their profile, so renaming moves their entry instead of adding a second one. */
function recordBeers(name, n, uid) {
  n = Math.floor(Number(n));
  if (!(n > 0) || n > MAX_ROUND_BEERS || name === 'Golfer') return;
  const key = typeof uid === 'string' && /^[a-z0-9]{8,32}$/.test(uid) ? 'id:' + uid : nameKey(name);
  const cur = leaders.get(key);
  if (cur && cur.n >= n && cur.name === name) return;
  const before = JSON.stringify(topLeaders());
  leaders.set(key, { key, name, n: Math.max(n, cur?.n || 0), at: cur && cur.n >= n ? cur.at : Date.now() });
  // an entry from before players had ids, under this same name and no better: it's theirs, so drop the copy
  const old = leaders.get(nameKey(name));
  if (key !== nameKey(name) && old && old.n <= n) leaders.delete(nameKey(name));
  // keep the file small: only the best 200 are worth remembering
  if (leaders.size > 200) for (const e of [...leaders.values()].sort((a, b) => a.n - b.n).slice(0, leaders.size - 200)) leaders.delete(e.key);
  clearTimeout(leadersSave);
  leadersSave = setTimeout(() => fs.mkdir(path.dirname(LEADERS_FILE), { recursive: true }, () => fs.writeFile(LEADERS_FILE, JSON.stringify([...leaders.values()]), () => {})), 2000);
  const list = topLeaders();
  if (JSON.stringify(list) !== before) for (const pid of clients.keys()) send(pid, { t: 'leaders', list });
}

// ------------------------------------------------------------------ rooms & clients
const rooms = new Map(); // code -> Room
const clients = new Map(); // playerId -> { ws, token, name, cosmetics, roomCode, dropTimer }
const tokens = new Map(); // token -> playerId

function send(playerId, msg) {
  const c = clients.get(playerId);
  if (c && c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(msg));
}

function createRoom(isPublic, settings) {
  let code;
  do code = makeCode(); while (rooms.has(code));
  const room = new Room({ code, isPublic, send, settings: cleanSettings(settings || {}) });
  rooms.set(code, room);
  return room;
}

function leaveRoom(pid) {
  const c = clients.get(pid);
  if (!c || !c.roomCode) return;
  const room = rooms.get(c.roomCode);
  c.roomCode = null;
  if (!room) return;
  room.removePlayer(pid);
  if (room.humanCount === 0) { room.destroy(); rooms.delete(room.code); } // (bots don't keep a room alive)
}

function joinRoom(pid, room) {
  const c = clients.get(pid);
  if (c.roomCode) leaveRoom(pid);
  const err = room.addPlayer(pid, c.name, c.cosmetics);
  if (err) { send(pid, { t: 'error', message: err }); if (room.humanCount === 0) { room.destroy(); rooms.delete(room.code); } return false; }
  c.roomCode = room.code;
  return true;
}

const wss = new WebSocketServer({ server, maxPayload: 512 * 1024 });

wss.on('connection', (ws) => {
  let pid = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', c: msg.c, s: Date.now() })); return; }

    if (msg.t === 'hello') {
      // resume an existing identity (reconnect) if the token is known
      const known = msg.token && tokens.get(msg.token);
      if (known && clients.has(known)) {
        pid = known;
        const c = clients.get(pid);
        if (c.ws && c.ws !== ws) try { c.ws.close(); } catch {}
        c.ws = ws;
        clearTimeout(c.dropTimer);
        c.name = sanitizeName(msg.name || c.name);
        c.cosmetics = cleanCosmetics(msg.cosmetics) || c.cosmetics;
        // only 'resumed' when they're really still in their room (a refresh in the lobby drops you from it)
        const room = c.roomCode && rooms.get(c.roomCode);
        const inRoom = !!(room && room.players.has(pid));
        if (!inRoom) c.roomCode = null;
        ws.send(JSON.stringify({ t: 'welcome', playerId: pid, token: c.token, serverTime: Date.now(), resumed: inRoom }));
        ws.send(JSON.stringify({ t: 'leaders', list: topLeaders() }));
        if (inRoom) {
          room.setConnected(pid, true);
          send(pid, { t: 'room', room: room.lobbySnapshot() });
        }
        return;
      }
      pid = 'p' + crypto.randomBytes(5).toString('hex');
      const token = crypto.randomBytes(16).toString('hex');
      clients.set(pid, { ws, token, name: sanitizeName(msg.name), cosmetics: cleanCosmetics(msg.cosmetics) || {}, roomCode: null, dropTimer: null });
      tokens.set(token, pid);
      ws.send(JSON.stringify({ t: 'welcome', playerId: pid, token, serverTime: Date.now() }));
      ws.send(JSON.stringify({ t: 'leaders', list: topLeaders() }));
      return;
    }
    if (!pid) return;
    const c = clients.get(pid);
    if (!c) return;

    switch (msg.t) {
      case 'create': {
        const room = createRoom(false, msg.settings);
        joinRoom(pid, room);
        break;
      }
      case 'join': {
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        const room = rooms.get(code);
        if (!room) { send(pid, { t: 'error', message: `No lobby found with code ${code || '(empty)'}.` }); break; }
        if (c.roomCode === code) { send(pid, { t: 'room', room: room.lobbySnapshot() }); break; }
        joinRoom(pid, room);
        break;
      }
      case 'quick': {
        let room = [...rooms.values()].find((r) => r.isPublic && r.state === 'lobby' && r.players.size < 8);
        if (!room) room = createRoom(true, { mode: 'quick', courseId: GOLF_COURSE_IDS[Math.floor(Math.random() * GOLF_COURSE_IDS.length)], holes: 'short', shotClock: 45 });
        joinRoom(pid, room);
        break;
      }
      case 'beerBest':
        recordBeers(c.name, msg.n, msg.uid);
        send(pid, { t: 'leaders', list: topLeaders() });
        break;
      case 'leave':
        leaveRoom(pid);
        send(pid, { t: 'left' });
        break;
      case 'profile':
        c.name = sanitizeName(msg.name || c.name);
        c.cosmetics = cleanCosmetics(msg.cosmetics) || c.cosmetics;
        if (c.roomCode) try { rooms.get(c.roomCode)?.handle(pid, msg); } catch (e) { console.error('room error', e); }
        break;
      default: {
        const room = c.roomCode && rooms.get(c.roomCode);
        if (room) {
          try { room.handle(pid, msg); } catch (e) { console.error('room error', e); }
        }
      }
    }
  });

  ws.on('close', () => {
    if (!pid) return;
    const c = clients.get(pid);
    if (!c || c.ws !== ws) return;
    c.ws = null;
    const room = c.roomCode && rooms.get(c.roomCode);
    if (room) room.setConnected(pid, false);
    // keep identity around for reconnects
    c.dropTimer = setTimeout(() => {
      leaveRoom(pid);
      clients.delete(pid);
      tokens.delete(c.token);
    }, room && room.state !== 'lobby' ? 120000 : 15000);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 10000);

server.listen(PORT, () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log('\n  ⛳  Bogeys & Brews server running');
  console.log(`     Local:    http://localhost:${PORT}`);
  for (const ip of ips) console.log(`     Network:  http://${ip}:${PORT}   (share with friends on your network)`);
  console.log('\n  To play over the internet, expose this port (port-forward, or a tunnel such as `cloudflared tunnel --url http://localhost:' + PORT + '`) or deploy to any Node host.\n');
});
