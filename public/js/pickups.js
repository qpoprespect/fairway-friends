// Orbital Strike: on about 1 in 10 golf holes one drops somewhere on the course. Grab it (drive / walk through it)
// and press R to call a beam down from orbit on the nearest buddy: a red ring follows them, locks on, then BOOM
// (they can dodge by getting out of the ring in time). The server decides who grabbed it first and stamps the
// strike's time; the victim's own screen locks the spot and decides the hit.
import * as THREE from 'three';
import { mulberry32 } from '/shared/noise.js';

const MAX_SPAWNS = 1; // one orbital strike per hole at most
const KINDS = {
  strike: { icon: '🛰️', color: '#b04cff', glow: '#d79bff' },
};
const DRY = new Set(['fairway', 'rough']);
// orbital strike: ring follows the victim, then locks, then the beam lands
const STRIKE_TRACK = 1.6, STRIKE_LAND = 2.2, STRIKE_R = 3.2, STRIKE_SHOW = 1.0;

/** Where this hole's orbital strike lands: same seed + same hole = same spot on every screen. */
export function layoutPickups(field, seed) {
  const r = mulberry32(seed >>> 0);
  const L = field.length || 0;
  if (L < 60) return [];
  const half = (field.fwHalf || 0) + 10;
  for (let tries = 0; tries < 60; tries++) {
    const p = field.pointAt(L * (0.3 + r() * 0.45));
    const lat = (r() * 2 - 1) * half;
    const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
    if (!DRY.has(field.surface(x, z))) continue;
    return [{ id: 's0', kind: 'strike', x, z }];
  }
  return [];
}

