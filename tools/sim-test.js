// End-to-end multiplayer test: two bot clients play a full match through the real server.
// Usage: node tools/sim-test.js [courseId] [holes]   (server must be running on PORT or 3000)
import WebSocket from 'ws';
import { getField } from '../shared/field.js';
import { simulateShot } from '../shared/physics.js';

const URL = process.env.URL || `ws://localhost:${process.env.PORT || 3000}`;
const courseId = process.argv[2] || 'mini';
const holes = process.argv[3] || 'short';

function bot(name) {
  const ws = new WebSocket(URL);
  const b = { ws, name, id: null, msgs: [], on: {} };
  b.send = (m) => ws.send(JSON.stringify(m));
  ws.on('open', () => b.send({ t: 'hello', name, cosmetics: { character: 'robot' } }));
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'welcome') b.id = m.playerId; (b.on[m.t] || (() => {}))(m); b.msgs.push(m); });
  return b;
}

function chooseShot(field, pos, wind) {
  const dist = Math.hypot(field.pin.x - pos[0], field.pin.z - pos[2]);
  const surf = field.surface(pos[0], pos[2]);
  const clubs = field.kind === 'mini' || surf === 'green' ? ['putter'] : dist > 190 ? ['driver', 'iron'] : dist > 110 ? ['iron', 'wedge'] : dist > 25 ? ['wedge'] : ['wedge', 'putter'];
  let best = null;
  const t = field.aimTarget(pos[0], pos[2], 230);
  const baseYaw = Math.atan2(t.x - pos[0], t.z - pos[2]);
  for (const club of clubs) for (let p = 0.12; p <= 1.001; p += 0.08) for (const dy of [0, -0.06, 0.06]) {
    const r = simulateShot(field, { start: pos, yaw: baseYaw + dy, club, power: p, wind, t0: Date.now() / 1000, seed: 1 });
    const f = r.final;
    let score = f.holed ? -1000 : Math.hypot(f.pos[0] - field.pin.x, f.pos[2] - field.pin.z) + (f.penalty ? 400 : 0);
    if (!best || score < best.score) best = { score, club, power: p, yaw: baseYaw + dy, r };
  }
  return best;
}

const A = bot('Alice'), B = bot('Bob');
const start = Date.now();
let shots = 0;
await new Promise((r) => setTimeout(r, 500));
A.send({ t: 'create', settings: { courseId, holes, shotClock: 0, mode: courseId === 'mini' ? 'mini' : 'friends' } });
await new Promise((res) => (A.on.room = (m) => { if (m.room.code) { A.code = m.room.code; res(); } }));
console.log('Lobby created', A.code);
B.send({ t: 'join', code: A.code });
await new Promise((res) => (B.on.room = (m) => { if (m.room.players.length === 2) res(); }));
console.log('Bob joined; players:', 2);
A.send({ t: 'start' });

const done = new Promise((resolve) => {
  for (const bt of [A, B]) {
    bt.on.match = (m) => {
      const ev = m.event;
      if (ev.type === 'holeStart' && bt === A) console.log(`-- Hole ${m.match.holeNum + 1} (${m.match.schedule[m.match.holeNum].courseId}) par ${m.match.par}`);
      if (ev.type === 'shotResult' && bt === A) console.log(`   ${ev.playerId === A.id ? 'Alice' : 'Bob'} strokes=${ev.strokes} holed=${ev.holed} penalty=${ev.penalty}`);
      if (ev.type === 'holeEnd' && bt === A) console.log('   hole scores', JSON.stringify(Object.values(m.match.scores).map((s) => s[m.match.holeNum])));
      if (ev.type === 'matchEnd') { if (bt === A) { console.log('MATCH END', ev.standings.map((s) => `${s.name}:${s.total}(${s.toPar})`).join(' ')); resolve(ev); } return; }
      if (ev.type === 'raceStart') {
        if (bt === A) console.log('-- race home!');
        setTimeout(() => bt.send({ t: 'race', ...(bt === A ? { time: 41.5 } : { crash: true }) }), 300);
      }
      if (ev.type === 'raceEnd' && bt === A) console.log('   race', ev.results.map((r) => `${r.name}:${r.time ?? (r.crash ? 'crash' : 'dnf')}`).join(' '));
      // golf holes: walk to the ball (bots just declare they're there)
      const mb = m.match.balls?.[bt.id];
      if (m.match.roam && m.match.state === 'playing' && mb && mb.pos && !mb.done && m.match.turn !== bt.id && !m.match.ready.includes(bt.id) && bt.readyFor !== m.match.holeNum + ":" + mb.strokes) {
        bt.readyFor = m.match.holeNum + ":" + mb.strokes;
        setTimeout(() => bt.send({ t: 'atBall' }), bt === A ? 200 : 400);
      }
      if (ev.type === 'turn' && ev.playerId === bt.id) {
        const sch = m.match.schedule[m.match.holeNum];
        const field = getField(sch.courseId, sch.hole);
        const b = m.match.balls[bt.id];
        const pos = b.pos || [field.tee.x, field.tee.y, field.tee.z];
        const s = chooseShot(field, pos, m.match.wind);
        shots++;
        bt.send({ t: 'shot', shot: { frames: s.r.frames, events: s.r.events, final: s.r.final, club: s.club, power: s.power, yaw: s.yaw, spin: 0, t0: 0, windup: 0.35 } });
      }
    };
  }
});
const timeout = setTimeout(() => { console.error('TIMEOUT'); process.exit(1); }, 15 * 60 * 1000);
await done;
clearTimeout(timeout);
console.log(`OK: ${shots} shots in ${((Date.now() - start) / 1000).toFixed(0)}s`);
process.exit(0);
