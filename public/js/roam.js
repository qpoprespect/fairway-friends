// Free roam between shots on golf holes: walk to your ball (or ride a golf cart with the boys) —
// whoever gets to their ball first hits first. Also the beverage-cart girl who restocks your beer.
import * as THREE from 'three';
import { Character } from './character.js';
import { makeTextSprite } from './world.js';
import { cartFx } from './shop.js';
import { metalEnv } from './envmap.js';
import { progress } from './progress.js';

const $ = (id) => document.getElementById(id);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerpAngle = (a, b, t) => a + wrap(b - a) * t;

let COOLER_DECAL = null;
function coolerDecal() {
  if (COOLER_DECAL) return COOLER_DECAL;
  const c = document.createElement('canvas'); c.width = 256; c.height = 102;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.012)'; g.fillRect(0, 0, 256, 102); // (near-invisible fill stops black mip halos round the lettering)
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.font = '900 54px "Alfa Slab One", Impact, "Arial Black", sans-serif'; g.fillText('COLD', 128, 30);
  g.fillStyle = '#ffd23f'; g.font = '900 54px "Alfa Slab One", Impact, "Arial Black", sans-serif'; g.fillText('BREWS', 128, 76);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return (COOLER_DECAL = t);
}

// boardwalk planks: laid across the bridge, with a dark gap, wood grain, colour variation and a nail at each end
let PLANK_TEX = null;
function plankTexture() {
  if (PLANK_TEX) return PLANK_TEX;
  const W = 128, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#3a2a1a'; g.fillRect(0, 0, W, H);
  const n = 8, ph = H / n; // 8 planks per 1.9 m
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const y0 = i * ph + 3, h = ph - 5;
    const l = 40 + rnd() * 12, s = 36 + rnd() * 10, hue = 27 + rnd() * 6;
    g.fillStyle = `hsl(${hue},${s}%,${l}%)`; g.fillRect(2, y0, W - 4, h);
    for (let k = 0; k < 14; k++) { // grain
      g.strokeStyle = `hsla(${hue},${s}%,${l - 12 + rnd() * 6}%,${0.25 + rnd() * 0.3})`; g.lineWidth = 0.6 + rnd();
      const gy = y0 + 1 + rnd() * (h - 2); g.beginPath(); g.moveTo(2, gy); g.bezierCurveTo(W * 0.3, gy + (rnd() - 0.5) * 3, W * 0.7, gy + (rnd() - 0.5) * 3, W - 2, gy + (rnd() - 0.5) * 2); g.stroke();
    }
    g.fillStyle = 'rgba(25,16,8,0.75)'; // nails
    for (const nx of [9, W - 9]) { g.beginPath(); g.arc(nx, y0 + h / 2, 2.2, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(255,235,200,0.12)'; g.fillRect(2, y0, W - 4, 2); // top-edge highlight
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return (PLANK_TEX = t);
}

const WALK = 4.6, SPRINT = 7.8, TURN = 2.6;
const CART_MAX = 13, CART_REV = 4, CART_ACC = 6.5;
const AT_BALL = 4.5;
// seats in cart space (+z forward, +x is the cart's left)
export const SEATS = { driver: [0.3, -0.12], pass: [-0.3, -0.12] };
export const SEAT_Y = 0.62;

// ---------------------------------------------------------------- golf cart mesh
export function buildCart(color = '#ffffff', trim = '#2e7d32', girl = false) {
  const g = new THREE.Group();
  const M = (c, r = 0.5, m = 0) => { const x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); if (m > 0.3) { x.envMap = metalEnv(); x.envMapIntensity = 0.85; } return x; };
  const body = M(color, 0.35), dark = M('#262a2e', 0.7), seat = M(girl ? '#f7f2ea' : '#3b2c22', 0.6), stripe = M(trim, 0.4), chrome = M('#cfd5da', 0.25, 0.8);
  const box = (w, h, d, m, x, y, z) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.castShadow = true; g.add(me); return me; };
  // chassis & body
  box(1.2, 0.12, 2.3, dark, 0, 0.3, 0);
  box(1.26, 0.42, 0.62, body, 0, 0.55, 0.85); // front cowl
  box(1.28, 0.08, 0.64, stripe, 0, 0.78, 0.85);
  box(1.26, 0.3, 0.9, body, 0, 0.47, -0.55); // rear deck
  // bench seat as two cushions with a split, and a stitched-looking back
  for (const sx of [-0.295, 0.295]) {
    box(0.55, 0.12, 0.5, seat, sx, SEAT_Y - 0.06, -0.12);
    box(0.55, 0.46, 0.1, seat, sx, SEAT_Y + 0.25, -0.4).rotation.x = -0.08;
  }
  box(1.18, 0.02, 0.9, dark, 0, 0.375, 0.02); // floor mat
  // body details: bumper, lights, fenders, side trim
  box(1.32, 0.09, 0.1, chrome, 0, 0.36, 1.2);
  box(1.3, 0.05, 0.05, stripe, 0, 0.62, 1.16);
  const lamp = new THREE.MeshStandardMaterial({ color: '#fff6cf', emissive: '#fff0a8', emissiveIntensity: 0.6, roughness: 0.3 });
  const tail = new THREE.MeshStandardMaterial({ color: '#b3141e', emissive: '#7a0a10', emissiveIntensity: 0.5, roughness: 0.4 });
  for (const sx of [-0.45, 0.45]) { box(0.22, 0.1, 0.05, lamp, sx, 0.62, 1.18); box(0.16, 0.1, 0.05, tail, sx, 0.52, -1.02); }
  for (const [x, z] of [[0.58, 0.78], [-0.58, 0.78], [0.58, -0.78], [-0.58, -0.78]]) box(0.2, 0.05, 0.62, body, x * 1.04, 0.5, z);
  box(0.04, 0.1, 1.9, stripe, 0.64, 0.5, 0); box(0.04, 0.1, 1.9, stripe, -0.64, 0.5, 0);
  // roof
  const postGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.35, 6);
  for (const [x, z] of [[0.58, 0.62], [-0.58, 0.62], [0.58, -0.62], [-0.58, -0.62]]) { const p = new THREE.Mesh(postGeo, chrome); p.position.set(x, 1.3, z); g.add(p); }
  box(1.36, 0.06, 1.75, girl ? M('#ff6fae', 0.5) : body, 0, 1.98, 0);
  // windshield
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.7), new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.25, roughness: 0.05, side: THREE.DoubleSide }));
  ws.position.set(0, 1.55, 0.66); ws.rotation.x = -0.08; g.add(ws);
  // steering wheel (driver side)
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.02, 6, 16), dark);
  wheel.position.set(SEATS.driver[0], 1.05, 0.42); wheel.rotation.x = -1.0; g.add(wheel);
  g.userData.steer = wheel;
  // wheels
  const tyre = new THREE.CylinderGeometry(0.23, 0.23, 0.17, 18);
  tyre.rotateZ(Math.PI / 2);
  const tyreMat = M('#15171a', 0.95);
  const hubGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.175, 12).rotateZ(Math.PI / 2);
  const capGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8).rotateZ(Math.PI / 2);
  g.userData.wheels = [];
  for (const [x, z] of [[0.58, 0.78], [-0.58, 0.78], [0.58, -0.78], [-0.58, -0.78]]) {
    const w = new THREE.Mesh(tyre, tyreMat); w.position.set(x, 0.23, z); w.castShadow = true; g.add(w); g.userData.wheels.push(w);
    // silver hub with a darker centre, so you can see the wheel turn
    const hub = new THREE.Mesh(hubGeo, chrome); hub.position.x = Math.sign(x) * 0.02; w.add(hub);
    const cap = new THREE.Mesh(capGeo, dark); cap.position.x = Math.sign(x) * 0.095; w.add(cap);
  }
  if (girl) {
    // beer cooler on the back
    box(0.9, 0.42, 0.5, M('#2f80ed', 0.4), 0, 0.85, -0.75);
    box(0.94, 0.08, 0.54, M('#ffffff', 0.4), 0, 1.08, -0.75);
    box(0.3, 0.05, 0.07, M('#e9edf2', 0.35), 0, 1.15, -0.75); // lid handle
    for (const sx of [-0.12, 0.12]) box(0.05, 0.08, 0.06, M('#e9edf2', 0.35), sx, 1.12, -0.75);
    for (const sx of [-0.43, 0.43]) box(0.05, 0.12, 0.08, M('#c8d0d8', 0.3, 0.6), sx, 1.0, -0.75); // latches
    // "COLD BREWS" painted on the cooler (back and both sides)
    const decal = new THREE.MeshBasicMaterial({ map: coolerDecal(), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const [x, z, ry, w] of [[0, -1.006, Math.PI, 0.78], [-0.456, -0.75, -Math.PI / 2, 0.42], [0.456, -0.75, Math.PI / 2, 0.42]]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.4), decal); d.position.set(x, 0.86, z); d.rotation.y = ry; g.add(d);
    }
  } else {
    // golf bags on the back
    const bag = new THREE.CylinderGeometry(0.13, 0.13, 0.85, 10);
    const sticks = new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4), head = new THREE.SphereGeometry(0.035, 8, 6);
    for (const x of [-0.25, 0.25]) {
      const bagMat = M(x < 0 ? '#1f3b73' : '#7a1f1f', 0.6);
      const b = new THREE.Mesh(bag, bagMat); b.position.set(x, 1.0, -0.82); b.rotation.x = -0.25; b.castShadow = true; g.add(b);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.06), M('#e9e2d0', 0.7)); pocket.position.set(x, 0.86, -0.7); pocket.rotation.x = -0.25; g.add(pocket);
      for (let k = 0; k < 4; k++) { // a few clubs poking out of the top, with head covers
        const st = new THREE.Mesh(sticks, chrome); st.position.set(x + (k - 1.5) * 0.04, 1.5, -0.93 - k * 0.005); st.rotation.set(-0.25 + (k % 2 ? 0.12 : -0.05), 0, (k - 1.5) * 0.05); g.add(st);
        const hd = new THREE.Mesh(head, M(['#d9b24a', '#f4f4f4', '#2c8c4a', '#c8402f'][(k + (x < 0 ? 0 : 2)) % 4], 0.6)); hd.position.set(x + (k - 1.5) * 0.04 + (k - 1.5) * 0.012, 1.76, -1.0 - k * 0.005); g.add(hd);
      }
    }
  }
  g.rotation.order = 'YXZ';
  mergeStatic(g, [...g.userData.wheels, wheel, ws]);
  return g;
}