export class Pickups {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.items = []; // spawns: { id, kind, x, z, until }
    this.shots = new Map(); // weapons in flight: id -> shot
    this.pending = {}; // id -> time I asked for it (don't spam)
    this.slot = null; // 'strike' | null
    this.seed = null;
    this.field = null;
    this.t = 0;
    this._build();
    const net = game.net;
    this.unsubs = [
      net.on('grab', (m) => this.onGrab(m)),
      net.on('fire', (m) => this.onFire(m)),
      net.on('boom', (m) => this.onBoom(m)),
      net.on('match', (m) => { if (m.event?.type === 'resync') this._apply(m.match?.items, true); }),
    ];
    this.onKey = (e) => {
      if (e.code !== 'KeyR' || e.repeat || e.target?.tagName === 'INPUT') return;
      this.useItem();
    };
    window.addEventListener('keydown', this.onKey);
  }

  _build() {
    const std = (c, ei = 0.55) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: ei, roughness: 0.4, metalness: 0.2 });
    const geos = { strike: new THREE.IcosahedronGeometry(0.42, 0) };
    this.meshes = {};
    for (const k of Object.keys(KINDS)) {
      const m = new THREE.InstancedMesh(geos[k], std(KINDS[k].color), MAX_SPAWNS);
      m.count = 0; m.frustumCulled = false; m.castShadow = false;
      this.scene.add(m);
      this.meshes[k] = m;
    }
    // soft glow bubble around each floating pickup (additive, per-instance colour)
    const glow = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glow = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.15, 1), glow, MAX_SPAWNS);
    this.glow.count = 0; this.glow.frustumCulled = false;
    this.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPAWNS * 3), 3);
    this.scene.add(this.glow);
    // faint light beam straight up, so you can spot them from across the fairway
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.45, 9, 6, 1, true);
    beamGeo.translate(0, 4.5, 0);
    this.beam = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), MAX_SPAWNS);
    this.beam.count = 0; this.beam.frustumCulled = false;
    this.beam.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPAWNS * 3), 3);
    this.scene.add(this.beam);
    // strike visuals: shared geometry, a small pool created on first use
    this.wGeo = { ring: new THREE.RingGeometry(STRIKE_R - 0.45, STRIKE_R, 32), core: new THREE.CircleGeometry(STRIKE_R, 24), beam: new THREE.CylinderGeometry(STRIKE_R * 0.75, STRIKE_R, 80, 16, 1, true) };
    this.wGeo.ring.rotateX(-Math.PI / 2); this.wGeo.core.rotateX(-Math.PI / 2); this.wGeo.beam.translate(0, 40, 0);
    const add = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.strikePool = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._add = add;
    // HUD: item slot + hint, next to the beer button
    const box = document.querySelector('#hud .hud-beerbox');
    this.hud = document.createElement('div');
    this.hud.id = 'hud-items';
    this.hud.style.cssText = 'display:none;font:600 14px Fredoka,Nunito,sans-serif;color:#fff;background:rgba(10,20,30,0.72);border:1px solid rgba(255,255,255,0.25);border-radius:12px;padding:5px 12px;pointer-events:none;text-shadow:0 1px 2px #000';
    box?.appendChild(this.hud);
  }

  _strikeMesh() {
    let s = this.strikePool.find((q) => !q.ring.visible && !q.beam.visible);
    if (!s) {
      const flat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, side: THREE.DoubleSide });
      s = { ring: new THREE.Mesh(this.wGeo.ring, flat('#ff1a1a', 0.9)), core: new THREE.Mesh(this.wGeo.core, flat('#ff1a1a', 0.22)), beam: new THREE.Mesh(this.wGeo.beam, this._add('#ff2a1a', 0.7)) };
      s.ring.add(s.core);
      s.beam.visible = false;
      this.scene.add(s.ring, s.beam);
      this.strikePool.push(s);
    }
    s.ring.visible = true;
    return s;
  }

  // ---------------------------------------------------------------- state
  _active() {
    const g = this.game, s = g.snap;
    return !!(s && s.items && s.state === 'playing' && g.roam?.enabled() && g.roam.teeDone() && !g.race);
  }

  /** Load the layout / taken state from a snapshot's items. */
  _apply(items, force) {
    const g = this.game;
    if (!items || !g.field) return;
    if (items.seed !== this.seed || g.field !== this.field) {
      this.seed = items.seed; this.field = g.field;
      this.items = layoutPickups(g.field, items.seed);
      this.slot = null; this.pending = {};
      this._clearShots();
      force = true;
    }
    if (!force) return;
    const now = performance.now();
    for (const it of this.items) it.until = now + (items.taken?.[it.id] || 0);
  }

  _clearShots() {
    this.shots.clear();
    for (const s of this.strikePool) { s.ring.visible = false; s.beam.visible = false; }
  }

  onGrab(m) {
    const g = this.game, now = performance.now();
    delete this.pending[m.id];
    const it = this.items.find((q) => q.id === m.id);
    if (!it) return;
    it.until = now + (m.ms || 25000);
    if (this.field) {
      const c = KINDS[it.kind];
      g.particles.emit(new THREE.Vector3(it.x, this.field.height(it.x, it.z) + 1, it.z), 18, { speed: 2.5, up: 3, colors: [c.color, c.glow, '#ffffff'], life: 0.8 });
    }
    if (m.playerId !== g.myId) return;
    const audio = g.app.audio;
    if (it.kind === 'strike') { this.slot = 'strike'; g.flash('🛰️ ORBITAL STRIKE! Press R to call it in on your buddy', 'good'); audio.clubSwitch?.(); }
  }

  /** R: use whatever you're holding. */
  useItem() {
    const g = this.game;
    if (!this.slot || !this._active() || !g.roam.meRoaming()) return;
    const p = g.roam.myPos();
    if (!p) return;
    if (this.slot === 'strike') {
      const target = this._nearestVictim(p);
      if (!target) { g.flash('🛰️ Nobody out on the course to strike', 'bad'); return; }
      this.slot = null;
      g.net.send({ t: 'fire', kind: 'strike', target });
      g.flash(`🛰️ Orbital strike on ${g.playerName(target)}!`, 'good');
    }
  }

  _nearestVictim(p) {
    const r = this.game.roam;
    let best = null, bd = Infinity;
    for (const [pid, q] of Object.entries(r.pos)) {
      if (pid === this.game.myId || !r.roaming(pid)) continue;
      const d = Math.hypot(q.rx - p.x, q.rz - p.z);
      if (d < bd) { bd = d; best = pid; }
    }
    return best;
  }

  /** The server says someone fired (shared time `at`): fly it here too. */
  onFire(m) {
    if (!this.field || this.shots.has(m.id)) return;
    const g = this.game;
    if (m.kind === 'strike') {
      const vis = this._strikeMesh();
      this.shots.set(m.id, { kind: 'strike', id: m.id, by: m.by, target: m.target, at: m.at, vis, lock: null, landed: false });
      if (m.target === g.myId) g.flash(`😵 ${g.playerName(m.by)} called an orbital strike on you! 🛰️ INCOMING — run!`, 'bad');
      else if (m.by !== g.myId) g.flash(`🛰️ ${g.playerName(m.by)} called an orbital strike on ${g.playerName(m.target)}`, '');
    }
  }

  /** The victim's screen reports where the strike locked on, or that they dodged it. */
  onBoom(m) {
    const s = this.shots.get(m.id);
    const g = this.game;
    if (m.kind === 'lock') { if (s && !s.lock) s.lock = { x: m.x, z: m.z }; return; }
    if (m.kind === 'dodge' && m.by === g.myId) g.flash(`😅 ${g.playerName(m.playerId)} dodged your orbital strike`, '');
  }

  _explode(x, z, big = 1) {
    const g = this.game, f = this.field;
    const y = f.height(x, z) + 0.8;
    const p = new THREE.Vector3(x, y, z);
    // fireball: a few big glowing blobs (the fireworks system) + sparks + dark smoke
    g.fireworks.emit(p, Math.round(22 * big), { speed: 5 * big, up: 3, colors: ['#ffef8a', '#ffb030', '#ff5a1f'], life: 0.55, gravity: 1, drag: 3, spread: 3 });
    g.particles.emit(p, Math.round(40 * big), { speed: 9 * big, up: 6, colors: ['#ffef8a', '#ffb030', '#ff5a1f', '#ff2a00'], life: 0.8, gravity: 6, spread: 3 });
    g.particles.emit(p, Math.round(30 * big), { speed: 3, up: 3, colors: ['#444444', '#666666', '#2e2e2e'], life: 1.6, gravity: -1.2, drag: 1.5, spread: 5 });
    const me = g.roam.myPos();
    const d = me ? Math.hypot(me.x - x, me.z - z) : 99;
    if (d < 35) g.shake = Math.max(g.shake || 0, 0.6 * big * (1 - d / 35));
    g.app.audio.wood?.(1); g.app.audio.splash?.();
  }

  _canBeHit() {
    const g = this.game, r = g.roam;
    return r.meRoaming() && !r.isKnocked(g.myId) && !g.beer?.dead;
  }

  _knockMe(x, z) {
    const r = this.game.roam;
    if (r.knockMeDown) r.knockMeDown({ x, z });
    else r.spinOut();
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    const g = this.game;
    if (g.snap?.items && (g.snap.items.seed !== this.seed || g.field !== this.field)) this._apply(g.snap.items);
    const on = this._active();
    this._hud(on);
    if (!on) { this._hide(); return; }
    this.t += dt;
    const now = performance.now();
    if (this._announced !== this.seed && this.items.some((it) => it.until <= now)) {
      this._announced = this.seed;
      g.flash('🛰️ An orbital strike dropped on this hole! Go grab it', 'good');
    }
    // touch detection
    if (this._canBeHit()) {
      const me = g.roam.myPos();
      if (me) {
        const rad = me.cart ? 2.1 : 1.3;
        for (const it of this.items) {
          if (it.until > now || this.slot) continue;
          if (Math.hypot(it.x - me.x, it.z - me.z) < rad && (!this.pending[it.id] || now - this.pending[it.id] > 800)) {
            this.pending[it.id] = now;
            g.net.send({ t: 'grab', id: it.id });
          }
        }
      }
    }
    this._updateShots(dt);
    this._draw(now);
  }

  _updateShots(dt) {
    const g = this.game, f = this.field;
    const tNow = g.net.serverNow();
    const me = g.roam.myPos();
    for (const s of [...this.shots.values()]) {
      const age = (tNow - s.at) / 1000;
      {
        const r = g.roam, tp = r.pos[s.target];
        if (!tp && !s.lock) { this._endStrike(s); continue; }
        // the victim's screen locks the spot (from where they really are)
        if (age >= STRIKE_TRACK && !s.lock && s.target === g.myId && me) {
          s.lock = { x: me.x, z: me.z };
          g.net.send({ t: 'boom', id: s.id, kind: 'lock', x: me.x, z: me.z, by: s.by });
        }
        const at = s.lock || { x: tp.rx, z: tp.rz };
        const gy = f.height(at.x, at.z);
        const ring = s.vis.ring;
        if (age < STRIKE_LAND) {
          const pulse = s.lock ? 14 : 8;
          const k = 1 + Math.sin(age * pulse) * 0.08 + (s.lock ? 0 : 0.12);
          ring.position.set(at.x, gy + 0.15, at.z);
          ring.scale.set(k, 1, k);
          ring.rotation.y = age * 2;
          ring.material.opacity = 0.7 + Math.sin(age * pulse) * 0.25;
        } else if (!s.landed) {
          s.landed = true;
          ring.visible = false;
          s.vis.beam.position.set(at.x, gy, at.z);
          s.vis.beam.visible = true;
          this._explode(at.x, at.z, 1.3);
          g.particles.emit(new THREE.Vector3(at.x, gy + 0.3, at.z), 40, { speed: 9, up: 1.5, colors: ['#ff2a2a', '#ff9a7a', '#ffffff'], life: 0.6, spread: 4 });
          if (s.target === g.myId) {
            if (me && this._canBeHit() && Math.hypot(me.x - at.x, me.z - at.z) < STRIKE_R) {
              this._knockMe(at.x, at.z);
              g.flash('🛰️ BOOM! Orbital strike got you 😵', 'bad');
            } else {
              if (this._canBeHit()) g.flash('😅 Dodged it!', 'good');
              g.net.send({ t: 'boom', id: s.id, kind: 'dodge', x: at.x, z: at.z, by: s.by });
            }
          }
        } else {
          const k = (age - STRIKE_LAND) / STRIKE_SHOW;
          if (k >= 1) { this._endStrike(s); continue; }
          s.vis.beam.material.opacity = 0.6 * (1 - k * k);
          s.vis.beam.scale.set(1 - k * 0.6, 1, 1 - k * 0.6);
        }
      }
    }
  }

  _endStrike(s) {
    s.vis.ring.visible = false; s.vis.beam.visible = false;
    s.vis.beam.scale.set(1, 1, 1);
    this.shots.delete(s.id);
  }

  _draw(now) {
    const f = this.field, counts = { strike: 0 };
    let gi = 0;
    const m = this._m, q = this._q, e = this._e, v = this._v, s = this._s;
    for (const it of this.items) {
      if (it.until > now) continue;
      const ph = it.x * 0.37 + it.z * 0.21;
      const y = (it.y ??= f.height(it.x, it.z)) + 1.1 + Math.sin(this.t * 2.2 + ph) * 0.18;
      e.set(0.3, this.t * 2 + ph, 0.2);
      q.setFromEuler(e); v.set(it.x, y, it.z); s.set(1.5, 1.5, 1.5);
      m.compose(v, q, s);
      this.meshes[it.kind].setMatrixAt(counts[it.kind]++, m);
      // glow bubble, gently pulsing, and the beam
      const k = 1 + Math.sin(this.t * 3 + ph) * 0.08;
      q.identity(); s.set(k, k, k); m.compose(v, q, s);
      this._c.set(KINDS[it.kind].glow);
      this.glow.setMatrixAt(gi, m); this.glow.setColorAt(gi, this._c);
      v.y = it.y; s.set(1, 1, 1); m.compose(v, q, s);
      this.beam.setMatrixAt(gi, m); this.beam.setColorAt(gi++, this._c);
    }
    for (const [k, mesh] of Object.entries(this.meshes)) { mesh.count = counts[k]; mesh.visible = counts[k] > 0; mesh.instanceMatrix.needsUpdate = true; }
    for (const b of [this.glow, this.beam]) { b.count = gi; b.visible = gi > 0; b.instanceMatrix.needsUpdate = true; b.instanceColor.needsUpdate = true; }
  }

  _hide() {
    for (const mesh of Object.values(this.meshes)) mesh.visible = false;
    this.glow.visible = false; this.beam.visible = false;
    if (this.shots.size) this._clearShots();
  }

  _hud(on) {
    if (!this.hud) return;
    const live = this.items.some((it) => it.until <= performance.now());
    const html = !on ? '' : this.slot === 'strike' ? '🛰️ Orbital Strike — <kbd>R</kbd> to call it in' : live ? '🛰️ Orbital strike on the course — grab it!' : '';
    if (html !== this._lastHud) {
      this._lastHud = html;
      this.hud.innerHTML = html;
      this.hud.style.display = html ? '' : 'none';
    }
  }

  /** Minimap dots (call from the game's minimap drawing). */
  drawMinimap(g, toMap, dpr) {
    if (!this._active()) return;
    const now = performance.now();
    for (const it of this.items) {
      if (it.until > now) continue;
      const [u, v] = toMap(it.x, it.z);
      g.beginPath(); g.arc(u, v, 3 * dpr, 0, Math.PI * 2);
      g.fillStyle = KINDS[it.kind].color; g.fill();
      g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.stroke();
    }
  }

  dispose() {
    for (const u of this.unsubs) u();
    window.removeEventListener('keydown', this.onKey);
    for (const mesh of [...Object.values(this.meshes), this.glow, this.beam]) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose?.(); }
    for (const s of this.strikePool) { this.scene.remove(s.ring, s.beam); s.ring.material.dispose(); s.core.material.dispose(); s.beam.material.dispose(); }
    for (const geo of Object.values(this.wGeo)) geo.dispose();
    this.hud?.remove();
  }
}
