// Course pickups: grab stuff on the fairway while you drive / walk to your ball, race your buddies to it.
//   🍺 Cold One  +1 beer      ⚡ Nitro  speed boost      🍌 Banana Peel  drop it (R) to spin someone out
//   💵 Cash Bag  +$15 Pro Shop money
// Layout comes from a seed in the snapshot (same spots for everyone); the server decides who got what first.
// Rendering: one InstancedMesh per kind + glow bubbles + beams = 6 draw calls, no lights.
import * as THREE from 'three';
import { mulberry32 } from '/shared/noise.js';
import { addMoney } from './shop.js';

const $ = (id) => document.getElementById(id);
const MAX_SPAWNS = 16; // = ITEM_SPAWNS on the server
const CAP = MAX_SPAWNS + 12; // spawns + dropped peels
const KINDS = {
  beer: { icon: '🍺', color: '#ffc21a', glow: '#ffd75a' },
  nitro: { icon: '⚡', color: '#2ea8ff', glow: '#59c3ff' },
  peel: { icon: '🍌', color: '#ffe135', glow: '#fff07a' },
  cash: { icon: '💵', color: '#2fbf4f', glow: '#7dffa0' },
};
const DRY = new Set(['fairway', 'rough']);
const BOUNTY = 5;

/** Where this hole's pickups go: same seed + same hole = same spots on every screen. */
export function layoutPickups(field, seed) {
  const r = mulberry32(seed >>> 0);
  const n = 8 + Math.floor(r() * 5);
  const out = [];
  const L = field.length || 0;
  if (L < 60) return out;
  const half = (field.fwHalf || 0) + 14;
  for (let i = 0; i < n && out.length < MAX_SPAWNS; i++) {
    const roll = r();
    const kind = roll < 0.38 ? 'beer' : roll < 0.72 ? 'nitro' : roll < 0.9 ? 'peel' : 'cash';
    for (let tries = 0; tries < 30; tries++) {
      const p = field.pointAt(35 + r() * (L - 65));
      const lat = (r() * 2 - 1) * half;
      const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      if (!DRY.has(field.surface(x, z))) continue;
      if (Math.hypot(x - field.pin.x, z - field.pin.z) < 25) continue;
      if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 14)) continue;
      out.push({ id: 's' + out.length, kind, x, z });
      break;
    }
  }
  return out;
}

