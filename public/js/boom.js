// Crashes on the drive home: a real explosion. The cart (a car, a tree, a street light...) blows apart into pieces that
// tumble with gravity, bounce and settle, and what's left burns: fireball, shockwave ring, white flash, sparks, smoke that
// lingers, scorched ground and flames on the wreck. Purely visual: race.js decides when anything crashes and calls in here.
import * as THREE from 'three';
import { glowSprite, beamMesh, lampArt } from './race.js';
import { buildCar, liteDevice } from './carmesh.js';

const PI = Math.PI;
const UP = new THREE.Vector3(0, 1, 0);
const MAX_PIECES = 170;

const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

// ---------------------------------------------------------------- shared geometry and materials (built once)
let GEO = null, MAT = null;
const colMats = new Map();
function geo() {
  if (GEO) return GEO;
  GEO = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 14), // axis y; scale (r, length, r)
    tyre: new THREE.CylinderGeometry(1, 1, 1, 16).rotateZ(PI / 2), // axis x; scale (length, r, r)
    plane: new THREE.PlaneGeometry(1, 1),
    torus: new THREE.TorusGeometry(0.15, 0.021, 6, 16),
    ring: new THREE.RingGeometry(0.955, 1, 64),
    disc: new THREE.CircleGeometry(1, 28),
    cone: new THREE.ConeGeometry(1, 1, 7),
  };
  return GEO;
}
const std = (color, rough = 0.6, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, ...extra });
function mats() {
  if (MAT) return MAT;
  MAT = {
    white: std('#f4f4ee', 0.35), dark: std('#1b1d21', 0.55), rubber: std('#0f1011', 0.9), seat: std('#3b2c22', 0.6), pipe: std('#1c1511', 0.6),
    chrome: std('#c9cdd2', 0.3, { metalness: 0.7 }), bagBlue: std('#1f3b73', 0.55), bagRed: std('#7a1f1f', 0.55), cap: std('#d9b24a', 0.5),
    glass: std('#cfe8ff', 0.1, { transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
    char: std('#15110e', 0.95), hot: std('#2a0f06', 0.8, { emissive: '#ff4a10', emissiveIntensity: 0.7 }),
    brick: std('#8a4a3a', 0.9), brick2: std('#a35a46', 0.9), trim: std('#e9e6dc', 0.7), shingle: std('#3b3a40', 0.9), wood: std('#6b4a2b', 0.85),
    trunk: std('#4a3420', 0.9), leaf: std('#173a1e', 0.9), burnLeaf: std('#14100c', 0.95, { emissive: '#3a0e00', emissiveIntensity: 0.25 }), straw: std('#b89a48', 0.9),
    pole: std('#3d4247', 0.6),
    scorch: new THREE.MeshBasicMaterial({ map: scorchTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  };
  return MAT;
}
function scorchTex() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(8,6,5,0.9)'); g.addColorStop(0.55, 'rgba(10,8,6,0.62)'); g.addColorStop(1, 'rgba(10,8,6,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function paintMat(color) {
  let m = colMats.get(color);
  if (!m) colMats.set(color, (m = std(color, 0.32, { metalness: 0.1 })));
  return m;
}

// ---------------------------------------------------------------- the effects director
export class Boom {
  constructor(game, group, seed = 1) {
    this.g = game;
    this.group = new THREE.Group(); this.group.name = 'boom';
    group.add(this.group);
    this.seed = seed;
    this.pieces = [];
    this.fires = [];
    this.anims = []; // one-shot visuals: fireball, flash, ring, toppling trees...
    this.lite = liteDevice();
    this.n = 0;
    const host = document.getElementById('blackout')?.parentNode || document.body;
    this.flashEl = document.getElementById('boom-flash');
    if (!this.flashEl) { this.flashEl = document.createElement('div'); this.flashEl.id = 'boom-flash'; this.flashEl.className = 'boom-flash'; host.appendChild(this.flashEl); }
    this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._m = new THREE.Matrix4(); this._d = new THREE.Vector3();
  }

  /** Compile the shaders the explosion uses now (while the race is still counting down), so the first crash doesn't hitch. */
  warm() {
    const r = this.g.app.renderer, M = mats(), G = geo(), grp = new THREE.Group();
    if (!r?.compile) return;
    for (const k of Object.keys(M)) grp.add(new THREE.Mesh(k === 'scorch' ? G.disc : G.box, M[k]));
    const rm = new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    grp.add(new THREE.Mesh(G.ring, rm));
    const sprites = ['#fff1c0', '#fff3c4', '#ffc65a', '#ffb347', '#ff8a2a', '#ff7a1c', '#ff5a1a', '#d8400c', '#ffd27a'].map((c) => glowSprite(c, 1, 0.01));
    sprites.forEach((sp) => grp.add(sp));
    const beam = beamMesh(1, 1, 0, 0.01); grp.add(beam);
    grp.position.y = -800; // (far below the world: compiled, never seen)
    this.g.scene.add(grp);
    try { r.compile(this.g.scene, this.g.camera); } catch { /* (a failed warm-up only means the first crash compiles on the spot) */ }
    this.g.scene.remove(grp);
    rm.dispose(); sprites.forEach((sp) => sp.material.dispose()); beam.material.dispose();
  }

  // ------------------------------------------------------------ small helpers
  _rnd(seed) { return mulberry((seed | 0) + this.n++ * 7919 + this.seed * 31); }
  /** how hard this reaches the player: 1 on top of it, falling off with distance from the camera */
  _near(x, z, reach = 55) { const c = this.g.camera.position; return Math.max(0, 1 - Math.hypot(c.x - x, c.z - z) / reach); }

  _add(mesh) { this.group.add(mesh); return mesh; }

  /** one chunk of debris: a unit shape scaled to size, thrown with velocity v and spin w, lands, bounces, slides, settles */
  piece(kind, mat, size, pos, quat, v, w, o = {}) {
    const G = geo();
    const m = new THREE.Mesh(G[kind], mat);
    m.scale.copy(size); m.position.copy(pos); if (quat) m.quaternion.copy(quat);
    m.castShadow = !this.lite && (o.shadow ?? false);
    const half = o.half || (kind === 'tyre' ? new THREE.Vector3(size.x / 2, size.y, size.z) : kind === 'cyl' ? new THREE.Vector3(size.x, size.y / 2, size.z) : size.clone().multiplyScalar(0.5));
    if (kind === 'plane') half.set(size.x / 2, size.y / 2, 0.02);
    const p = { mesh: m, v: v.clone(), w: w.clone(), half, lay: o.lay || 'flat', e: o.e ?? 0.38, t: 0, rest: false, settle: 0, qTo: null, bounces: 0 };
    this.pieces.push(p); this._add(m);
    while (this.pieces.length > MAX_PIECES) { const old = this.pieces.shift(); this.group.remove(old.mesh); }
    return p;
  }

  _halfY(p) {
    this._m.makeRotationFromQuaternion(p.mesh.quaternion);
    const e = this._m.elements;
    return Math.abs(e[1]) * p.half.x + Math.abs(e[5]) * p.half.y + Math.abs(e[9]) * p.half.z;
  }

  _layQuat(p) {
    const q = p.mesh.quaternion, d = this._d, out = new THREE.Quaternion();
    if (p.lay === 'side') { // long axis (y) ends up horizontal
      d.set(0, 1, 0).applyQuaternion(q);
      const h = new THREE.Vector3(d.x, 0, d.z); if (h.lengthSq() < 1e-4) h.set(1, 0, 0); h.normalize();
      out.setFromUnitVectors(d, h).multiply(q);
    } else { // thinnest side down
      const hx = p.half.x, hy = p.half.y, hz = p.half.z;
      const ax = hx <= hy && hx <= hz ? new THREE.Vector3(1, 0, 0) : hy <= hz ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
      d.copy(ax).applyQuaternion(q); if (d.y < 0) d.negate();
      out.setFromUnitVectors(d, UP).multiply(q);
    }
    return out;
  }

  _step(p, dt) {
    if (p.rest) return;
    const m = p.mesh;
    p.t += dt;
    if (!p.settle) {
      p.v.y -= 15 * dt;
      m.position.addScaledVector(p.v, dt);
      const wl = p.w.length();
      if (wl > 1e-3) { this._q.setFromAxisAngle(this._d.copy(p.w).divideScalar(wl), wl * dt); m.quaternion.premultiply(this._q); }
      const hy = this._halfY(p);
      if (m.position.y < hy) {
        m.position.y = hy;
        if (p.v.y < -1.4) { p.v.y *= -p.e; p.v.x *= 0.7; p.v.z *= 0.7; p.w.multiplyScalar(0.6); p.bounces++; if (p.onBounce) p.onBounce(p); }
        else { p.v.y = 0; const k = Math.exp(-5 * dt); p.v.x *= k; p.v.z *= k; p.w.multiplyScalar(Math.exp(-6 * dt)); }
        if (p.v.lengthSq() < 0.3 && p.w.lengthSq() < 2) { p.settle = 1; p.qTo = p.lay === 'none' ? m.quaternion.clone() : this._layQuat(p); }
      }
      if (p.t > 9) { p.settle = 1; p.qTo = p.qTo || m.quaternion.clone(); m.position.y = Math.max(this._halfY(p), 0); } // (never rolls on forever)
    } else {
      p.settle += dt;
      m.quaternion.slerp(p.qTo, 1 - Math.exp(-12 * dt));
      m.position.x += p.v.x * dt; m.position.z += p.v.z * dt; p.v.multiplyScalar(Math.exp(-8 * dt));
      m.position.y = this._halfY(p);
      if (p.settle > 0.7) p.rest = true;
    }
  }

  // ------------------------------------------------------------ one-shot visuals
  _flashes(pos, size, { mine, near, sound = 1 }) {
    // a white-hot flash, a fireball that swells and fades, a shock ring along the ground
    const fl = glowSprite('#fff1c0', size * 3.2, 1); fl.position.copy(pos).y += 1; this._add(fl);
    this.anims.push({ t: 0, dur: 0.28, f: (k) => { fl.material.opacity = (1 - k) * (1 - k); fl.scale.setScalar(size * (3 + k * 2.2)); }, done: () => { this.group.remove(fl); fl.material.dispose(); } });
    // the fireball: soft layers of light, hot white in the middle to deep orange outside, swelling and rising
    const layers = [['#fff3c4', 0.8, 1], ['#ffc65a', 1.3, 0.95], ['#ff8a2a', 1.8, 0.9], ['#d8400c', 2.3, 0.7]];
    for (const [col, mul, op] of this.lite ? [layers[1], layers[2]] : layers) {
      const sp = glowSprite(col, size * 4, op); sp.position.copy(pos).y += size * 0.7; this._add(sp);
      this.anims.push({ t: 0, dur: 0.55 + mul * 0.2, f: (k) => { sp.material.opacity = op * (1 - smooth(k)); sp.scale.setScalar(size * mul * (1.6 + easeOut(k) * 4.6)); sp.position.y = pos.y + size * (0.7 + k * 1.8 * mul); }, done: () => { this.group.remove(sp); sp.material.dispose(); } });
    }
    const rm = new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(geo().ring, rm); ring.rotation.x = -PI / 2; ring.position.set(pos.x, 0.18, pos.z); this._add(ring);
    this.anims.push({ t: 0, dur: 0.65, f: (k) => { ring.scale.setScalar(1.5 + easeOut(k) * size * 12); rm.opacity = 0.5 * (1 - k) * (1 - k); }, done: () => { this.group.remove(ring); rm.dispose(); } });
    // big soft flame sprites rising out of it
    for (let i = 0; i < (this.lite ? 2 : 3); i++) {
      const sp = glowSprite(['#ffb347', '#ff7a1c', '#ff5a1a', '#ffd27a'][i % 4], size * 4, 0.9), ox = (Math.random() - 0.5) * size * 1.6, oz = (Math.random() - 0.5) * size * 1.6, rise = 1 + Math.random() * 2.2;
      sp.position.set(pos.x + ox, pos.y + 0.8, pos.z + oz); this._add(sp);
      this.anims.push({ t: -i * 0.05, dur: 0.95, f: (k) => { sp.material.opacity = 0.9 * (1 - smooth(k)); sp.scale.setScalar(size * (3 + k * 5)); sp.position.y = pos.y + 0.8 + k * rise * size; }, done: () => { this.group.remove(sp); sp.material.dispose(); } });
    }
    // the screen: a hard flash and shake for you; less the further away it is
    const g = this.g;
    g.shake = Math.max(g.shake || 0, mine ? 1.5 : 0.25 + near * 1.1);
    if (mine || near > 0.45) {
      const el = this.flashEl; el.style.setProperty('--boom', mine ? 1 : Math.min(1, near + 0.2));
      el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
    }
    const au = g.app.audio, vol = mine ? 1 : Math.max(0.2, near);
    if (au.boom) au.boom(vol); else au.wood?.(1);
  }

  _particles(pos, size, { smoke = true } = {}) {
    const P = this.g.particles, k = this.lite ? 0.5 : 1, p = this._p.copy(pos); p.y += 0.6;
    P.emit(p, Math.round(120 * k * size), { speed: 7 * size, up: 5, colors: ['#fff2b0', '#ffd23a', '#ff9a2e', '#ff5a1a', '#ff2a00'], life: 1.1, gravity: 2.5, drag: 1.3, spread: 2.5, shape: 'glow', size: 1.9 * size });
    P.emit(p, Math.round(70 * k * size), { speed: 15 * size, up: 11, colors: ['#fff0b0', '#ffc65a', '#ff9a2e'], life: 1.5, gravity: 15, drag: 0.35, spread: 1, shape: 'dot', size: 0.3 });
    if (smoke) {
      P.emit(p, Math.round(30 * k * size), { speed: 4.5 * size, up: 3.5, colors: ['#4a3a30', '#3d3530', '#2f2b29', '#5a4636'], life: 5, gravity: -0.7, drag: 0.5, spread: 3, shape: 'dust', size: 7 * size, alpha: 0.85 });
      p.y = 0.3;
      P.emit(p, Math.round(34 * k * size), { speed: 10 * size, up: 0.5, colors: ['#8a7f6a', '#6e6555', '#9a8f78'], life: 1.8, gravity: 0, drag: 2.2, spread: 2, shape: 'dust', size: 4.5 * size, alpha: 0.5 });
    }
  }

  /** a fire that keeps burning (and smoking), optionally stuck to a flying piece */
  fire(pos, { dur = 40, size = 1, follow = null, smoke = true, glow = true } = {}) {
    const f = { pos: pos.clone(), dur, size, follow, smoke, t: 0, acc: 0, seed: Math.random() * 10, sprite: null, pool: null };
    if (glow) {
      f.sprite = glowSprite('#ff8a2a', 3.4 * size, 0.7); f.sprite.position.copy(f.pos); this._add(f.sprite);
      if (!follow) { f.pool = beamMesh(5 * size, 5 * size, 0, 0.35); f.pool.material.color.set('#ff7a2a'); f.pool.position.set(pos.x, 0.1, pos.z); this._add(f.pool); }
    }
    this.fires.push(f);
    return f;
  }

  scorch(x, z, r) {
    const d = new THREE.Mesh(geo().disc, mats().scorch); d.rotation.x = -PI / 2; d.position.set(x, 0.1 + (this.n % 7) * 0.001, z); d.scale.setScalar(r); this._add(d);
  }

  // ------------------------------------------------------------ the cart
  /**
   * @param c      the race car: { rx, rz, ryaw, sp, mesh, pid }
   * @param o      { mine, trim (the cart's trim colour), instant } (instant: it already happened - show the burnt-out wreck and the pieces where they landed)
   */
  cart(c, { mine = false, instant = false, seed = 1, trim = '#2e7d32' } = {}) {
    const R = this._rnd(seed), M = mats(), G = geo();
    const mesh = c.mesh;
    mesh.updateMatrixWorld(true);
    const O = new THREE.Vector3(c.rx, 0.8, c.rz);
    const near = this._near(c.rx, c.rz);
    const hit = { x: Math.sin(c.ryaw) * (c.sp || 0) * 0.45, z: Math.cos(c.ryaw) * (c.sp || 0) * 0.45 };
    const body = M.white, tm = paintMat(trim);
    const W = (x, y, z) => mesh.localToWorld(new THREE.Vector3(x, y, z));
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, c.ryaw);
    const spec = [
      // [geo, material, size, local pos, speed factor, lay, extra]
      ['box', body, [1.4, 0.07, 1.95], [0, 1.95, 0], 0.55, 'flat'],                  // the roof canopy
      ['box', body, [1.0, 0.16, 0.8], [0, 0.72, 0.85], 0.8, 'flat'],                  // hood
      ['box', body, [1.1, 0.5, 0.55], [0, 0.62, -0.8], 0.8, 'flat'],                  // rear body
      ['box', tm, [0.07, 0.26, 1.0], [-0.6, 0.42, 0], 1.0, 'flat'],                   // side sills
      ['box', tm, [0.07, 0.26, 1.0], [0.6, 0.42, 0], 1.0, 'flat'],
      ['box', M.rubber, [1.0, 0.1, 0.14], [0, 0.4, 1.2], 1.1, 'flat'],                // front bumper
      ['box', M.seat, [0.55, 0.14, 0.5], [-0.3, 0.55, -0.12], 0.8, 'flat'],           // seats: cushions
      ['box', M.seat, [0.55, 0.14, 0.5], [0.3, 0.55, -0.12], 0.8, 'flat'],
      ['box', M.seat, [0.55, 0.52, 0.11], [-0.3, 0.9, -0.4], 0.8, 'flat'],            // and backrests
      ['box', M.seat, [0.55, 0.52, 0.11], [0.3, 0.9, -0.4], 0.8, 'flat'],
      ['plane', M.glass, [1.17, 1.0, 1], [0, 1.375, 0.572], 1.2, 'flat'],             // windshield
      ['cyl', M.bagBlue, [0.12, 0.9, 0.12], [-0.25, 1.0, -0.85], 1.0, 'side', 'bag'], // golf bags
      ['cyl', M.bagRed, [0.12, 0.9, 0.12], [0.25, 1.0, -0.85], 1.0, 'side', 'bag'],
      ['box', M.chrome, [0.86, 0.03, 0.03], [0, 0.47, 1.31], 1.4, 'flat'],            // push bar
      ['box', M.dark, [0.04, 1.3, 0.04], [-0.585, 1.25, -0.6], 1.2, 'flat'],          // posts
      ['box', M.dark, [0.04, 1.3, 0.04], [0.585, 1.25, -0.6], 1.2, 'flat'],
    ];
    const heavy = [];
    for (const [kind, mat, sz, lp, sf, lay, extra] of spec) {
      const pos = W(...lp), outward = pos.clone().sub(O); outward.y *= 0.4; outward.add(new THREE.Vector3((R() - 0.5) * 2.2, 0, (R() - 0.5) * 2.2)).normalize();
      const sp = (7 + R() * 7) * (sf || 0.3);
      const v = outward.multiplyScalar(sp).add(new THREE.Vector3(hit.x, (5.5 + R() * 6) * Math.max(0.5, sf), hit.z));
      const w = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(3 + R() * 9 * Math.max(0.4, sf));
      const q = qy.clone();
      const pc = this.piece(kind, mat, new THREE.Vector3(...sz), pos, q, v, w, { lay, e: extra === 'bag' ? 0.3 : 0.4 });
      pc.trail = true; pc.smoky = true;
      if (heavy.length === 0) { const tr = new THREE.Mesh(G.box, tm); tr.scale.set(0.985, 0.45, 0.985); tr.position.y = -0.4; pc.mesh.add(tr); } // (the canopy's trim underneath)
      heavy.push(pc);
    }
    // wheels: four of them, proper tyres, they bounce a long way
    mesh.userData.wheels?.forEach((wh) => {
      const pos = wh.getWorldPosition(new THREE.Vector3()), outward = pos.clone().sub(O).setY(0).add(new THREE.Vector3((R() - 0.5) * 1.5, 0, (R() - 0.5) * 1.5)).normalize();
      const v = outward.multiplyScalar(6 + R() * 5).add(new THREE.Vector3(hit.x, 6 + R() * 5, hit.z));
      const wp = this.piece('tyre', M.rubber, new THREE.Vector3(0.2, 0.31, 0.31), pos, wh.getWorldQuaternion(new THREE.Quaternion()), v, new THREE.Vector3(R() * 6 - 3, R() * 8 - 4, 14 + R() * 12), { lay: 'flat', e: 0.55 });
      const rim = new THREE.Mesh(G.tyre, M.chrome); rim.scale.set(1.02, 0.55, 0.55); wp.mesh.add(rim); // (a silver hub, in the tyre's own scale)
      wp.trail = true; heavy.push(wp);
    });
    // the steering wheel and the lamps
    const st = new THREE.Mesh(G.torus, M.dark); st.position.copy(W(0.3, 1.03, 0.31)); this._add(st);
    const sp = { mesh: st, v: new THREE.Vector3(hit.x + (R() - 0.5) * 4, 8 + R() * 4, hit.z + (R() - 0.5) * 4), w: new THREE.Vector3(R() * 10, R() * 10, R() * 10), half: new THREE.Vector3(0.17, 0.17, 0.03), lay: 'flat', e: 0.45, t: 0, rest: false, settle: 0, qTo: null, bounces: 0 };
    this.pieces.push(sp);
    // shards: little bits of body, trim and chrome everywhere
    const nSh = this.lite ? 10 : 22;
    for (let i = 0; i < nSh; i++) {
      const mat = [body, body, tm, M.dark, M.chrome, M.seat][i % 6], s = 0.08 + R() * 0.2;
      const dir = new THREE.Vector3(R() - 0.5, R() * 0.7, R() - 0.5).normalize();
      this.piece('box', mat, new THREE.Vector3(s, s * (0.2 + R() * 0.3), s * (0.6 + R())), O.clone().addScaledVector(dir, 0.6), new THREE.Quaternion().random(), dir.multiplyScalar(6 + R() * 10).add(new THREE.Vector3(hit.x, 4 + R() * 5, hit.z)), new THREE.Vector3(R() * 14 - 7, R() * 14 - 7, R() * 14 - 7), { lay: 'flat', e: 0.35 });
    }
    // a seat and a bag burn as they fly; the chassis burns where it stopped
    for (const pc of [heavy[7], heavy[12]]) if (pc && !instant) this.fire(pc.mesh.position, { dur: 9, size: 0.45, follow: pc.mesh, glow: false });
    const wreck = this._chassis(c, R);
    this.scorch(c.rx, c.rz, 3.6);
    this.fire(new THREE.Vector3(c.rx, 0.5, c.rz), { dur: 50, size: 1.25 });
    // the cart is gone: hide its parts, but leave the mesh (and your headlight spot, whose removal would make every material recompile) in place
    for (const ch of mesh.children) { if (ch.isLight) ch.intensity = 0; else if (ch.type !== 'Object3D') ch.visible = false; }
    if (instant) { for (let i = 0; i < 90; i++) for (const p of this.pieces) this._step(p, 0.05); for (const f of this.fires) f.t = Math.max(f.t, 6); return wreck; }
    this._flashes(O, 1, { mine, near });
    this._particles(O, 1);
    return wreck;
  }

  /** what's left of the cart: a blackened chassis with bare seat frames, axles and a bent bumper */
  _chassis(c, R) {
    const M = mats(), g = new THREE.Group();
    const box = (mat, sx, sy, sz, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo().box, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
    box(M.char, 1.05, 0.05, 2.1, 0, 0.27, 0);
    box(M.hot, 0.5, 0.04, 0.9, 0.1, 0.3, -0.25, 0, 0.3);
    for (const sx of [-0.45, 0.45]) box(M.char, 0.07, 0.09, 2.2, sx, 0.23, 0);
    box(M.char, 1.2, 0.06, 0.06, 0, 0.235, 0.78); box(M.char, 1.2, 0.06, 0.06, 0, 0.235, -0.78);
    box(M.char, 0.3, 0.13, 0.5, 0, 0.2, -0.6);
    for (const sx of [-0.3, 0.3]) { box(M.char, 0.02, 0.5, 0.02, sx - 0.2, 0.55, -0.4, -0.13); box(M.char, 0.02, 0.5, 0.02, sx + 0.2, 0.55, -0.4, -0.13); box(M.char, 0.5, 0.02, 0.02, sx, 0.8, -0.45, -0.13); box(M.hot, 0.5, 0.02, 0.4, sx, 0.4, -0.12); } // the bare seat frames
    box(M.char, 0.03, 0.5, 0.03, 0.3, 0.62, 0.42, 0.7);
    box(M.char, 1.0, 0.07, 0.1, 0, 0.3, 1.2, 0.5, 0, 0.1);
    for (const sx of [-0.4, 0.4]) { box(M.char, 0.04, 0.9, 0.04, sx, 0.75, 0.55, 0, 0, sx * 0.4); } // the windshield pillars, bare
    g.position.set(c.rx, 0, c.rz); g.rotation.set((R() - 0.5) * 0.12, c.ryaw, (R() - 0.5) * 0.16);
    this._add(g);
    return g;
  }

  // ------------------------------------------------------------ cars
  /**
   * A car (traffic or parked) blows up: pieces fly, the body is replaced by a burnt-out shell.
   * @param src { mesh (the live car, for traffic), x, z, yaw, color, kind, replace: bool (hide mesh), shell: bool (draw the burnt shell) }
   */
  car(src, { seed = 1, mine = false, instant = false } = {}) {
    const R = this._rnd(seed), M = mats();
    const color = src.color || '#c0392b', kind = src.kind || 'sedan';
    const L = src.mesh?.userData?.size?.L || (kind === 'suv' ? 4.7 : kind === 'hatch' ? 3.9 : 4.4), Wd = src.mesh?.userData?.size?.W || 1.8;
    const O = new THREE.Vector3(src.x, 0.8, src.z), near = this._near(src.x, src.z);
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, src.yaw), fw = new THREE.Vector3(Math.sin(src.yaw), 0, Math.cos(src.yaw)), rt = new THREE.Vector3(fw.z, 0, -fw.x);
    const at = (a, y, b) => O.clone().addScaledVector(fw, a).addScaledVector(rt, b).setY(y);
    const pm = paintMat(color), vin = new THREE.Vector3(src.vx || 0, 0, src.vz || 0);
    const spec = [
      ['box', pm, [Wd * 0.8, 0.09, L * 0.28], at(L * 0.3, 1.0, 0), 0.8],   // bonnet
      ['box', pm, [Wd * 0.8, 0.09, L * 0.2], at(-L * 0.32, 1.0, 0), 0.9],  // boot lid
      ['box', pm, [Wd * 0.78, 0.07, L * 0.3], at(-0.05, 1.5, 0), 0.6],      // roof
      ['box', pm, [0.07, 0.62, L * 0.24], at(0.45, 0.8, -Wd / 2), 1.1],     // doors
      ['box', pm, [0.07, 0.62, L * 0.24], at(0.45, 0.8, Wd / 2), 1.1],
      ['box', pm, [0.07, 0.62, L * 0.24], at(-0.55, 0.8, -Wd / 2), 1.1],
      ['box', pm, [0.07, 0.62, L * 0.24], at(-0.55, 0.8, Wd / 2), 1.1],
      ['box', M.dark, [Wd * 0.95, 0.2, 0.22], at(L / 2, 0.5, 0), 1.2],     // bumpers
      ['box', M.dark, [Wd * 0.95, 0.2, 0.22], at(-L / 2, 0.5, 0), 1.2],
      ['plane', M.glass, [Wd * 0.75, 0.6, 1], at(L * 0.1, 1.25, 0), 1.3],  // glass
      ['box', M.dark, [0.5, 0.2, 0.5], at(L * 0.3, 0.8, 0), 1.1],           // engine bits
    ];
    for (const [kindG, mat, sz, pos, sf] of spec) {
      const outward = pos.clone().sub(O).setY(0).add(new THREE.Vector3((R() - 0.5) * 2, 0, (R() - 0.5) * 2)).normalize();
      const v = outward.multiplyScalar((6 + R() * 8) * sf).add(vin).add(new THREE.Vector3(0, (6 + R() * 7) * Math.max(0.6, sf), 0));
      this.piece(kindG, mat, new THREE.Vector3(...sz), pos, qy.clone(), v, new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(3 + R() * 8), { lay: 'flat' });
    }
    for (const [a, b] of [[L * 0.32, -Wd / 2], [L * 0.32, Wd / 2], [-L * 0.3, -Wd / 2], [-L * 0.3, Wd / 2]]) {
      const pos = at(a, 0.34, b), outward = pos.clone().sub(O).setY(0).normalize();
      const wp = this.piece('tyre', M.rubber, new THREE.Vector3(0.22, 0.33, 0.33), pos, qy.clone(), outward.multiplyScalar(5 + R() * 5).add(vin).add(new THREE.Vector3(0, 6 + R() * 5, 0)), new THREE.Vector3(R() * 4, R() * 6, 12 + R() * 12), { lay: 'flat', e: 0.55 });
      const rim = new THREE.Mesh(geo().tyre, M.chrome); rim.scale.set(1.03, 0.6, 0.6); wp.mesh.add(rim);
    }
    for (let i = 0; i < (this.lite ? 10 : 22); i++) {
      const mat = [pm, pm, M.dark, M.chrome, M.glass][i % 5], s = 0.08 + R() * 0.22, dir = new THREE.Vector3(R() - 0.5, R() * 0.8, R() - 0.5).normalize();
      this.piece('box', mat, new THREE.Vector3(s, s * 0.25, s * (0.6 + R())), O.clone().addScaledVector(dir, 0.8), new THREE.Quaternion().random(), dir.multiplyScalar(6 + R() * 10).add(vin).add(new THREE.Vector3(0, 4 + R() * 5, 0)), new THREE.Vector3(R() * 14 - 7, R() * 14 - 7, R() * 14 - 7), { lay: 'flat', e: 0.35 });
    }
    // what's left: the body, burnt black (a slightly bigger copy, so it sits over a parked car that can't be taken out of the scenery)
    const shell = buildCar('#222', false, { kind, lite: true }); this._burn(shell);
    shell.position.set(src.x, 0, src.z); shell.rotation.set((R() - 0.5) * 0.06, src.yaw, (R() - 0.5) * 0.1); shell.scale.set(1.035, 0.93, 1.035);
    this._add(shell);
    if (src.mesh && src.replace) src.mesh.visible = false;
    this.scorch(src.x, src.z, L * 0.9);
    this.fire(new THREE.Vector3(src.x, 0.9, src.z), { dur: 55, size: 1.5 });
    if (instant) { for (let i = 0; i < 90; i++) for (const p of this.pieces) this._step(p, 0.05); return shell; }
    this._flashes(O, 1.15, { mine, near });
    this._particles(O, 1.1);
    return shell;
  }

  _burn(obj) {
    const M = mats();
    obj.traverse((o) => {
      if (o.isSprite || (o.material && o.material.blending === THREE.AdditiveBlending)) { o.visible = false; return; }
      if (o.isMesh) o.material = M.char; // (windows blown out, paint gone)
    });
    obj.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------ the roadside
  /** A tree: the crown is blown off and burns, the trunk topples away from the blast. `inst` = the scenery's instanced trunk / crown. */
  tree(o, fromX, fromZ, { seed = 1, instant = false } = {}) {
    if (o.blown) return; o.blown = true;
    const R = this._rnd(seed), M = mats(), inst = o.inst;
    const s = o.s || 1, base = new THREE.Vector3(o.x, 0, o.z);
    const away = new THREE.Vector3(o.x - fromX, 0, o.z - fromZ); if (away.lengthSq() < 1e-4) away.set(R() - 0.5, 0, R() - 0.5); away.normalize();
    if (inst) {
      const Z = new THREE.Matrix4().makeScale(0, 0, 0);
      inst.crown.setMatrixAt(o.ti, Z); inst.crown.instanceMatrix.needsUpdate = true;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(o.x, 0.36 * s, o.z), new THREE.Quaternion(), new THREE.Vector3(s, 0.3 * s, s)); // a splintered stump
      inst.trunk.setMatrixAt(o.ti, m); inst.trunk.instanceMatrix.needsUpdate = true;
    }
    // the falling tree: trunk + crown pivoting about its foot
    const piv = new THREE.Group(); piv.position.copy(base); this._add(piv);
    const trunk = new THREE.Mesh(inst?.trunk.geometry || new THREE.CylinderGeometry(0.22, 0.3, 2.4, 6), M.char); trunk.scale.set(s, s, s); trunk.position.y = 1.2 * s; piv.add(trunk);
    const crown = new THREE.Mesh(inst?.crown.geometry || new THREE.ConeGeometry(1.8, 4.6, 7), M.burnLeaf); crown.scale.set(0.55 * s, 0.75 * s, 0.55 * s); crown.position.y = 3.9 * s; piv.add(crown); // (most of the crown is gone: what's left is scorched)
    const tip = new THREE.Object3D(); tip.position.set(o.x, 4 * s, o.z); this._add(tip);
    const axis = new THREE.Vector3(away.z, 0, -away.x); // lean about the axis perpendicular to the fall direction
    const st = { th: 0, w: 0.5 + R() * 0.8, done: false };
    this.anims.push({ t: 0, dur: 2.8, f: (k, dt) => {
      if (st.done) return;
      st.w += (4.2 * Math.sin(Math.min(st.th + 0.2, 1.6))) * dt; st.th += st.w * dt;
      if (st.th >= 1.52) { st.th = 1.52; st.w = -st.w * 0.25; if (Math.abs(st.w) < 0.3) st.done = true; }
      piv.quaternion.setFromAxisAngle(axis, st.th);
      tip.position.set(o.x + away.x * Math.sin(st.th) * 3.8 * s, Math.cos(st.th) * 3.8 * s + 0.3, o.z + away.z * Math.sin(st.th) * 3.8 * s);
    }, done: () => {} });
    this.fire(tip.position, { dur: 28, size: 1.1 * s, follow: tip, glow: false }); // the crown burns as it falls, then where it lands
    this.fire(new THREE.Vector3(o.x, 0.6, o.z), { dur: 14, size: 0.6, glow: false });
    // splinters and burning leaves
    for (let i = 0; i < (this.lite ? 5 : 10); i++) {
      const dir = new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize(), sz = 0.08 + R() * 0.1;
      this.piece('box', M.wood, new THREE.Vector3(sz, sz, 0.5 + R() * 0.9), new THREE.Vector3(o.x, 1 + R() * 1.4, o.z), new THREE.Quaternion().random(), dir.multiplyScalar(4 + R() * 7).add(new THREE.Vector3(0, 5 + R() * 5, 0)), new THREE.Vector3(R() * 12 - 6, R() * 12 - 6, R() * 12 - 6), { lay: 'flat', e: 0.3 });
    }
    this.scorch(o.x, o.z, 2.2 * s);
    if (!instant) {
      const near = this._near(o.x, o.z), P = this.g.particles, k = this.lite ? 0.5 : 1, p = new THREE.Vector3(o.x, 3.5 * s, o.z);
      P.emit(p, Math.round(50 * k), { speed: 5, up: 3, colors: ['#3f8a2e', '#2f6a22', '#c9a640', '#ff9a2e'], life: 2, gravity: 4, drag: 0.5, spread: 3, shape: 'fleck', size: 1.4 });
      this._flashes(new THREE.Vector3(o.x, 1.4, o.z), 0.7 * s, { mine: false, near: near * 0.7 });
      this._particles(new THREE.Vector3(o.x, 1.4, o.z), 0.7, {});
    }
  }

  /** a street light is knocked flat: the pole falls, the lamp goes out, sparks */
  pole(o, fromX, fromZ, { seed = 1, instant = false } = {}) {
    if (o.blown) return; o.blown = true;
    const R = this._rnd(seed), M = mats();
    const away = new THREE.Vector3(o.x - fromX, 0, o.z - fromZ); if (away.lengthSq() < 1e-4) away.set(1, 0, 0); away.normalize();
    if (o.inst) { o.inst.setMatrixAt(o.pi, new THREE.Matrix4().makeScale(0, 0, 0)); o.inst.instanceMatrix.needsUpdate = true; }
    if (o.pools) { o.pools.setMatrixAt(o.pi, new THREE.Matrix4().makeScale(0, 0, 0)); o.pools.instanceMatrix.needsUpdate = true; }
    if (o.lens) { o.lens.setMatrixAt(o.pi, new THREE.Matrix4().makeScale(0, 0, 0)); o.lens.instanceMatrix.needsUpdate = true; }
    if (o.bulb) o.bulb.visible = false;
    const piv = new THREE.Group(); piv.position.set(o.x, 0, o.z); this._add(piv);
    const L = lampArt(), pole = new THREE.Mesh(L.pole, M.pole); pole.rotation.y = o.yaw || 0; pole.position.y = 2.75; piv.add(pole);
    const lens = new THREE.Mesh(L.lens, L.lensMat); lens.rotation.y = o.yaw || 0; lens.position.y = 2.75; piv.add(lens);
    const axis = new THREE.Vector3(away.z, 0, -away.x), st = { th: 0, w: 0.2, done: false };
    this.anims.push({ t: 0, dur: 2.4, f: (k, dt) => {
      if (st.done) return;
      st.w += 3.5 * Math.sin(Math.min(st.th + 0.15, 1.6)) * dt; st.th += st.w * dt;
      if (st.th >= 1.5) { st.th = 1.5; st.w *= -0.3; if (Math.abs(st.w) < 0.3) st.done = true; }
      piv.quaternion.setFromAxisAngle(axis, st.th);
    }, done: () => {} });
    this.scorch(o.x, o.z, 1.6);
    this.fire(new THREE.Vector3(o.x + away.x * 4.5, 0.4, o.z + away.z * 4.5), { dur: 10, size: 0.5, glow: false });
    if (!instant) {
      this.g.particles.emit(new THREE.Vector3(o.x, 5.3, o.z), this.lite ? 20 : 40, { speed: 4, up: 3, colors: ['#fff6c8', '#ffe27a', '#8fd0ff'], life: 0.9, gravity: 12, drag: 0.4, shape: 'dot', size: 0.3 });
      this.g.particles.emit(new THREE.Vector3(o.x, 0.6, o.z), this.lite ? 20 : 36, { speed: 6, up: 5, colors: ['#ffd23a', '#ff9a2e'], life: 0.9, gravity: 12, drag: 0.4, shape: 'dot', size: 0.35 });
      this.g.app.audio.pole?.();
    }
  }

  /** a hay bale bursts into straw and burns */
  hay(o, { seed = 1, instant = false } = {}) {
    if (o.blown) return; o.blown = true;
    const R = this._rnd(seed), M = mats();
    if (o.node) o.node.visible = false;
    for (let i = 0; i < (this.lite ? 6 : 12); i++) {
      const dir = new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize(), s = 0.12 + R() * 0.2;
      this.piece('box', M.straw, new THREE.Vector3(s * 1.8, s * 0.5, s), new THREE.Vector3(o.x, 0.8, o.z), new THREE.Quaternion().random(), dir.multiplyScalar(3 + R() * 6).add(new THREE.Vector3(0, 4 + R() * 4, 0)), new THREE.Vector3(R() * 9 - 4.5, R() * 9 - 4.5, R() * 9 - 4.5), { lay: 'flat', e: 0.3 });
    }
    const ash = new THREE.Mesh(geo().cyl, M.char); ash.scale.set(0.95, 0.3, 0.95); ash.position.set(o.x, 0.15, o.z); this._add(ash);
    this.scorch(o.x, o.z, 2);
    this.fire(new THREE.Vector3(o.x, 0.7, o.z), { dur: 30, size: 0.9 });
    if (!instant) {
      this.g.particles.emit(new THREE.Vector3(o.x, 0.9, o.z), this.lite ? 30 : 60, { speed: 5, up: 5, colors: ['#d4b45a', '#b89a48', '#ffb347'], life: 1.8, gravity: 5, drag: 0.8, spread: 2, shape: 'fleck', size: 1.1 });
      this._flashes(new THREE.Vector3(o.x, 0.8, o.z), 0.6, { mine: false, near: this._near(o.x, o.z) * 0.6 });
    }
  }

  /** a house takes the hit: bricks, shingles and window glass blow out, the front burns for a while (the house itself stays) */
  house(o, fromX, fromZ, { seed = 1, instant = false } = {}) {
    if (o.blown) return; o.blown = true;
    const R = this._rnd(seed), M = mats();
    const dir0 = new THREE.Vector3(fromX - o.x, 0, fromZ - o.z); if (dir0.lengthSq() < 1e-4) dir0.set(1, 0, 0); dir0.normalize();
    const hp = new THREE.Vector3(o.x + dir0.x * (o.r || 2), 1.2, o.z + dir0.z * (o.r || 2));
    for (let i = 0; i < (this.lite ? 10 : 20); i++) {
      const mat = [M.brick, M.brick2, M.brick, M.trim, M.shingle, M.wood][i % 6], s = 0.15 + R() * 0.3;
      const dir = new THREE.Vector3(dir0.x + (R() - 0.5) * 1.6, 0, dir0.z + (R() - 0.5) * 1.6).normalize();
      this.piece('box', mat, new THREE.Vector3(s * (1 + R()), s * 0.6, s), hp.clone().add(new THREE.Vector3((R() - 0.5), R() * 1.4, (R() - 0.5))), new THREE.Quaternion().random(), dir.multiplyScalar(3 + R() * 8).add(new THREE.Vector3(0, 4 + R() * 7, 0)), new THREE.Vector3(R() * 10 - 5, R() * 10 - 5, R() * 10 - 5), { lay: 'flat', e: 0.3 });
    }
    for (let i = 0; i < 4; i++) {
      const dir = dir0.clone().add(new THREE.Vector3(R() - 0.5, 0, R() - 0.5)).normalize();
      this.piece('plane', M.glass, new THREE.Vector3(0.5 + R() * 0.4, 0.5 + R() * 0.4, 1), hp.clone().add(new THREE.Vector3(0, R(), 0)), new THREE.Quaternion().random(), dir.multiplyScalar(3 + R() * 4).add(new THREE.Vector3(0, 4 + R() * 3, 0)), new THREE.Vector3(R() * 8, R() * 8, R() * 8), { lay: 'flat', e: 0.2 });
    }
    this.scorch(hp.x, hp.z, 3.2);
    this.fire(new THREE.Vector3(hp.x - dir0.x * 0.6, 0.6, hp.z - dir0.z * 0.6), { dur: 30, size: 1.1 });
    if (!instant) {
      this._flashes(hp, 0.9, { mine: false, near: this._near(hp.x, hp.z) * 0.7 });
      this._particles(hp, 0.9);
    }
  }

  /** flames and smoke without the blast (things near the explosion that catch) */
  ignite(x, y, z, dur = 14, size = 0.7) { this.fire(new THREE.Vector3(x, y, z), { dur, size, glow: true }); }

  /** hot pieces leave a short trail of sparks and smoke while they fly */
  _trail(p, dt) {
    p.tacc = (p.tacc || 0) + dt;
    if (p.tacc < 0.05) return;
    p.tacc = 0;
    const P = this.g.particles, q = p.mesh.position, fade = 1 - p.t / 1.8;
    P.emit(q, 1, { speed: 0.4, up: 0.5, colors: ['#ffd66a', '#ff8a2a'], life: 0.5, gravity: 3, drag: 1, spread: 1, shape: 'glow', size: 0.9 * fade + 0.2 });
    if (p.smoky) P.emit(q, 1, { speed: 0.3, up: 0.6, colors: ['#4a3a30', '#3d3530'], life: 2, gravity: -0.5, drag: 0.6, spread: 1, shape: 'dust', size: 2.6 * fade + 0.6, alpha: 0.6 });
  }

  // ------------------------------------------------------------ every frame
  update(dt) {
    dt = Math.min(dt, 0.05);
    for (const p of this.pieces) { this._step(p, dt); if (p.trail && !p.rest && p.t < 1.8 && !this.lite) this._trail(p, dt); }
    for (let i = this.anims.length - 1; i >= 0; i--) {
      const a = this.anims[i]; a.t += dt;
      if (a.t < 0) continue;
      const k = Math.min(1, a.t / a.dur); a.f(k, dt);
      if (a.t >= a.dur) { a.done(); this.anims.splice(i, 1); }
    }
    const P = this.g.particles, now = performance.now() / 1000;
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.t += dt;
      if (f.t > f.dur + 25) { if (f.sprite) { this.group.remove(f.sprite); f.sprite.material.dispose(); } if (f.pool) { this.group.remove(f.pool); f.pool.material.dispose(); } this.fires.splice(i, 1); continue; }
      const burn = Math.max(0, 1 - f.t / f.dur), k = Math.pow(burn, 0.7);
      if (f.follow) f.pos.copy(f.follow.position);
      if (f.sprite) {
        const fl = 0.8 + 0.2 * Math.sin(now * 17 + f.seed) * Math.sin(now * 9.3 + f.seed * 2);
        f.sprite.position.set(f.pos.x, f.pos.y + 0.6 * f.size, f.pos.z); f.sprite.scale.setScalar(3.4 * f.size * (0.5 + 0.5 * k) * fl); f.sprite.material.opacity = 0.75 * Math.min(1, k * 1.5) * fl;
        if (f.pool) { f.pool.scale.set(5 * f.size * (0.6 + 0.4 * k) * fl, 5 * f.size * (0.6 + 0.4 * k) * fl, 1); f.pool.material.opacity = 0.36 * k; }
      }
      f.acc += dt;
      const step = (this.lite ? 0.12 : 0.07) / (0.5 + 0.5 * Math.max(k, 0.25));
      if (f.acc < step) continue;
      f.acc = 0;
      const p = this._p.set(f.pos.x, f.pos.y, f.pos.z);
      if (burn > 0.02) P.emit(p, (k > 0.5 ? 3 : 1) * (this.lite ? 1 : 1), { speed: 0.7 * f.size, up: 3.2, colors: ['#ffe08a', '#ffb347', '#ff8a2a', '#ff5a1a'], life: 0.75, gravity: -3.5, drag: 1.1, spread: 4 * f.size, shape: 'glow', size: 2.2 * f.size });
      if (f.smoke) { p.y += 0.7 * f.size; P.emit(p, 1, { speed: 0.6, up: 2.4, colors: ['#4a3a30', '#3d3530', '#5a4636', '#2f2b29'], life: 4.5, gravity: -0.5, drag: 0.5, spread: 3 * f.size, shape: 'dust', size: 6 * f.size * (0.5 + 0.5 * Math.max(k, 0.3)), alpha: 0.55 * (0.4 + 0.6 * Math.max(k, 0.3)) }); }
    }
  }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const f of this.fires) { f.sprite?.material.dispose(); f.pool?.material.dispose(); }
    this.pieces.length = this.fires.length = this.anims.length = 0;
    this.flashEl?.remove();
  }
}
