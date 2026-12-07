// Drinking games between holes: once everyone's putted out, a beer pong table gets set up on the green (red cups,
// a speaker, party lights, a disco ball) and everyone plays one quick game. Winner gets 5 extra beers for the next hole, everyone else drinks.
//   chug  - mash Space/B to chug your beer first
//   flip  - Flip Cup: hit Space when the needle's in the green, three times
//   pong  - Beer Pong: 6 throws, stop the aim and then the power in the zones
// The server picks the game and the times and settles the winner from everyone's score; this file is the table,
// the camera and the little game itself.
import * as THREE from 'three';
import { glowSprite } from './race.js';
import { metalEnv } from './envmap.js';

const TITLES = { chug: '🍺 Chug Race', flip: '🥤 Flip Cup', pong: '🏓 Beer Pong' };
const HOWTO = {
  chug: 'Mash <kbd>Space</kbd> (or tap) to chug your beer — first one done wins',
  flip: 'Hit <kbd>Space</kbd> when the needle is in the <b>green</b> to flip your cup. Flip 3 to win',
  pong: '6 throws: <kbd>Space</kbd> to lock your <b>aim</b>, <kbd>Space</kbd> again for <b>power</b>. Land it in the zones',
};
const CHUG_TAPS = 65, FLIPS = 3, THROWS = 6;
const WIN_BEERS = 5; // the prize: extra beers in your cooler for the next hole (no cash)
const $ = (id) => document.getElementById(id);

export class Party {
  constructor(game) {
    this.game = game;
    this.s = game.snap.party;
    this.mine = this.s.players.includes(game.myId) && !game.beer?.dead && !game.beer?.died;
    this.prog = {}; // pid -> 0..1 shown on the bars
    this.score = null;
    this.sent = false;
    this.ended = false;
    this.st = { taps: 0, flips: 0, throws: 0, hits: 0, phase: 'aim', lock: 0, aim: 0.5, zone: 0.5, pzone: 0.6 };
    this._build();
    this._ui();
    $('hole-summary')?.classList.add('hidden');
    game.app.audio.cheer?.(0.3);
  }