export class Pickups {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.items = []; // spawns: { id, kind, x, z, until }
    this.peels = new Map(); // dropped: id -> { x, z, by, at }
    this.pending = {}; // id -> time I asked for it (don't spam)
    this.slot = null; // 'peel' or null
    this.seed = null;
    this.field = null;
    this.t = 0;
    this._build();
    const net = game.net;
    this.unsubs = [
      net.on('grab', (m) => this.onGrab(m)),
      net.on('drop', (m) => this.onDrop(m)),
      net.on('match', (m) => { if (m.event?.type === 'resync') this._apply(m.match?.items, true); }),
      net.on('act', (m) => {
        // bounty: tip someone's cart over, get paid
        if (m.act === 'tip' && m.playerId === game.myId && !game.finished) {
          addMoney(game.app.profile, BOUNTY);
          setTimeout(() => game.flash(`💥 Tipped them over! 💵 +$${BOUNTY} bounty`, 'good'), 30);
        }
      }),
    ];
    this.onKey = (e) => {
      if (e.code !== 'KeyR' || e.repeat || e.target?.tagName === 'INPUT') return;
      this.useItem();
    };
    window.addEventListener('keydown', this.onKey);
  }

  _build() {
    const mats = {};
    for (const [k, d] of Object.entries(KINDS)) mats[k] = new THREE.MeshStandardMaterial({ color: d.color, emissive: d.color, emissiveIntensity: 0.55, roughness: 0.4, metalness: 0.2 });
    const peelGeo = new THREE.TorusGeometry(0.34, 0.1, 6, 10, Math.PI * 1.1);
    const geos = {
      beer: new THREE.CylinderGeometry(0.24, 0.24, 0.62, 10),
      nitro: new THREE.OctahedronGeometry(0.38),
      peel: peelGeo,
      cash: new THREE.BoxGeometry(0.62, 0.42, 0.3),
    };
    geos.nitro.scale(0.75, 1.3, 0.75);
    this.meshes = {};
    for (const k of Object.keys(KINDS)) {
      const m = new THREE.InstancedMesh(geos[k], mats[k], CAP);
      m.count = 0; m.frustumCulled = false; m.castShadow = false;
      this.scene.add(m);
      this.meshes[k] = m;
    }
    // soft glow bubble around each floating pickup (additive, per-instance colour)
    const glow = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glow = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.15, 1), glow, CAP);
    this.glow.count = 0; this.glow.frustumCulled = false;
    this.glow.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.scene.add(this.glow);
    // faint light beam straight up, so you can spot them from across the fairway
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.45, 9, 6, 1, true);
    beamGeo.translate(0, 4.5, 0);
    this.beam = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), CAP);
    this.beam.count = 0; this.beam.frustumCulled = false;
    this.beam.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.scene.add(this.beam);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    // HUD: item slot + hint, next to the beer button
    const box = document.querySelector('#hud .hud-beerbox');
    this.hud = document.createElement('div');
    this.hud.id = 'hud-items';
    this.hud.style.cssText = 'display:none;font:600 14px Fredoka,Nunito,sans-serif;color:#fff;background:rgba(10,20,30,0.72);border:1px solid rgba(255,255,255,0.25);border-radius:12px;padding:5px 12px;pointer-events:none;text-shadow:0 1px 2px #000';
    box?.appendChild(this.hud);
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
      this.slot = null; this.pending = {}; this.peels.clear();
      force = true;
    }
    if (!force) return;
    const now = performance.now();
    for (const it of this.items) it.until = now + (items.taken?.[it.id] || 0);
    this.peels.clear();
    for (const [k, p] of Object.entries(items.peels || {})) this.peels.set(k, { x: p.x, z: p.z, by: p.by, at: now - (p.age || 0) });
  }

  onGrab(m) {
    const g = this.game, now = performance.now();
    delete this.pending[m.id];
    let where = null, kind;
    const it = this.items.find((q) => q.id === m.id);
    if (it) { it.until = now + (m.ms || 25000); where = it; kind = it.kind; }
    else {
      const pe = this.peels.get(m.id);
      if (pe) { this.peels.delete(m.id); where = pe; }
      kind = 'slip';
    }
    if (where && this.field) {
      const c = kind === 'slip' ? KINDS.peel : KINDS[kind];
      g.particles.emit(new THREE.Vector3(where.x, this.field.height(where.x, where.z) + 1, where.z), 18, { speed: 2.5, up: 3, colors: [c.color, c.glow, '#ffffff'], life: 0.8 });
    }
    const name = g.playerName(m.playerId);
    if (m.playerId !== g.myId) {
      if (kind === 'slip') g.flash(m.by === g.myId ? `🍌 ${name} slipped on your banana! 😂` : `🍌 ${name} slipped on a banana`, m.by === g.myId ? 'good' : '');
      return;
    }
    const audio = g.app.audio;
    switch (kind) {
      case 'beer': g.beer?.addStock(1); g.flash('🍺 Cold One! +1 beer', 'good'); audio.click?.(); break;
      case 'nitro': g.roam.boost(3000); g.flash('⚡ NITRO!', 'good'); audio.portal?.(); break;
      case 'peel': this.slot = 'peel'; g.flash('🍌 Banana peel! Press R to drop it behind you', 'good'); audio.click?.(); break;
      case 'cash': addMoney(g.app.profile, 15); g.flash('💵 Cash bag! +$15', 'good'); audio.pole?.(); break;
      case 'slip':
        g.roam.spinOut();
        g.flash(m.by && m.by !== g.myId ? `🍌 ${g.playerName(m.by)}'s banana got you!` : '🍌 Whoops! Banana peel', 'bad');
        audio.wall?.(0.8);
        break;
    }
  }

  onDrop(m) {
    if (m.gone) this.peels.delete(m.gone);
    this.peels.set(m.id, { x: m.x, z: m.z, by: m.by, at: performance.now() });
  }

  /** R: drop the banana peel you're holding, right behind you. */
  useItem() {
    const g = this.game;
    if (this.slot !== 'peel' || !this._active() || !g.roam.meRoaming()) return;
    const p = g.roam.myPos();
    if (!p) return;
    const back = p.cart ? 2.6 : 1.3;
    this.slot = null;
    g.net.send({ t: 'drop', x: p.x - Math.sin(p.yaw) * back, z: p.z - Math.cos(p.yaw) * back });
    g.flash('🍌 Peel dropped!', '');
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
    // touch detection
    if (g.roam.meRoaming() && !g.roam.isKnocked(g.myId) && !g.beer?.dead) {
      const me = g.roam.myPos();
      if (me) {
        const rad = me.cart ? 2.1 : 1.3;
        const ask = (id) => { if (!this.pending[id] || now - this.pending[id] > 800) { this.pending[id] = now; g.net.send({ t: 'grab', id }); } };
        for (const it of this.items) {
          if (it.until > now || (it.kind === 'peel' && this.slot)) continue;
          if (Math.hypot(it.x - me.x, it.z - me.z) < rad) ask(it.id);
        }
        for (const [id, pe] of this.peels) {
          if (pe.by === g.myId && now - pe.at < 2000) continue;
          if (Math.hypot(pe.x - me.x, pe.z - me.z) < rad - 0.3) ask(id);
        }
      }
    }
    this._draw(now);
  }

  _draw(now) {
    const f = this.field, counts = { beer: 0, nitro: 0, peel: 0, cash: 0 };
    let gi = 0;
    const m = this._m, q = this._q, e = this._e, v = this._v, s = this._s;
    for (const it of this.items) {
      if (it.until > now) continue;
      const ph = it.x * 0.37 + it.z * 0.21;
      const y = (it.y ??= f.height(it.x, it.z)) + 1.1 + Math.sin(this.t * 2.2 + ph) * 0.18;
      e.set(it.kind === 'peel' ? Math.PI / 2 : 0, this.t * 2 + ph, it.kind === 'beer' ? 0.25 : 0);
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
    // dropped peels lie flat on the grass (no glow: they're a trap)
    for (const [, pe] of this.peels) {
      if (counts.peel >= CAP) break;
      const y = (pe.y ??= f.height(pe.x, pe.z)) + 0.1;
      e.set(Math.PI / 2, 0, (pe.x * 7 + pe.z * 3) % 6.28);
      q.setFromEuler(e); v.set(pe.x, y, pe.z); s.set(1.1, 1.1, 1.1);
      m.compose(v, q, s);
      this.meshes.peel.setMatrixAt(counts.peel++, m);
    }
    for (const [k, mesh] of Object.entries(this.meshes)) { mesh.count = counts[k]; mesh.visible = counts[k] > 0; mesh.instanceMatrix.needsUpdate = true; }
    for (const b of [this.glow, this.beam]) { b.count = gi; b.visible = gi > 0; b.instanceMatrix.needsUpdate = true; b.instanceColor.needsUpdate = true; }
  }

  _hide() {
    for (const mesh of Object.values(this.meshes)) mesh.visible = false;
    this.glow.visible = false; this.beam.visible = false;
  }

  _hud(on) {
    if (!this.hud) return;
    const html = on ? (this.slot === 'peel' ? '🍌 Banana peel — <kbd>R</kbd> drop it' : '🏁 Pickups on the course!') : '';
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
    const dot = (x, z, color, r) => {
      const [u, v] = toMap(x, z);
      g.beginPath(); g.arc(u, v, r * dpr, 0, Math.PI * 2);
      g.fillStyle = color; g.fill();
      g.lineWidth = 1 * dpr; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.stroke();
    };
    for (const it of this.items) if (it.until <= now) dot(it.x, it.z, KINDS[it.kind].color, 3);
    for (const [, pe] of this.peels) dot(pe.x, pe.z, '#ffe135', 2.2);
  }

  dispose() {
    for (const u of this.unsubs) u();
    window.removeEventListener('keydown', this.onKey);
    for (const mesh of [...Object.values(this.meshes), this.glow, this.beam]) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose?.(); }
    this.hud?.remove();
  }
}