/** Bake a group's static meshes into one mesh per material (far fewer draw calls and shadow draws).
 *  `keep` are meshes that move on their own (wheels...) and stay separate. */
function mergeStatic(g, keep) {
  const byMat = new Map();
  for (const m of [...g.children]) {
    if (!m.isMesh || keep.includes(m) || m.material.transparent) continue;
    m.updateMatrix();
    const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
    if (!byMat.has(m.material)) byMat.set(m.material, { geos: [], shadow: false });
    const e = byMat.get(m.material);
    e.geos.push(geo); e.shadow ||= m.castShadow;
    g.remove(m);
  }
  for (const [mat, { geos, shadow }] of byMat) {
    const n = geos.reduce((t, q) => t + q.attributes.position.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const q of geos) {
      pos.set(q.attributes.position.array, o * 3);
      if (q.attributes.normal) nor.set(q.attributes.normal.array, o * 3);
      o += q.attributes.position.count;
      q.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = shadow;
    g.add(mesh);
  }
  for (const w of keep) if (w) w.castShadow = false;
}

export class Roam {
  constructor(game) {
    this.game = game;
    this.myId = game.myId;
    this.pos = {}; // pid -> { x, z, yaw, sp, rx, rz, ryaw, rsp, known, doneSet }
    this.carts = [];
    this.lastSend = 0;
    this.lastSent = '';
    this.readySent = null;
    this.camYaw = 0;
    this.girl = null;
  }

  // ---------------------------------------------------------------- lifecycle
  get field() { return this.game.field; }
  get snap() { return this.game.snap; }
  enabled() { return !!(this.snap && this.snap.roam && this.field && this.field.kind !== 'mini' && this.snap.state === 'playing'); }

  /** New hole: carts back at the tee, everyone standing beside the tee box. */
  reset() {
    this.dispose();
    this.pos = {};
    this.readySent = null;
    this.rizzCool = 0;
    if (!this.snap || !this.snap.roam || this.field.kind === 'mini') return;
    const f = this.field, t = f.pointAt(1);
    const order = this.snap.order;
    order.forEach((pid, k) => {
      const lat = -(4.5 + k * 1.4), back = 2.5;
      const x = f.tee.x - t.dx * back + t.nx * lat, z = f.tee.z - t.dz * back + t.nz * lat;
      const yaw = Math.atan2(f.tee.x - x, f.tee.z - z);
      this.pos[pid] = { x, z, yaw, sp: 0, rx: x, rz: z, ryaw: yaw, rsp: 0 };
    });
    // everyone gets their own cart in their colour, parked in a row on the other side of the tee
    order.forEach((pid, i) => {
      if (i >= 8) return;
      const lat = 5 + i * 2.4, back = 1 + i * 0.5;
      const x = f.tee.x - t.dx * back + t.nx * lat, z = f.tee.z - t.dz * back + t.nz * lat;
      const yaw = Math.atan2(t.dx, t.dz);
      const mesh = buildCart(this.game.playerColor(pid), '#ffffff');
      const gear = this.game.gear(pid).cart;
      if (gear === 'cart-monster') mesh.scale.setScalar(1.3); // lifted, big tyres energy
      if (gear === 'cart-turbo') {
        // a spoiler and a racing stripe
        const red = new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.4 });
        const sp = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.32), red); sp.position.set(0, 1.25, -1.15); mesh.add(sp);
        for (const sx of [-0.5, 0.5]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.05), red); leg.position.set(sx, 1.08, -1.12); mesh.add(leg); }
      }
      this.game.scene.add(mesh);
      this.carts.push({ id: i, owner: pid, x, z, yaw, sp: 0, rx: x, rz: z, ryaw: yaw, driver: null, pass: null, mesh, roll: 0, tip: null });
    });
    this.knocked = {};
    this._buildBeacon();
    // resync: positions and carts from the server
    for (const [pid, p] of Object.entries(this.snap.pos || {})) if (this.pos[pid]) Object.assign(this.pos[pid], { x: p.x, z: p.z, yaw: p.yaw, rx: p.x, rz: p.z, ryaw: p.yaw });
    for (const c of Object.values(this.snap.carts || {})) this.onCart(c, true);
    this._buildGirl();
  }

  dispose() {
    for (const c of this.carts) { c.mesh.parent?.remove(c.mesh); c.mesh.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.carts = [];
    if (this.beacon) { this.beacon.parent?.remove(this.beacon); this.beacon = null; }
    if (this.bridges) { this.bridges.parent?.remove(this.bridges); this.bridges.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); this.bridges = null; }
    if (this.girl) { this.girl.cart.parent?.remove(this.girl.cart); this.girl.ch.dispose(); this.girl = null; }
  }

  // ---------------------------------------------------------------- where's my ball?
  _buildBeacon() {
    const col = this.game.playerColor(this.myId);
    const g = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 30, 8, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.y = 15;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 32), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
    const tag = makeTextSprite('⛳ your ball', { color: '#fff', border: col, size: 34, scale: 0.028 });
    tag.position.y = 3.2;
    g.add(beam, ring, tag);
    g.visible = false;
    g.userData.ring = ring; g.userData.tag = tag;
    this.game.scene.add(g);
    this.beacon = g;
  }

  // ---------------------------------------------------------------- ramming
  /** tip / knock events (sent to everyone, including whoever did the ramming) */
  onAct(m) {
    const g = this.game, now = performance.now();
    if (m.act === 'tip') {
      const c = this.carts.find((q) => q.id === m.target);
      if (!c) return;
      if (c.driver === g.myId || c.pass === g.myId) progress.bump('crashes'); // your cart got wrecked
      if (m.playerId === g.myId) { progress.unlock('tipper'); progress.bump('crashes'); }
      const sideSign = Math.sin(m.dir - c.ryaw) >= 0 ? -1 : 1;
      c.tip = { t0: now, side: sideSign };
      c.sp = 0; c.x = c.rx; c.z = c.rz; c.yaw = c.ryaw;
      for (const seat of ['driver', 'pass']) {
        const pid = c[seat];
        if (!pid) continue;
        c[seat] = null;
        const p = this.pos[pid];
        if (p) {
          const off = (seat === 'driver' ? 1 : -1) * 1.6 * -sideSign;
          const cy = Math.cos(c.ryaw), sy = Math.sin(c.ryaw);
          p.x = p.rx = c.rx + off * cy; p.z = p.rz = c.rz - off * sy; p.sp = 0;
        }
        this._knock(pid, m.dir, 0.8);
        if (pid === this.myId) this._sendMove(true);
      }
      if (m.playerId === this.myId) g.flash('💥 Tipped them over!', 'good');
      g.hl(75, `💥 ${g.playerName(m.playerId)} tipped ${c.owner === m.playerId ? 'their own' : g.playerName(c.owner) + "'s"} cart`, { frames: 10 });
      g.particles.emit(new THREE.Vector3(c.rx, f0(this.field, c.rx, c.rz) + 0.6, c.rz), 30, { speed: 3, up: 2, colors: ['#8a7a5a', '#6bbf4a', '#cccccc'], life: 1, spread: 2, shape: 'dust', size: 3, alpha: 0.8 });
      g.app.audio.splash?.();
      g.shake = Math.max(g.shake, 0.3);
    } else if (m.act === 'slip') {
      this._knock(m.playerId, m.dir || 0, 0.6); // a friend went down (banana peel etc)
    } else if (m.act === 'slap') {
      this._startSlap(m.playerId);
    } else if (m.act === 'knock') {
      this._knock(m.target, m.dir, 2.4);
      if (m.playerId === this.myId) g.flash('🚗💨 Ran them over!', 'good');
      g.hl(70, `🚗💨 ${g.playerName(m.playerId)} ran over ${g.playerName(m.target)}`, { frames: 10 });
      if (m.target === this.myId) g.flash(`${g.playerName(m.playerId)} ran you over 😵`, 'bad');
    }
  }

  _knock(pid, dir, push) {
    const p = this.pos[pid];
    this.knocked[pid] = performance.now() + 2600;
    const ch = this.game.chars.get(pid);
    if (ch) ch.blackout();
    if (p && pid === this.myId) {
      const nx = p.x + Math.sin(dir) * push, nz = p.z + Math.cos(dir) * push;
      if (this._walkable(nx, nz)) { p.x = p.rx = nx; p.z = p.rz = nz; }
      p.yaw = p.ryaw = dir + Math.PI;
      this._sendMove(true);
    }
  }
  isKnocked(pid) { return (this.knocked?.[pid] || 0) > performance.now(); }

  // ---------------------------------------------------------------- the beer cart girl
  _buildGirl() {
    const cart = buildCart('#ff8cc6', '#ffffff', true);
    const ch = new Character({ character: 'bree', hat: 'visor', hatColor: '#ff6fae', pattern: 'solid', shirt: '#ffffff', pants: '#2b2b2b', club: 'classic', ball: 'white' });
    ch.club.visible = false;
    ch.driving = true;
    ch.setState('sit');
    this.game.scene.add(cart, ch.root);
    this.girl = { cart, ch, x: 0, z: 0, yaw: 0, sp: 0 };
    this._buildBridges();
    this._girlPose(this.game.net.serverNow() / 1000);
  }

  /** Deterministic route (same on every screen): stop, wait, drive to the next stop along the cart path. */
  _girlPose(t) {
    const f = this.field, g = this.girl;
    const stops = [0.22, 0.45, 0.68, 0.9, 0.68, 0.45];
    const WAIT = 28, DRIVE = 14, leg = WAIT + DRIVE;
    const cyc = ((t % (leg * stops.length)) + leg * stops.length) % (leg * stops.length);
    const i = Math.floor(cyc / leg), u = cyc - i * leg;
    const a = stops[i], b = stops[(i + 1) % stops.length];
    const k = u < WAIT ? 0 : (u - WAIT) / DRIVE;
    const e = k * k * (3 - 2 * k);
    const s = (a + (b - a) * e) * f.length;
    const p = f.pointAt(s);
    const lat = this._girlLat(s);
    const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
    const fwd = b >= a ? 1 : -1;
    g.sp = u < WAIT ? 0 : 1;
    g.x = x; g.z = z;
    g.yaw = Math.atan2(p.dx * fwd, p.dz * fwd);
  }

  /** Cart path offset from the fairway centre at distance s: the nearest side that's dry land, smoothed. */
  _girlLat(s) {
    const f = this.field;
    if (!this._girlPath || this._girlPath.f !== f) {
      const step = 2, n = Math.ceil(f.length / step) + 1;
      const raw = new Float32Array(n);
      const b = f.bounds;
      const dry = (x, z) => x > b.minX + 3 && x < b.maxX - 3 && z > b.minZ + 3 && z < b.maxZ - 3 &&
        [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].every(([dx, dz]) => { const su = f.surface(x + dx, z + dz); return su !== 'water' && su !== 'sand' && su !== 'green'; });
      const offs = [15, 18, 12, 22, 26, 9, 30, 34];
      // pick the side of the hole with the most dry cart path, and stay on it
      let best = 1, bestDry = -1;
      for (const sg of [1, -1]) {
        let d = 0;
        for (let i = 0; i < n; i += 2) { const p = f.pointAt(i * step); if (offs.some((o) => dry(p.x + p.nx * sg * o, p.z + p.nz * sg * o))) d++; }
        if (d > bestDry) { bestDry = d; best = sg; }
      }
      let prev = 15 * best;
      for (let i = 0; i < n; i++) {
        const p = f.pointAt(i * step);
        // dry spot on our side, nearest to where she is (creeks that cross the hole get a bridge)
        const c = offs.map((o) => o * best).sort((a, b2) => Math.abs(a - prev) - Math.abs(b2 - prev)).find((o) => dry(p.x + p.nx * o, p.z + p.nz * o));
        raw[i] = prev = c ?? prev;
      }
      // smooth the changes so she swings wide around ponds and bunkers
      let sm = raw;
      for (const R of [8, 8]) {
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) { let t = 0, w = 0; for (let k = -R; k <= R; k++) { const jj = Math.min(n - 1, Math.max(0, i + k)); const wt = R + 1 - Math.abs(k); t += sm[jj] * wt; w += wt; } out[i] = t / w; }
        // smoothing must never pull her into the water: keep whichever is farther out
        for (let i = 0; i < n; i++) { const p = f.pointAt(i * step); if (!dry(p.x + p.nx * out[i], p.z + p.nz * out[i])) out[i] = Math.abs(raw[i]) > Math.abs(out[i]) ? raw[i] : out[i]; }
        sm = out;
      }
      this._girlPath = { f, step, sm };
    }
    const { step, sm } = this._girlPath;
    const u = Math.max(0, Math.min(sm.length - 1.001, s / step)), i = Math.floor(u), k = u - i;
    return sm[i] + (sm[i + 1] - sm[i]) * k;
  }

  /** Ground height for the cart path: on a bridge where it crosses water. */
  _pathY(x, z) {
    const f = this.field, h = f.height(x, z);
    return f.surface(x, z) === 'water' ? Math.max(h, f.waterLevelAt(x, z) + 0.35) : h;
  }

  /** Wooden bridges wherever her route crosses water. */
  _buildBridges() {
    const f = this.field, g = new THREE.Group();
    const plank = new THREE.MeshStandardMaterial({ color: '#ffffff', map: plankTexture(), roughness: 0.85 }), rail = new THREE.MeshStandardMaterial({ color: '#5e4127', roughness: 0.9 });
    const spans = (this.bridgeSpans = []);
    const span = (a, b, wide = 2.8) => {
      const ext = 3, len = Math.hypot(b.x - a.x, b.z - a.z) + ext * 2;
      if (len < 8) return;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      let y = -Infinity;
      for (let k = 0; k <= 10; k++) y = Math.max(y, this._pathY(a.x + (b.x - a.x) * k / 10, a.z + (b.z - a.z) * k / 10));
      y -= 0.02;
      // a real boardwalk: laid planks with gaps and nail heads, stringers underneath, and posts with a handrail
      const br = new THREE.Group();
      br.position.set(mx, y, mz); br.rotation.y = yaw;
      const deckGeo = new THREE.BoxGeometry(wide, 0.14, len);
      const uv = deckGeo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / 1.9);
      const deck = new THREE.Mesh(deckGeo, [rail, rail, plank, rail, rail, rail]);
      deck.position.y = -0.07; deck.castShadow = deck.receiveShadow = true; br.add(deck);
      for (const sd of [-wide / 2 + 0.12, wide / 2 - 0.12, 0]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, len), rail);
        beam.position.set(sd, -0.27, 0); beam.castShadow = true; br.add(beam);
      }
      const nPost = Math.max(2, Math.round(len / 2.2)), gap = len / (nPost - 1);
      for (const sd of [-wide / 2 + 0.06, wide / 2 - 0.06]) {
        for (let k = 0; k < nPost; k++) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), rail);
          post.position.set(sd, 0.45, -len / 2 + k * gap); post.castShadow = true; br.add(post);
        }
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, len), plank);
        top.position.set(sd, 0.96, 0); br.add(top);
        const mid = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, len), rail);
        mid.position.set(sd, 0.55, 0); br.add(mid);
      }
      g.add(br);
      spans.push({ mx, mz, yaw, half: len / 2, w: wide / 2 + 0.3 });
    };
    // 1) where the cart path crosses a creek
    const lo = 0.2 * f.length, hi = 0.9 * f.length;
    let run = null;
    const flush = () => { if (run) span(run[0], run[run.length - 1]); run = null; };
    for (let s = lo; s <= hi; s += 1) {
      const p = f.pointAt(s), lat = this._girlLat(s);
      const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      if (f.surface(x, z) === 'water') (run ||= []).push({ x, z });
      else flush();
    }
    flush();
    // 2) a footbridge straight across every pond, running the way the hole plays
    const b = f.bounds, step = 2;
    const nx = Math.ceil((b.maxX - b.minX) / step), nz = Math.ceil((b.maxZ - b.minZ) / step);
    const wet = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) wet[i * nz + j] = f.surface(b.minX + i * step, b.minZ + j * step) === 'water' ? 1 : 0;
    for (let k = 0; k < wet.length; k++) {
      if (!wet[k] || seen[k]) continue;
      const q = [k]; seen[k] = 1;
      let sx = 0, sz = 0, n = 0;
      while (q.length) {
        const c = q.pop(), i = Math.floor(c / nz), j = c % nz;
        sx += b.minX + i * step; sz += b.minZ + j * step; n++;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj, kk = ii * nz + jj;
          if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && wet[kk] && !seen[kk]) { seen[kk] = 1; q.push(kk); }
        }
      }
      if (n < 5) continue;
      const cx = sx / n, cz = sz / n;
      if (spans.some((sp) => this._onSpan(sp, cx, cz, 6))) continue; // the cart bridge already crosses it
      // direction of play nearest the pond
      let bestS = 0, bd = Infinity;
      for (let s2 = 0; s2 <= f.length; s2 += 3) { const p = f.pointAt(s2), d = Math.hypot(p.x - cx, p.z - cz); if (d < bd) { bd = d; bestS = s2; } }
      const pp = f.pointAt(bestS);
      const dl = Math.hypot(pp.dx, pp.dz) || 1, dx = pp.dx / dl, dz = pp.dz / dl;
      if (f.surface(cx, cz) !== 'water') continue; // odd-shaped pond: skip rather than build into the grass
      const reach = (sg) => { let t = 0; while (t < 120 && f.surface(cx + dx * sg * t, cz + dz * sg * t) === 'water') t += 0.5; return { x: cx + dx * sg * t, z: cz + dz * sg * t }; };
      span(reach(-1), reach(1), 2.4);
    }
    // 3) any dry land you still can't get to from the tee (an island green...): a footbridge from the nearest shore
    for (let pass = 0; pass < 8; pass++) {
      const cell = (i, j) => [b.minX + i * step, b.minZ + j * step];
      const ok = new Uint8Array(nx * nz), got = new Uint8Array(nx * nz);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const [x, z] = cell(i, j); ok[i * nz + j] = this._walkable(x, z) ? 1 : 0; }
      const ti = Math.round((f.tee.x - b.minX) / step), tj = Math.round((f.tee.z - b.minZ) / step);
      const q = [ti * nz + tj];
      if (!ok[q[0]]) break;
      got[q[0]] = 1;
      while (q.length) {
        const c = q.pop(), i = Math.floor(c / nz), j = c % nz;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj, kk = ii * nz + jj;
          if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && ok[kk] && !got[kk]) { got[kk] = 1; q.push(kk); }
        }
      }
      // the biggest island left (small specks aren't worth a bridge)
      const done = new Uint8Array(nx * nz);
      let best = null;
      for (let k = 0; k < ok.length; k++) {
        if (!ok[k] || got[k] || done[k]) continue;
        const comp = [k], qq = [k]; done[k] = 1;
        while (qq.length) {
          const c = qq.pop(), i = Math.floor(c / nz), j = c % nz;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ii = i + di, jj = j + dj, kk = ii * nz + jj;
            if (ii >= 0 && jj >= 0 && ii < nx && jj < nz && ok[kk] && !got[kk] && !done[kk]) { done[kk] = 1; comp.push(kk); qq.push(kk); }
          }
        }
        if (comp.length >= 3 && (!best || comp.length > best.length)) best = comp;
      }
      if (!best) break;
      // shortest hop from the mainland's shore to the island
      const shore = [];
      for (let k = 0; k < got.length; k++) if (got[k]) { const i = Math.floor(k / nz), j = k % nz; if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => { const ii = i + di, jj = j + dj; return ii >= 0 && jj >= 0 && ii < nx && jj < nz && !ok[ii * nz + jj]; })) shore.push(k); }
      let bd = Infinity, A = null, B = null;
      for (const k of best) { const [x, z] = cell(Math.floor(k / nz), k % nz); for (const s2 of shore) { const [x2, z2] = cell(Math.floor(s2 / nz), s2 % nz); const d = (x - x2) ** 2 + (z - z2) ** 2; if (d < bd) { bd = d; A = { x: x2, z: z2 }; B = { x, z }; } } }
      if (!A) break;
      const n0 = spans.length;
      span(A, B, 2.8);
      if (spans.length === n0) break;
    }
    this.game.scene.add(g);
    this.bridges = g;
  }
  _onSpan(sp, x, z, pad = 0) {
    const dx = x - sp.mx, dz = z - sp.mz;
    const along = dx * Math.sin(sp.yaw) + dz * Math.cos(sp.yaw), across = dx * Math.cos(sp.yaw) - dz * Math.sin(sp.yaw);
    return Math.abs(along) <= sp.half + pad && Math.abs(across) <= sp.w + pad;
  }
  onBridge(x, z) { return (this.bridgeSpans || []).some((sp) => this._onSpan(sp, x, z)); }

  nearGirl(x, z) { return this.girl && !this.girl.slap && !this.cutOff() && Math.hypot(this.girl.x - x, this.girl.z - z) < 5.5; }
  /** She slapped me this hole: she won't serve me again till the next hole. */
  cutOff() { return this.snap?.slapped === this.myId; }

  /** The cart girl had enough: she hops out, walks up, slaps them, and drives off. Played on every screen. */
  _startSlap(pid) {
    const g = this.game, gl = this.girl;
    if (this.snap) { this.snap.slapped = pid; this.snap.slapUsed = pid; }
    if (pid === this.myId) { g.beer?._closeRizz(); g.flash('😳 Uh oh… she\'s getting out of the cart', 'bad'); }
    g.hl(95, `🖐️ The cart girl SLAPPED ${g.playerName(pid)}`, { frames: 14, every: 220, delay: 200 });
    if (!gl) return;
    gl.slap = { pid, t0: performance.now(), hit: false, x: gl.x, z: gl.z, yaw: gl.yaw };
  }

  /** Cart girl's slap scene (cart parked, her on foot). Returns true while it's playing. */
  _updateSlap(dt) {
    const g = this.game, gl = this.girl, sl = gl?.slap;
    if (!sl) return false;
    const t = (performance.now() - sl.t0) / 1000;
    const OUT = 0.9, SLAP = 0.75, BACK = 0.9, END = OUT + SLAP + 0.9 + BACK;
    gl.x = sl.x; gl.z = sl.z; gl.yaw = sl.yaw; gl.sp = 0;
    const f = this.field;
    gl.cart.position.set(gl.x, this._pathY(gl.x, gl.z), gl.z);
    this._tilt(gl.cart, gl.x, gl.z, gl.yaw);
    const [sx, sz] = SEATS.driver;
    const cy = Math.cos(gl.yaw), sy = Math.sin(gl.yaw);
    const seat = { x: gl.x + sz * sy + sx * cy, z: gl.z + sz * cy - sx * sy };
    const v = this.pos[sl.pid];
    const vx = v ? v.rx : seat.x, vz = v ? v.rz : seat.z;
    const d = Math.hypot(vx - seat.x, vz - seat.z) || 1;
    const stand = { x: vx - (vx - seat.x) / d * 0.75, z: vz - (vz - seat.z) / d * 0.75 }; // arm's length from them
    const ch = gl.ch;
    let p, yaw;
    if (t < OUT) { const k = t / OUT; p = { x: seat.x + (stand.x - seat.x) * k, z: seat.z + (stand.z - seat.z) * k }; yaw = Math.atan2(stand.x - seat.x, stand.z - seat.z); ch.driving = false; ch.setState('walk'); }
    else if (t < OUT + SLAP + 0.9) {
      p = stand; yaw = Math.atan2(vx - stand.x, vz - stand.z);
      ch.setState(t < OUT + SLAP ? 'slap' : 'idle');
      if (!sl.hit && t > OUT + 0.42) {
        sl.hit = true;
        if (sl.pid === this.myId) this.leaveCart(); // (slapped right out of your seat)
        this._knock(sl.pid, yaw, 1.3);
        g.app.audio.splash?.();
        g.shake = Math.max(g.shake || 0, sl.pid === this.myId ? 0.45 : 0.15);
        g.showEmote?.(sl.pid, '🖐️');
        if (sl.pid === this.myId) g.bigText('SLAPPED 🖐️😵', 'bad', 'The cart girl is done with you — no more beers from her this hole');
        else g.flash(`🖐️ The cart girl SLAPPED ${g.playerName(sl.pid)}! (she's still serving everyone else)`, '');
      }
    } else if (t < END) { const k = (t - OUT - SLAP - 0.9) / BACK; p = { x: stand.x + (seat.x - stand.x) * k, z: stand.z + (seat.z - stand.z) * k }; yaw = Math.atan2(seat.x - stand.x, seat.z - stand.z); ch.setState('walk'); }
    else { gl.slap = null; ch.driving = true; ch.setState('sit'); return false; }
    ch.root.position.set(p.x, f.height(p.x, p.z), p.z);
    ch.root.rotation.y = yaw; ch.root.rotation.z = 0;
    ch.update(dt);
    return true;
  }

  // ---------------------------------------------------------------- whose position the roam system owns
  /** Is this golfer free to roam right now (i.e. not addressing / swinging)? */
  roaming(pid) {
    if (!this.enabled() || !this.pos[pid]) return false;
    const g = this.game;
    const sb = this.snap.balls[pid];
    if (!sb) return false;
    if (g.playback && g.playback.pid === pid) return false;
    if (g.turn === pid && !sb.done && g.turnShotDone !== pid) return false;
    return true;
  }
  /** Everyone has teed off (until then, we all watch the tee shots). */
  teeDone() {
    const s = this.snap;
    return !!s && s.order.every((pid) => { const b = s.balls[pid]; return !b || b.done || b.pos || (b.strokes > 0 && s.turn !== pid); });
  }
  meRoaming() { return !this.game.finished && !this.game.beer?.died && this.roaming(this.myId) && !this.game.paused && this.teeDone(); } // (dead: you spectate)

  /** Called while a golfer addresses their ball: that's where they'll start walking from. */
  noteAt(pid, x, z, yaw) {
    const p = this.pos[pid];
    if (!p) return;
    Object.assign(p, { x, z, yaw, sp: 0, rx: x, rz: z, ryaw: yaw, rsp: 0 });
    if (pid === this.myId) this.camYaw = yaw;
  }

  // ---- hooks for pickups / power-ups
  /** Where I am: { x, z, yaw, cart } (cart = the cart object I'm in, or null). */
  myPos() { const me = this.pos[this.myId]; return me ? { x: me.x, z: me.z, yaw: me.yaw, cart: this.cartOf(this.myId) } : null; }
  /** Speed boost (nitro): carts x1.6 top speed, walking x1.4, for ms. */
  boost(ms = 3000) { this.boostUntil = performance.now() + ms; }
  /** Spin out (banana peel / oil): if driving, the cart stops and spins round twice; if walking, you fall over. */
  spinOut() {
    const c = this.cartOf(this.myId);
    if (c && c.driver === this.myId) { this.spinUntil = performance.now() + 1200; c.spin = 4 * Math.PI; c.sp *= 0.2; }
    else if (!c && this.pos[this.myId]) {
      const dir = this.pos[this.myId].yaw || 0;
      this._knock(this.myId, dir, 0.6);
      this.game.net.send({ t: 'act', act: 'slip', dir: round(dir) });
    }
  }

  /** Blown up (rocket, sky strike): thrown out of any cart and flat on the ground for a few seconds.
   *  `from` = {x,z} of the blast, to fall away from it. Friends see it via the 'slip' act. */
  knockMeDown(from) {
    const me = this.pos[this.myId];
    if (!me || this.isKnocked(this.myId)) return;
    const c = this.cartOf(this.myId);
    if (c) this._exitCart(c);
    const dir = from ? Math.atan2(me.x - from.x, me.z - from.z) : me.yaw || 0;
    this._knock(this.myId, dir, 1.6);
    this.knocked[this.myId] = performance.now() + 3200;
    this.game.net.send({ t: 'act', act: 'slip', dir: round(dir) });
    this.game.shake = Math.max(this.game.shake || 0, 0.5);
  }

  /** I'm at my ball and in line to hit: stay there. */
  queued() { return (this.snap?.ready || []).includes(this.myId); }

  cartOf(pid) { return this.carts.find((c) => c.driver === pid || c.pass === pid) || null; }
  seatOf(pid, c) { return c.driver === pid ? 'driver' : 'pass'; }
  _seatWorld(c, seat) {
    const [sx, sz] = SEATS[seat];
    const cy = Math.cos(c.ryaw), sy = Math.sin(c.ryaw);
    // cart local (x, z) -> world, with +z along yaw
    return { x: c.rx + sz * sy + sx * cy, z: c.rz + sz * cy - sx * sy };
  }

  // ---------------------------------------------------------------- network
  onMove(m) {
    const p = this.pos[m.playerId];
    if (!p || m.playerId === this.myId) return;
    Object.assign(p, { x: m.x, z: m.z, yaw: m.yaw, sp: m.sp });
  }

  onCart(m, snap = false) {
    const c = this.carts.find((q) => q.id === m.id);
    if (!c) return;
    // the echo of my own update: only the latest one counts (an older 'still driving' echo
    // arriving after I hopped out must not put me back in the seat)
    if (!snap && m.by === this.myId && m.seq < (this.cartSeq || 0)) return;
    const iDrove = c.driver === this.myId;
    c.driver = m.driver || null;
    c.pass = m.pass || null;
    if (c.tip) { c.driver = null; c.pass = null; } // a late update can't put anyone back in a tipped cart
    if (c.driver !== this.myId || snap) {
      if (!iDrove || snap) { c.x = m.x; c.z = m.z; c.yaw = m.yaw; c.sp = m.sp || 0; }
      if (snap) { c.rx = c.x; c.rz = c.z; c.ryaw = c.yaw; }
    }
  }

  _sendCart(c) {
    this.cartSeq = (this.cartSeq || 0) + 1;
    this.game.net.send({ t: 'cart', id: c.id, x: round(c.x), z: round(c.z), yaw: round(c.yaw), sp: round(c.sp), driver: c.driver, pass: c.pass, seq: this.cartSeq });
  }

  // ---------------------------------------------------------------- input
  /** F: get in / out of a cart, or chat up the cart girl. Returns true if handled. */
  interact() {
    const me = this.pos[this.myId];
    const mine = me && this.cartOf(this.myId);
    if (mine) { this._exitCart(mine); return true; } // you can always get out
    if (!this.meRoaming() || this.game.beer?.dead || this.isKnocked(this.myId)) return false;
    if (this.nearGirl(me.x, me.z)) { this.game.beer?.openRizz(); return true; }
    const best = this._pickCart(me);
    if (!best) return false;
    if (!best.driver) { best.driver = this.myId; best.x = best.rx; best.z = best.rz; best.yaw = best.ryaw; }
    else best.pass = this.myId;
    this._sendCart(best);
    this.game.chars.get(this.myId)?.setState('sit');
    this.camYaw = best.ryaw;
    return true;
  }

  /** The cart F would put you in. Carts park side by side: prefer your own, then a free driver's seat, then the closest. */
  _pickCart(me) {
    let best = null, bs = Infinity;
    for (const c of this.carts) {
      const d = Math.hypot(c.rx - me.x, c.rz - me.z);
      if (d > 3.6 || c.tip || (c.driver && c.pass) || (c.owner && c.owner !== this.myId)) continue; // your own cart only
      const score = d - (c.owner === this.myId ? 3 : 0) - (!c.driver ? 1.5 : 0);
      if (score < bs) { bs = score; best = c; }
    }
    return best;
  }

  _exitCart(c) {
    const me = this.pos[this.myId];
    const seat = this.seatOf(this.myId, c);
    const side = seat === 'driver' ? 1 : -1;
    const cy = Math.cos(c.ryaw), sy = Math.sin(c.ryaw);
    const spots = [];
    for (const dist of [1.3, 1.9, 2.6]) for (const [ax, az] of [[side, 0], [-side, 0], [0, -1.3], [0, 1.3]]) spots.push([c.rx + ax * dist * cy + az * dist * sy, c.rz - ax * dist * sy + az * dist * cy]);
    const ok = spots.find(([x, z]) => this._walkable(x, z) && !this._inCart(x, z)) || spots[0];
    me.x = ok[0]; me.z = ok[1];
    me.rx = me.x; me.rz = me.z; me.yaw = c.ryaw; me.ryaw = c.ryaw; me.sp = 0;
    if (seat === 'driver') { c.driver = null; c.sp = 0; } else c.pass = null;
    this._sendCart(c);
    const ch = this.game.chars.get(this.myId);
    if (ch && ch.state === 'sit') ch.setState('idle');
    this._sendMove(true);
  }

  /** My turn started: hop out of the cart. */
  leaveCart() { const c = this.cartOf(this.myId); if (c) this._exitCart(c); }

  /** T in solo/practice: skip the walk. */
  teleport() {
    if (!this.meRoaming()) return;
    const sb = this.snap.balls[this.myId];
    if (!sb?.pos || sb.done) return;
    this.leaveCart();
    const me = this.pos[this.myId];
    me.x = me.rx = sb.pos[0] - 1.2; me.z = me.rz = sb.pos[2] - 1.2;
  }

  /** Unstuck button: out of any cart, back on your feet next to your ball (or the tee). */
  unstuck() {
    const me = this.pos[this.myId], f = this.field;
    if (!me || !f) return false;
    this.leaveCart();
    delete this.knocked[this.myId];
    this.spinUntil = 0;
    const sb = this.snap?.balls?.[this.myId];
    const spot = sb?.pos && !sb.done ? { x: sb.pos[0] - 1.2, z: sb.pos[2] - 1.2 } : { x: f.tee.x - 1.5, z: f.tee.z - 1.5 };
    me.x = me.rx = spot.x; me.z = me.rz = spot.z; me.sp = me.rsp = 0;
    const ch = this.game.chars.get(this.myId);
    if (ch && !['dead', 'puke'].includes(ch.state)) ch.setState?.('idle');
    this._atBallSent = 0; this.readySent = null;
    this._sendMove(true);
    return true;
  }

  _sendMove(force = false) {
    const me = this.pos[this.myId];
    const now = performance.now();
    if (!force && now - this.lastSend < 120) return;
    const key = `${round(me.x)},${round(me.z)},${round(me.yaw)}`;
    if (!force && key === this.lastSent && now - this.lastSend < 1500) return;
    this.lastSend = now; this.lastSent = key;
    const c = this.cartOf(this.myId);
    this.game.net.send({ t: 'move', x: round(me.x), z: round(me.z), yaw: round(me.yaw), sp: round(me.sp), cart: c ? c.id : null, seat: c ? this.seatOf(this.myId, c) : null });
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    if (!this.enabled()) { this._hud(false); return; }
    const g = this.game, f = this.field, keys = g.keys;
    const now = performance.now();
    if (this.girl && !this._updateSlap(dt)) {
      this._girlPose(g.net.serverNow() / 1000);
      const gl = this.girl;
      gl.cart.position.set(gl.x, this._pathY(gl.x, gl.z), gl.z);
      this._tilt(gl.cart, gl.x, gl.z, gl.yaw);
      const [sx, sz] = SEATS.driver;
      const cy = Math.cos(gl.yaw), sy = Math.sin(gl.yaw);
      const wx = gl.x + sz * sy + sx * cy, wz = gl.z + sz * cy - sx * sy;
      gl.ch.root.position.set(wx, gl.cart.position.y + SEAT_Y + 0.05 - 0.97, wz);
      if (gl.cart.position.y > f.height(gl.x, gl.z) + 0.05) gl.cart.rotation.set(0, gl.yaw, 0);
      gl.ch.root.rotation.y = gl.yaw;
      gl.ch.update(dt);
      for (const w of gl.cart.userData.wheels) w.rotation.x += gl.sp * dt * 18;
    }
    const me = this.pos[this.myId];
    const roam = this.meRoaming() && me;
    const beer = g.beer;
    // you can shotgun while walking or driving; throwing up or being passed out stops you
    const meCh = g.chars.get(this.myId);
    const busy = beer && (beer.dead || meCh?.state === 'puke' || meCh?.state === 'dead');
    const boost = now < (this.boostUntil || 0) ? 1.6 : 1;
    const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    const mine = roam ? this.cartOf(this.myId) : null;
    if (roam && !typing) {
      const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      const turn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
      const L = g.sway();
      const tt = now / 1000;
      if (mine && mine.driver === this.myId) {
        // drive the cart
        const c = mine;
        const cfx = cartFx(this.game.gear(c.owner));
        const target = busy || now < (this.spinUntil || 0) ? 0 : fwd > 0 ? CART_MAX * cfx.speed * boost : fwd < 0 ? -CART_REV : 0;
        const acc = (fwd === 0 || Math.sign(target) !== Math.sign(c.sp) ? CART_ACC * 1.4 : CART_ACC) * cfx.accel;
        c.sp += Math.max(-acc * dt, Math.min(acc * dt, target - c.sp));
        const steer = turn + L * 0.5 * Math.sin(tt * 1.3);
        c.yaw += steer * Math.min(1.6, Math.abs(c.sp) * 0.22) * Math.sign(c.sp || 1) * dt;
        if (c.spin > 0) { const d = Math.min(c.spin, dt * 11); c.yaw += d; c.spin -= d; } // spun out
        const wd = this._wade(c.x, c.z);
        const nx = c.x + Math.sin(c.yaw) * c.sp * wd * dt, nz = c.z + Math.cos(c.yaw) * c.sp * wd * dt;
        const px = c.x, pz = c.z;
        // solid ground or a bridge only: slide along the bank, else stop (already half in? any move that doesn't make it worse)
        const bad0 = this._cartBad(c.x, c.z, c.yaw), okAt = (x, z) => { const b = this._cartBad(x, z, c.yaw); return b === 0 || (bad0 > 0 && b <= bad0); };
        if (okAt(nx, nz)) { c.x = nx; c.z = nz; }
        else if (okAt(nx, c.z)) { c.x = nx; c.sp *= 0.9; }
        else if (okAt(c.x, nz)) { c.z = nz; c.sp *= 0.9; }
        else c.sp = 0;
        this._ram(c, now, px, pz);
        c.rx = c.x; c.rz = c.z; c.ryaw = c.yaw;
        me.x = c.x; me.z = c.z; me.yaw = c.yaw; me.sp = Math.abs(c.sp);
        if (now - (c._sent || 0) > 100) { c._sent = now; this._sendCart(c); }
      } else if (!mine && !busy && !this.isKnocked(this.myId)) {
        const queued = this.queued(); // waiting your turn at your ball: you can move around, just not wander off
        // walk
        const sprint = keys.ShiftLeft || keys.ShiftRight;
        me.yaw += (turn * TURN + Math.sin(tt * 0.9) * 0.9 * L) * dt;
        const v = (fwd > 0 ? (sprint ? SPRINT : WALK) * (1 - 0.25 * L) : fwd < 0 ? -WALK * 0.5 : 0) * (boost > 1 ? 1.4 : 1) * (g.beer?.hungover() ? 0.7 : 1); // hungover: slow legs
        me.sp += (Math.abs(v) - me.sp) * Math.min(1, dt * 8);
        const stagger = Math.sin(tt * 2.1) * 0.9 * L * (v !== 0 ? 1 : 0);
        // drunk stumbling: every so often you lurch to one side (and a bit forward), more often and harder the drunker you are
        const st = this._stumble(now, dt, L, me);
        me.yaw += st.yawK * dt;
        const dx = Math.sin(me.yaw) * v + Math.cos(me.yaw) * stagger + st.vx, dz = Math.cos(me.yaw) * v - Math.sin(me.yaw) * stagger + st.vz;
        const wd = this._wade(me.x, me.z);
        const nx = me.x + dx * wd * dt, nz = me.z + dz * wd * dt;
        const stuckHere = !this._walkable(me.x, me.z) || this._inCart(me.x, me.z); // (a bad spot: any step out is fine)
        const sbq = queued ? this.snap.balls[this.myId] : null;
        const leash = !sbq?.pos || Math.hypot(sbq.pos[0] - nx, sbq.pos[2] - nz) < AT_BALL || Math.hypot(sbq.pos[0] - nx, sbq.pos[2] - nz) < Math.hypot(sbq.pos[0] - me.x, sbq.pos[2] - me.z);
        if (leash && (stuckHere || (this._walkable(nx, nz) && !this._inCart(nx, nz)))) { me.x = nx; me.z = nz; } else me.sp = 0; // (already under a cart: you can always walk out)
      } else if (!mine) me.sp = 0;
      me.rx = me.x; me.rz = me.z; me.ryaw = me.yaw; me.rsp = me.sp;
      if (!mine || mine.driver === this.myId) this._sendMove();
    }
    // got to my ball? then you're up (re-sent until the server has you queued, so it can't get lost)
    const sb = this.snap.balls[this.myId];
    if (roam && sb && sb.pos && !sb.done && g.turn !== this.myId && !(g.playback && g.playback.pid === this.myId)) {
      const d = Math.hypot(sb.pos[0] - me.x, sb.pos[2] - me.z);
      const ready = (this.snap.ready || []).includes(this.myId);
      // in your cart you're never 'at your ball': get out (F) and walk up to it to hit
      if (mine && d < AT_BALL + 4 && !this._outHint) { this._outHint = true; g.flash('🛺 At your ball — press F to get out of your cart', ''); }
      if (!mine && d > AT_BALL + 6) this._outHint = false;
      const near = !mine && d < AT_BALL;
      if (near && !ready && now - (this._atBallSent || 0) > 1500) {
        const first = this.readySent !== sb.strokes;
        this.readySent = sb.strokes;
        this._atBallSent = now;
        g.net.send({ t: 'atBall' });
        if (first) g.flash(this.snap.turn || g.playback ? "At your ball — you're next up!" : 'At your ball!', 'good');
      }
    }
    // remote golfers and carts glide toward their latest positions
    for (const [pid, p] of Object.entries(this.pos)) {
      if (pid === this.myId) continue;
      const k = damp(9, dt);
      p.rx += (p.x - p.rx) * k; p.rz += (p.z - p.rz) * k;
      p.ryaw = lerpAngle(p.ryaw, p.yaw, k);
      p.rsp += (p.sp - p.rsp) * k;
    }
    for (const c of this.carts) {
      if (c.driver !== this.myId) {
        const k = damp(8, dt);
        c.rx += (c.x - c.rx) * k; c.rz += (c.z - c.rz) * k; c.ryaw = lerpAngle(c.ryaw, c.yaw, k);
      }
      c.mesh.position.set(c.rx, this._pathY(c.rx, c.rz), c.rz);
      this._tilt(c.mesh, c.rx, c.rz, c.ryaw);
      if (c.tip) {
        const age = (now - c.tip.t0) / 1000;
        const k = age < 0.35 ? age / 0.35 : age < 3.4 ? 1 : Math.max(0, 1 - (age - 3.4) / 0.5);
        const e = k * k * (3 - 2 * k);
        c.mesh.rotation.z += c.tip.side * (Math.PI / 2) * e;
        c.mesh.position.y += 0.62 * Math.sin((Math.PI / 2) * e) + (age < 0.35 ? Math.sin((age / 0.35) * Math.PI) * 0.4 : 0);
        if (age > 3.9) c.tip = null;
      }
      for (const w of c.mesh.userData.wheels) w.rotation.x += (c.sp || 0) * dt * 4.3;
      // riders follow their cart
      for (const seat of ['driver', 'pass']) {
        const pid = c[seat];
        const p = pid && this.pos[pid];
        if (!p) continue;
        const w = this._seatWorld(c, seat);
        p.rx = p.x = w.x; p.rz = p.z = w.z; p.ryaw = p.yaw = c.ryaw;
      }
    }
    // the beacon over my ball
    if (this.beacon) {
      const sb = this.snap.balls[this.myId];
      // only while you're looking for it: once you're close it gets out of your face
      const show = !!(roam && sb && sb.pos && !sb.done && g.turn !== this.myId && Math.hypot(sb.pos[0] - me.x, sb.pos[2] - me.z) > 14);
      this.beacon.visible = show;
      if (show) {
        this.beacon.position.set(sb.pos[0], sb.pos[1], sb.pos[2]);
        const pulse = 1 + Math.sin(now / 250) * 0.15;
        this.beacon.userData.ring.scale.set(pulse, pulse, pulse);
      }
    }
    this._hud(roam, me, mine);
  }

  /** Circles along a cart's length, for bumping. */
  _cartPts(c, x = c.rx, z = c.rz, yaw = c.ryaw) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    return [[x + fx * 0.6, z + fz * 0.6], [x - fx * 0.6, z - fz * 0.6]];
  }
  _inCart(x, z) {
    return this.carts.some((c) => this._cartPts(c).some(([cx, cz]) => Math.hypot(cx - x, cz - z) < 1.05));
  }
  /** My cart hitting other carts or golfers: fast enough and they go over. */
  _ram(c, now, px = c.x, pz = c.z) {
    // driving INTO something stops you there; reversing or steering away from it always works (it used to
    // bounce the speed back and forth every frame while still touching, so you were stuck for good)
    const into = (ox, oz) => (Math.sin(c.yaw) * (ox - px) + Math.cos(c.yaw) * (oz - pz)) * Math.sign(c.sp) > 0;
    const block = () => { c.x = px; c.z = pz; c.sp = 0; };
    const mine = this._cartPts(c, c.x, c.z, c.yaw);
    const fast = Math.abs(c.sp);
    for (const o of this.carts) {
      if (o === c) continue;
      const theirs = this._cartPts(o);
      const hit = mine.some(([ax, az]) => theirs.some(([bx, bz]) => Math.hypot(ax - bx, az - bz) < 1.5));
      if (!hit) continue;
      const tipAt = cartFx(this.game.gear(c.owner)).tipAt, solid = cartFx(this.game.gear(o.owner)).untippable;
      if (fast > tipAt && !solid && !o.tip && now - (o._ramT || 0) > 1500) {
        o._ramT = now;
        this.game.net.send({ t: 'act', act: 'tip', target: o.id, dir: round(c.yaw) });
        c.sp *= 0.45;
      } else if (into(o.rx ?? o.x, o.rz ?? o.z)) block(); // bump
    }
    for (const [pid, p] of Object.entries(this.pos)) {
      if (pid === this.myId || c.driver !== this.myId || this.cartOf(pid) || !this.roaming(pid)) continue;
      if (!mine.some(([ax, az]) => Math.hypot(ax - p.rx, az - p.rz) < 1.1)) continue;
      if (fast > 4 && !this.isKnocked(pid) && now - (p._ramT || 0) > 1500) {
        p._ramT = now;
        this.game.net.send({ t: 'act', act: 'knock', target: pid, dir: round(c.yaw) });
        c.sp *= 0.7;
      } else if (!this.isKnocked(pid) && into(p.rx, p.rz)) block();
    }
  }

  _tilt(obj, x, z, yaw) {
    const f = this.field;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const H = (x, z) => this._pathY(x, z);
    const hf = H(x + fx * 0.9, z + fz * 0.9), hb = H(x - fx * 0.9, z - fz * 0.9);
    const hl = H(x + fz * 0.6, z - fx * 0.6), hr = H(x - fz * 0.6, z + fx * 0.6);
    obj.rotation.set(-Math.atan2(hf - hb, 1.8), yaw, Math.atan2(hl - hr, 1.2));
  }

  /** Anywhere inside the course is fair game except the water (bridges are fine), and so is the area around
   *  your ball, wherever it ended up, so it can always be reached. */
  _walkable(x, z) {
    const f = this.field, b = f.bounds;
    if (this._wet(x, z)) return false;
    if (x >= b.minX + 2 && x <= b.maxX - 2 && z >= b.minZ + 2 && z <= b.maxZ - 2) return true;
    const sb = this.snap?.balls?.[this.myId];
    return !!(sb && sb.pos && Math.hypot(sb.pos[0] - x, sb.pos[2] - z) < 12);
  }
  /** Open water (not under a bridge). */
  _wet(x, z) { return this.field.surface(x, z) === 'water' && !this.onBridge(x, z); }
  /** How many of a cart's corners (and middle) would be off solid ground here: 0 = fine. */
  _cartBad(x, z, yaw) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    let n = 0;
    for (const [a, l] of [[0, 0], [1.05, 0.55], [1.05, -0.55], [-1.05, 0.55], [-1.05, -0.55]]) if (!this._walkable(x + fx * a + fz * l, z + fz * a - fx * l)) n++;
    return n;
  }
  _wade(x, z) { return this.field.surface(x, z) === 'water' && !this.onBridge(x, z) ? 0.4 : 1; }

  /** Position a golfer who's free roaming. Returns false if the regular placement should be used. */
  placeChar(pid, ch, sb) {
    if (!this.roaming(pid)) return false;
    const p = this.pos[pid];
    const f = this.field;
    if (sb.done && !p.doneSet) {
      // holed out: hang around the green
      const order = this.snap.order, idx = order.indexOf(pid);
      const a = (idx / Math.max(1, order.length)) * Math.PI * 2 + 0.6;
      const r = Math.max(f.hole.green ? f.hole.green[0] : 4, 6) + 2;
      p.x = p.rx = f.pin.x + Math.cos(a) * r; p.z = p.rz = f.pin.z + Math.sin(a) * r;
      p.yaw = p.ryaw = Math.atan2(f.pin.x - p.x, f.pin.z - p.z);
      p.doneSet = true;
      if (pid === this.myId) { this.camYaw = p.yaw; this.leaveCart(); this._sendMove(true); }
    }
    const c = this.cartOf(pid);
    if (this.isKnocked(pid)) {
      if (ch.state !== 'dead') ch.blackout();
    } else if (this.knocked?.[pid]) {
      // get back up (unless they actually blacked out from the beer)
      delete this.knocked[pid];
      const passedOut = pid === this.myId ? this.game.beer?.dead : this.game.beer?.deadOf[pid];
      if (!passedOut && ch.state === 'dead') ch.setState('idle');
    }
    const special = ['shotgun', 'puke', 'dead', 'drink', 'celebrate', 'sad', 'victory'].includes(ch.state);
    if (c && !this.isKnocked(pid)) {
      const y = this._pathY(c.rx, c.rz);
      ch.root.position.set(p.rx, y + SEAT_Y + 0.05 - 0.97, p.rz);
      ch.root.rotation.y = c.ryaw; ch.root.rotation.z = 0;
      ch.driving = c.driver === pid;
      if (!special || ch.state === 'dead') ch.setState('sit');
      return true;
    }
    ch.driving = false;
    ch.root.position.set(p.rx, this._pathY(p.rx, p.rz) - (f.surface(p.rx, p.rz) === 'water' && !this.onBridge(p.rx, p.rz) ? 0.75 : 0), p.rz);
    ch.root.rotation.y = p.ryaw;
    // stagger into a drunk lurch (mine; everyone else just sees where you end up)
    ch.stumble = pid === this.myId && this.stum && !special ? this.stum.lean * Math.min(1, this.game.sway()) : 0;
    ch.stumbleAt = performance.now();
    if (!special) ch.setState(p.rsp > 0.6 ? 'walk' : 'idle');
    if (ch.state === 'walk') ch.walkRate = Math.min(1.6, 0.55 + p.rsp / 6);
    return true;
  }

  /** Drunk lurches while walking. Returns the current lurch (velocity, yaw kick, lean -1..1). */
  _stumble(now, dt, L, me) {
    // everything eases in and out (a lurch that started at full strength in one frame jolted the camera)
    const st = this.stum || (this.stum = { vx: 0, vz: 0, tvx: 0, tvz: 0, yawK: 0, tyaw: 0, lean: 0, tlean: 0, next: now + 2500 });
    if (L > 0.2 && now > st.next) {
      const moving = me.sp > 0.5;
      if (moving || L > 0.9) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const mag = (moving ? 1.3 : 0.8) * Math.min(1.8, L) * (0.7 + Math.random() * 0.6);
        st.tvx = Math.cos(me.yaw) * side * mag + Math.sin(me.yaw) * mag * 0.4;
        st.tvz = -Math.sin(me.yaw) * side * mag + Math.cos(me.yaw) * mag * 0.4;
        st.tyaw = -side * (0.3 + Math.random() * 0.4) * Math.min(1.5, L);
        st.tlean = side;
      }
      const L1 = Math.min(1, L / 1.4);
      st.next = now + (2800 - 1800 * L1) * (0.6 + Math.random() * 0.8);
    }
    if (L <= 0.2) st.tvx = st.tvz = st.tyaw = st.tlean = 0;
    // targets fade (the lurch passes), the actual values follow them smoothly
    const fade = Math.exp(-dt * 1.8), follow = 1 - Math.exp(-dt * 5);
    st.tvx *= fade; st.tvz *= fade; st.tyaw *= fade; st.tlean *= Math.exp(-dt * 1.4);
    st.vx += (st.tvx - st.vx) * follow; st.vz += (st.tvz - st.vz) * follow;
    st.yawK += (st.tyaw - st.yawK) * follow;
    st.lean += (st.tlean - st.lean) * (1 - Math.exp(-dt * 4));
    return st;
  }

  // ---------------------------------------------------------------- camera
  camera(dt) {
    const me = this.pos[this.myId];
    const c = this.cartOf(this.myId);
    this.camYaw = lerpAngle(this.camYaw, me.ryaw, damp(c ? 3 : 4, dt));
    const dir = new THREE.Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
    const z = this.game.zoom;
    const f = this.field;
    // (follows a smoothed position: when you're drunk and staggering you weave on screen, the camera doesn't shake)
    const cb = this._camBase || (this._camBase = { x: me.rx, z: me.rz });
    if (c || Math.hypot(me.rx - cb.x, me.rz - cb.z) > 6) { cb.x = me.rx; cb.z = me.rz; }
    else { const k = damp(4, dt); cb.x += (me.rx - cb.x) * k; cb.z += (me.rz - cb.z) * k; }
    const base = new THREE.Vector3(cb.x, f.height(cb.x, cb.z), cb.z);
    const desired = base.clone().addScaledVector(dir, -(c ? 8 : 5.5) * z).add(new THREE.Vector3(0, (c ? 3.6 : 2.6) * z, 0));
    const look = base.clone().addScaledVector(dir, 6).add(new THREE.Vector3(0, 1.2, 0));
    return { desired, look, k: 5 };
  }

  // ---------------------------------------------------------------- HUD
  _hud(on, me, cart) {
    const el = $('hud-roam');
    if (!el) return;
    el.classList.toggle('hidden', !on);
    if (!on) return;
    const s = this.snap, g = this.game;
    const sb = s.balls[this.myId];
    // one short line, plus a prompt only when there's something to press
    let main;
    if (g.beer?.dead) main = '💀 Blacked out…';
    else if (this.isKnocked(this.myId)) main = '😵 Ouch…';
    else if (sb && sb.done) main = 'Holed out 🍺';
    else if (sb && !sb.pos) main = 'Waiting to tee off';
    else if ((s.ready || []).includes(this.myId)) main = "✅ You're up next";
    else if (sb && sb.pos) main = `⛳ Your ball <b>${Math.round(Math.hypot(sb.pos[0] - me.x, sb.pos[2] - me.z) * 1.09361)} yd</b>`;
    else main = '';
    let prompt = '';
    if (cart) {
      const sb = s.balls?.[this.myId];
      const atBall = sb?.pos && !sb.done && Math.hypot(sb.pos[0] - me.x, sb.pos[2] - me.z) < AT_BALL + 4;
      prompt = atBall ? '<kbd>F</kbd> get out to hit your ball' : '<kbd>F</kbd> hop out';
    }
    else if (this.nearGirl(me.x, me.z)) prompt = '<kbd>F</kbd> rizz the cart girl 😏';
    else if (this.girl && !this.girl.slap && this.cutOff() && Math.hypot(this.girl.x - me.x, this.girl.z - me.z) < 5.5) prompt = "🖐️ She's not talking to you this hole";
    else {
      const near = this._pickCart(me);
      if (near) prompt = '<kbd>F</kbd> get in your cart';
      else if (this.carts.some((c) => c.owner !== this.myId && Math.hypot(c.rx - me.x, c.rz - me.z) < 3)) prompt = "🔒 Not your cart";
    }
    // controls reminder only on the first hole
    const help = s.holeNum === 0 && !cart ? '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk • <kbd>Shift</kbd> run' : s.holeNum === 0 && cart && cart.driver === this.myId ? 'Ram someone to tip them over 💥' : '';
    const html = `<div>${main}</div>${prompt ? `<div class="sub">${prompt}</div>` : ''}${help ? `<div class="sub faint">${help}</div>` : ''}`;
    if (html !== this._lastHud) { this._lastHud = html; el.innerHTML = html; }
  }

  // ---------------------------------------------------------------- minimap
  drawMinimap(g, toMap, dpr, color) {
    if (!this.enabled()) return;
    for (const c of this.carts) {
      const [u, v] = toMap(c.rx, c.rz);
      g.fillStyle = '#ffffff'; g.strokeStyle = '#222'; g.lineWidth = 1.5 * dpr;
      g.beginPath(); g.roundRect(u - 4 * dpr, v - 4 * dpr, 8 * dpr, 8 * dpr, 2 * dpr); g.fill(); g.stroke();
    }
    if (this.girl) {
      const [u, v] = toMap(this.girl.x, this.girl.z);
      g.font = `${Math.round(14 * dpr)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('🍺', u, v);
    }
    for (const [pid, p] of Object.entries(this.pos)) {
      if (!this.roaming(pid)) continue;
      const [u, v] = toMap(p.rx, p.rz);
      const me = pid === this.myId;
      // little arrowhead showing which way they're facing
      const [u2, v2] = toMap(p.rx + Math.sin(p.ryaw), p.rz + Math.cos(p.ryaw));
      const a = Math.atan2(v2 - v, u2 - u);
      const r = (me ? 7 : 5.5) * dpr;
      g.beginPath();
      g.moveTo(u + Math.cos(a) * r * 1.3, v + Math.sin(a) * r * 1.3);
      g.lineTo(u + Math.cos(a + 2.4) * r, v + Math.sin(a + 2.4) * r);
      g.lineTo(u + Math.cos(a - 2.4) * r, v + Math.sin(a - 2.4) * r);
      g.closePath();
      g.fillStyle = color(pid); g.strokeStyle = me ? '#fff' : 'rgba(0,0,0,0.6)'; g.lineWidth = 2 * dpr;
      g.fill(); g.stroke();
    }
  }
}

function f0(f, x, z) { return f.height(x, z); }
function round(v) { return Math.round(v * 100) / 100; }
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