  // ---------------------------------------------------------------- the table
  _build() {
    const g = this.game, f = g.field;
    const pin = f.pin, tee = f.tee;
    // set up on the green, a few metres short of the cup (toward the tee), across the line of play
    const dx = tee.x - pin.x, dz = tee.z - pin.z, d = Math.hypot(dx, dz) || 1;
    const back = { x: dx / d, z: dz / d };
    const c = { x: pin.x + back.x * 5, z: pin.z + back.z * 5 };
    this.center = new THREE.Vector3(c.x, f.height(c.x, c.z), c.z);
    this.yaw = Math.atan2(back.z, -back.x); // the table's long axis runs across the line of play
    const grp = (this.grp = new THREE.Group());
    grp.position.copy(this.center);
    grp.rotation.y = this.yaw;
    const M = (color, o = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o }); if (m.metalness > 0.3) { m.envMap = metalEnv(); m.envMapIntensity = 0.85; } return m; };
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.95), M('#f4f1ea'));
    top.position.y = 0.76; top.castShadow = top.receiveShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.062, 0.95), M('#d8262c'));
    stripe.position.y = 0.761;
    grp.add(top, stripe);
    const legM = M('#5c5f66', { metalness: 0.6, roughness: 0.4 });
    for (const sx of [-1.15, 1.15]) for (const sz of [-0.4, 0.4]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.74, 6), legM);
      leg.position.set(sx, 0.37, sz); grp.add(leg);
    }
    // red cups: a 3-2-1 triangle at each end
    const cupGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.12, 12, 1, true);
    const cupM = M('#d01f2b', { side: THREE.DoubleSide, roughness: 0.45 });
    const rimM = M('#ffffff');
    const rimGeo = new THREE.TorusGeometry(0.055, 0.007, 4, 12).rotateX(Math.PI / 2);
    const beerGeo = new THREE.CircleGeometry(0.05, 12).rotateX(-Math.PI / 2);
    const beerM = M('#e8a62c', { emissive: '#3a2200' });
    this.cups = { left: [], right: [] };
    for (const [side, sgn] of [['left', -1], ['right', 1]]) {
      const rows = [[0], [-0.06, 0.06], [-0.12, 0, 0.12]];
      rows.forEach((row, ri) => row.forEach((z) => {
        const cup = new THREE.Group();
        const body = new THREE.Mesh(cupGeo, cupM); body.position.y = 0.06;
        const rim = new THREE.Mesh(rimGeo, rimM); rim.position.y = 0.12;
        const beer = new THREE.Mesh(beerGeo, beerM); beer.position.y = 0.1;
        cup.add(body, rim, beer);
        cup.position.set(sgn * (1.05 - ri * 0.105), 0.79, z);
        grp.add(cup);
        this.cups[side].push(cup);
      }));
    }
    // a speaker stack, party lights on poles, a disco ball over the table
    const spk = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.1, 0.45), M('#15161a'));
    box.position.y = 0.55; spk.add(box);
    this.cones = [];
    for (const y of [0.32, 0.8]) {
      const cone = new THREE.Mesh(new THREE.CircleGeometry(0.17, 16), M('#2a2c33', { emissive: '#ff2fd0', emissiveIntensity: 0.4 }));
      cone.position.set(0, y, 0.231); spk.add(cone); this.cones.push(cone);
    }
    spk.position.set(1.9, 0, -0.9); spk.rotation.y = -0.5; grp.add(spk);
    this.lights = [];
    const cols = ['#ff2fd0', '#2fd0ff', '#ffe14d', '#62ff6a'];
    [[-1.9, -1.1], [1.9, 1.1], [-1.9, 1.1], [1.9, -1.4]].forEach(([x, z], i) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6), legM);
      pole.position.set(x, 1.2, z); grp.add(pole);
      const glow = glowSprite(cols[i], 1.3, 0.85); glow.position.set(x, 2.45, z); grp.add(glow);
      this.lights.push(glow);
    });
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), M('#e6e9ef', { metalness: 1, roughness: 0.15, flatShading: true }));
    ball.position.set(0, 2.6, 0); grp.add(ball); this.disco = ball;
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.9, 3), legM); string.position.set(0, 3.15, 0); grp.add(string);
    this.pongBall = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), M('#ffffff'));
    this.pongBall.visible = false;
    grp.add(this.pongBall);
    g.scene.add(grp);
    // spots for the players: the two ends first, then the long sides
    const spots = [[-1.65, 0], [1.65, 0], [-0.6, -0.95], [0.6, 0.95], [0.6, -0.95], [-0.6, 0.95], [-1.65, 0.7], [1.65, -0.7]];
    this.spots = {};
    this.s.players.forEach((pid, i) => {
      const [x, z] = spots[i % spots.length];
      this.spots[pid] = { local: new THREE.Vector3(x, 0, z), side: x < 0 ? 'left' : 'right' };
    });
    this.flying = null;
  }

  _world(local) { return local.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(this.center); }

  // ---------------------------------------------------------------- overlay
  _ui() {
    let el = $('party-ui');
    if (!el) { el = document.createElement('div'); el.id = 'party-ui'; el.className = 'party-ui'; $('hud')?.appendChild(el); }
    this.el = el;
    el.classList.remove('hidden');
    el.onpointerdown = (e) => { e.preventDefault(); this.press(); };
    this._render();
  }

  _render() {
    const g = this.game, s = this.s, now = g.net.serverNow();
    const bars = s.players.map((pid) => `<div class="pt-row ${pid === g.myId ? 'me' : ''}"><span>${escape(g.playerName(pid))}</span><div class="pt-bar"><div style="width:${Math.round((this.prog[pid] || 0) * 100)}%;background:${g.playerColor(pid)}"></div></div></div>`).join('');
    let mid = '';
    if (this.ended) mid = this._resultHtml();
    else if (now < s.at) mid = `<div class="pt-how">${HOWTO[s.game]}</div><div class="pt-count">${Math.ceil((s.at - now) / 1000)}</div>`;
    else if (!this.mine) mid = `<div class="pt-how">You're sitting this one out — watch the table</div>`;
    else if (this.score != null) mid = `<div class="pt-how">Done! Waiting on the others…</div>`;
    else mid = `<div class="pt-how small">${HOWTO[s.game]}</div>${this._meterHtml()}<div class="pt-count small">${Math.max(0, Math.ceil((s.ends - now) / 1000))}s</div>`;
    this.el.innerHTML = `<div class="pt-title">${TITLES[s.game]}</div>${mid}<div class="pt-bars">${bars}</div>`;
  }

  _meterHtml() {
    const st = this.st, s = this.s;
    if (s.game === 'chug') return `<div class="pt-big">🍺 ${st.taps}/${CHUG_TAPS}</div><div class="pt-chug"><div style="width:${Math.min(100, st.taps / CHUG_TAPS * 100)}%"></div></div>`;
    if (s.game === 'flip') {
      const w = this._flipZoneW();
      return `<div class="pt-meter"><div class="pt-zone" style="left:${(st.zone - w / 2) * 100}%;width:${w * 100}%"></div><div class="pt-needle" style="left:${this._needle() * 100}%"></div></div><div class="pt-sub">Flipped ${st.flips}/${FLIPS}${performance.now() < st.lock ? ' — <b>missed!</b>' : ''}</div>`;
    }
    const w = this._pongTol();
    const val = this._needle(), zone = st.phase === 'aim' ? 0.5 : st.pzone;
    return `<div class="pt-sub">${st.phase === 'aim' ? '🎯 Aim' : '💪 Power'} — throw ${Math.min(THROWS, st.throws + 1)}/${THROWS} • ${st.hits} in</div><div class="pt-meter"><div class="pt-zone" style="left:${(zone - w) * 100}%;width:${w * 200}%"></div><div class="pt-needle" style="left:${val * 100}%"></div></div>`;
  }

  _resultHtml() {
    const g = this.game, r = this.s.result || { winners: [], losers: [] };
    const iWon = r.winners.includes(g.myId), iLost = r.losers.includes(g.myId);
    const w = r.winners.map((pid) => escape(g.playerName(pid))).join(' & ');
    return `<div class="pt-res">${w ? `🏆 <b>${w}</b> won!` : 'Nobody won 🙃'}</div><div class="pt-how">${iWon ? `+${WIN_BEERS} beers in your cooler 🍺` : iLost ? 'You lost — drink up 🍺' : ''}</div>`;
  }

  // ---------------------------------------------------------------- the games
  _drunk() { const g = this.game; return Math.min(1, (g.beerLevel?.() || 0) + 0.6 * (g.beer?.wasted() || 0)); }
  _needle() {
    const t = performance.now() / 1000, sp = 0.55 + 0.5 * this._drunk();
    const x = (t * sp + this.s.seed % 7 / 7) % 2;
    return x < 1 ? x : 2 - x;
  }
  _flipZoneW() { return Math.max(0.08, 0.2 - 0.1 * this._drunk()); }
  _pongTol() { return Math.max(0.045, 0.1 - 0.05 * this._drunk()); }

  /** Space / B / a tap on the panel. */
  press() {
    const g = this.game, s = this.s, st = this.st, now = g.net.serverNow();
    if (!this.mine || this.ended || this.score != null || now < s.at || now > s.ends) return;
    if (s.game === 'chug') {
      st.taps++;
      this._prog(st.taps / CHUG_TAPS, st.taps % 4 === 0 ? 'chug' : null);
      if (st.taps >= CHUG_TAPS) this._finish(100 - (now - s.at) / 1000);
    } else if (s.game === 'flip') {
      if (performance.now() < st.lock) return;
      const w = this._flipZoneW();
      if (Math.abs(this._needle() - st.zone) <= w / 2) {
        st.flips++;
        st.zone = 0.2 + Math.random() * 0.6;
        this._flipCup(g.myId);
        this._prog(st.flips / FLIPS, 'flip');
        g.app.audio.click?.();
        if (st.flips >= FLIPS) this._finish(100 - (now - s.at) / 1000);
      } else { st.lock = performance.now() + 650; this._prog(st.flips / FLIPS, 'miss'); }
    } else {
      const tol = this._pongTol();
      if (st.phase === 'aim') { st.aim = this._needle(); st.phase = 'power'; st.pzone = 0.45 + Math.random() * 0.35; }
      else {
        const hit = Math.abs(st.aim - 0.5) <= tol && Math.abs(this._needle() - st.pzone) <= tol;
        st.throws++;
        if (hit) st.hits++;
        st.phase = 'aim';
        this._throw(g.myId, hit);
        this._prog(st.throws / THROWS, hit ? 'hit' : 'miss');
        if (st.throws >= THROWS) this._finish(st.hits * 10 + Math.max(0, (s.ends - now) / 1000) / 100 + 0.01);
      }
    }
    this._render();
  }

  _prog(v, ev) {
    this.prog[this.game.myId] = v;
    this.game.net.send({ t: 'partyProg', v, ev });
  }

  _finish(score) {
    if (this.sent) return;
    this.score = Math.max(0.01, score);
    this.sent = true;
    this.game.net.send({ t: 'partyScore', score: this.score });
  }

  /** A friend's progress (relayed by the server). */
  onProg(m) {
    if (this.ended) return;
    this.prog[m.playerId] = m.v;
    if (m.ev === 'hit' || (m.ev === 'miss' && this.s.game === 'pong')) this._throw(m.playerId, m.ev === 'hit');
    if (m.ev === 'flip') this._flipCup(m.playerId);
    if (m.ev === 'chug') this._chugAnim(m.playerId);
  }

  _chugAnim(pid) { const ch = this.game.chars.get(pid); if (ch && ch.state !== 'drink') ch.setState('drink'); }

  _flipCup(pid) {
    const sp = this.spots[pid];
    if (!sp) return;
    const cups = this.cups[sp.side].filter((c) => c.visible && !c.userData.flipped);
    const cup = cups[cups.length - 1];
    if (!cup) return;
    cup.userData.flipped = true;
    cup.userData.flipT = 0;
  }

  _throw(pid, hit) {
    const sp = this.spots[pid];
    if (!sp) return;
    const target = sp.side === 'left' ? 'right' : 'left';
    const cups = this.cups[target].filter((c) => c.visible);
    const cup = cups[Math.floor(Math.random() * cups.length)];
    const from = sp.local.clone().setY(1.5);
    const to = cup ? cup.position.clone().setY(0.92) : new THREE.Vector3(target === 'left' ? -1.1 : 1.1, 0.8, 0);
    if (!hit) to.add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0, (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.3)));
    this.flying = { from, to, t: 0, hit, cup };
  }

  /** Every frame (after the game's own camera / golfer updates, so the party wins). */
  update(dt) {
    const g = this.game, now = g.net.serverNow(), t = performance.now() / 1000;
    // golfers around the table, facing it
    for (const pid of this.s.players) {
      const ch = g.chars.get(pid), sp = this.spots[pid];
      if (!ch || !sp) continue;
      const w = this._world(sp.local);
      ch.root.position.set(w.x, g.field.height(w.x, w.z), w.z);
      ch.root.rotation.y = Math.atan2(this.center.x - w.x, this.center.z - w.z);
      ch.root.visible = true;
      const won = this.ended && this.s.result?.winners.includes(pid), lost = this.ended && this.s.result?.losers.includes(pid);
      const want = won ? 'celebrate' : lost ? 'drink' : this.s.game === 'chug' && this.prog[pid] > 0 && this.prog[pid] < 1 ? 'drink' : ['dead', 'puke'].includes(ch.state) ? ch.state : 'idle';
      if (ch.state !== want && !(want === 'idle' && ['drink', 'celebrate'].includes(ch.state) && ch.stateT < 1.5)) ch.setState(want);
    }
    // the party: lights bob, the speaker thumps, the disco ball spins
    const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 2 * 2)), 6);
    this.cones.forEach((c) => { c.scale.setScalar(1 + beat * 0.25); c.material.emissiveIntensity = 0.3 + beat * 1.2; });
    this.lights.forEach((l, i) => { l.position.y = 2.45 + Math.sin(t * 3 + i) * 0.12; l.material.opacity = 0.5 + 0.45 * Math.abs(Math.sin(t * 2.3 + i * 1.7)); });
    this.disco.rotation.y += dt * 1.5;
    // cups being flipped / ball in the air
    for (const side of ['left', 'right']) for (const c of this.cups[side]) if (c.userData.flipped && c.userData.flipT < 1) {
      c.userData.flipT = Math.min(1, c.userData.flipT + dt * 3);
      const k = c.userData.flipT;
      c.rotation.x = Math.PI * k; c.position.y = 0.79 + Math.sin(k * Math.PI) * 0.25 + (k >= 1 ? 0.12 : 0);
    }
    if (this.flying) {
      const fl = this.flying;
      fl.t += dt * 1.6;
      const k = Math.min(1, fl.t);
      this.pongBall.visible = true;
      this.pongBall.position.lerpVectors(fl.from, fl.to, k);
      this.pongBall.position.y += Math.sin(k * Math.PI) * 0.7;
      if (k >= 1) {
        this.pongBall.visible = false;
        if (fl.hit && fl.cup) { fl.cup.visible = false; g.particles.emit(this._world(fl.cup.position.clone()), 18, { speed: 1.2, up: 2, colors: ['#e8a62c', '#fff3c4'], life: 0.8, gravity: 6 }); g.app.audio.splash?.(); }
        this.flying = null;
      }
    }
    // camera: a little behind and above the long side of the table
    const side = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const cam = g.app.camera;
    const sway = Math.sin(t * 0.4) * 0.6;
    cam.position.set(this.center.x + side.x * 5.2 + sway, this.center.y + 3.1, this.center.z + side.z * 5.2);
    cam.lookAt(this.center.x, this.center.y + 0.9, this.center.z);
    // out of time without finishing: send what you got
    if (this.mine && !this.sent && now > this.s.ends) {
      const st = this.st, s = this.s;
      this._finish(s.game === 'chug' ? 10 * st.taps / CHUG_TAPS : s.game === 'flip' ? 10 * st.flips / FLIPS : st.hits * 10);
    }
    if (!this._rt || performance.now() - this._rt > 90) { this._rt = performance.now(); this._render(); }
  }

  /** The server settled it. */
  end() {
    const g = this.game, r = g.snap.party?.result;
    if (this.ended || !r) return;
    this.ended = true;
    this.s = g.snap.party;
    if (r.winners.includes(g.myId)) {
      g.beer?.addStock(WIN_BEERS);
      g.bigText('YOU WON 🍻', 'epic', `${TITLES[this.s.game]} • +${WIN_BEERS} beers for the next hole`);
      g.particles.emit(this.center.clone().setY(this.center.y + 1.2), 120, { colors: ['#ff2fd0', '#ffe14d', '#2fd0ff', '#ffffff'], speed: 4, up: 6, life: 2.2, gravity: 4 });
      g.app.audio.fanfare?.(false);
    } else if (r.losers.includes(g.myId)) {
      g.bigText('DRINK! 🍺', 'bad', `You lost ${TITLES[this.s.game]}`);
      g.beer?.penaltyDrink();
    }
    this._render();
  }

  dispose() {
    this.grp.parent?.remove(this.grp);
    this.grp.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    if (this.el) { this.el.classList.add('hidden'); this.el.innerHTML = ''; this.el.onpointerdown = null; }
  }
}

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
