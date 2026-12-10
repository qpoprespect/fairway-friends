// Magic Mushrooms: the hallucinations in the WORLD while you're tripping (the purple wash is post.js, the floating 2D things are beer.js).
// Giant glowing toadstools sprout on the fairway, a pink elephant strolls past, a gnome dances, jellyfish drift through the sky, a huge
// eyeball watches you, a rainbow arcs overhead, rainbow motes float about, the sky and the light slide through colours and the trees breathe.
// Nothing is solid and nothing sprouts on the line down the middle of your view, so the hole stays readable.
import * as THREE from 'three';
import { LIGHT_DEVICE } from './cosmetics.js';
import { radialTexture, setTripSway } from './world.js';

const TAU = Math.PI * 2;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const backOut = (t) => { t = clamp01(t); const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const RAINBOW = ['#ff4d6d', '#ffa24a', '#ffe14a', '#5dff8a', '#4ad7ff', '#8a7bff', '#e46bff'];

// ---------------------------------------------------------------- shared art (made once)
let ART = null;
function capTexture(base, spot, gill, seed) {
  // the cap is a lathe: u runs round it, v from the underside's centre out and up over the top to the middle of the dome. Spots are drawn
  // as ellipses sized for their spot on the dome, so they come out round on the cap rather than pinched near the top.
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  x.fillStyle = gill; x.fillRect(0, H * 0.84, W, H * 0.16); // v 0..0.16 is the underside (canvas y is flipped)
  x.strokeStyle = 'rgba(0,0,0,0.25)'; x.lineWidth = 1;
  for (let i = 0; i < 48; i++) { const u = (i / 48) * W; x.beginPath(); x.moveTo(u, H * 0.84); x.lineTo(u, H); x.stroke(); }
  let a = seed; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  x.fillStyle = spot;
  for (let i = 0; i < 26; i++) {
    const v = 0.3 + rnd() * 0.66, rr = 0.09 + rnd() * 0.12, rho = Math.max(0.12, Math.sin(Math.PI * 0.5 * (v - 0.1) * 1.05) * 0.9);
    const rx = (rr / (TAU * rho)) * W, ry = (rr / 2.2) * H, u = rnd() * W;
    for (const ox of [-W, 0, W]) { x.beginPath(); x.ellipse(u + ox, H * (1 - v), rx, ry, 0, 0, TAU); x.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}
function eyeTexture() {
  const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fbf1ee'; x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(214,60,70,0.5)'; x.lineWidth = 1.5;
  let a = 99; const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  for (let i = 0; i < 60; i++) { let px = rnd() * W, py = rnd() * H; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += (rnd() - 0.5) * 40; py += (rnd() - 0.5) * 26; x.lineTo(px, py); } x.stroke(); }
  const cx = W * 0.25, cy = H * 0.5; // (the point of the sphere that faces +z)
  const ring = x.createRadialGradient(cx, cy, 4, cx, cy, 30);
  ring.addColorStop(0, '#2b0f4a'); ring.addColorStop(0.3, '#7b3cff'); ring.addColorStop(0.55, '#26d6ff'); ring.addColorStop(0.8, '#35f08a'); ring.addColorStop(1, '#ffd23a');
  x.fillStyle = ring; x.beginPath(); x.arc(cx, cy, 30, 0, TAU); x.fill();
  for (let i = 0; i < 36; i++) { const an = (i / 36) * TAU; x.strokeStyle = 'rgba(255,255,255,0.25)'; x.beginPath(); x.moveTo(cx + Math.cos(an) * 12, cy + Math.sin(an) * 12); x.lineTo(cx + Math.cos(an) * 28, cy + Math.sin(an) * 28); x.stroke(); }
  x.fillStyle = '#05020c'; x.beginPath(); x.arc(cx, cy, 12, 0, TAU); x.fill();
  x.fillStyle = 'rgba(255,255,255,0.9)'; x.beginPath(); x.arc(cx - 9, cy - 9, 4.5, 0, TAU); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function art() {
  if (ART) return ART;
  const lathe = (pts, seg = 20) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  ART = {
    stem: lathe([[0.34, 0], [0.3, 0.2], [0.24, 0.55], [0.22, 0.8], [0.26, 1.0], [0.001, 1.0]], 14),
    cap: lathe([[0.001, -0.08], [0.34, -0.1], [0.82, -0.05], [0.92, 0.06], [0.84, 0.28], [0.62, 0.5], [0.3, 0.62], [0.001, 0.66]], 28),
    unit: new THREE.SphereGeometry(1, 16, 12),
    half: new THREE.SphereGeometry(1, 22, 10, 0, TAU, 0, Math.PI / 2),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
    cone: new THREE.ConeGeometry(1, 1, 12),
    caps: [
      capTexture('#d8322d', '#fff7e6', '#5a2130', 11), capTexture('#8a3dff', '#7ff6ff', '#2a1250', 22),
      capTexture('#ff5fb0', '#fff27a', '#5a1642', 33), capTexture('#19c2b5', '#ff9a3a', '#093a46', 44),
    ],
    eye: eyeTexture(),
    glow: radialTexture('#ffffff'),
    stemMat: new THREE.MeshStandardMaterial({ color: '#f4ead2', roughness: 0.85, emissive: '#7a4dff', emissiveIntensity: 0.22 }),
    pink: new THREE.MeshStandardMaterial({ color: '#ff8fc6', roughness: 0.8, emissive: '#ff3f9a', emissiveIntensity: 0.18 }),
    ear: new THREE.MeshStandardMaterial({ color: '#ffb6dc', roughness: 0.8, emissive: '#ff6fb8', emissiveIntensity: 0.2 }),
    ivory: new THREE.MeshStandardMaterial({ color: '#fff6dc', roughness: 0.5 }),
    black: new THREE.MeshBasicMaterial({ color: '#10080f' }),
    skin: new THREE.MeshStandardMaterial({ color: '#f2b98f', roughness: 0.8 }),
    beard: new THREE.MeshStandardMaterial({ color: '#fbfbff', roughness: 0.95, emissive: '#c8b6ff', emissiveIntensity: 0.15 }),
    hat: new THREE.MeshStandardMaterial({ color: '#e0302f', roughness: 0.7, emissive: '#ff3a3a', emissiveIntensity: 0.2 }),
    coat: new THREE.MeshStandardMaterial({ color: '#2f6bd8', roughness: 0.8, emissive: '#3a8cff', emissiveIntensity: 0.2 }),
    boot: new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.9 }),
    eyeMat: new THREE.MeshStandardMaterial({ map: null, roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0.3 }),
    trunk: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.85, 1.75), new THREE.Vector3(0, 1.25, 2.2), new THREE.Vector3(0, 0.6, 2.32), new THREE.Vector3(0, 0.3, 2.0), new THREE.Vector3(0, 0.5, 1.7)]), 14, 0.17, 8),
  };
  ART.eyeMat.map = ART.eye; ART.eyeMat.emissiveMap = ART.eye;
  ART.glowMat = (hex, o = 0.6) => new THREE.SpriteMaterial({ map: ART.glow, color: hex, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
  return ART;
}
const mesh = (geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = sx, sz = sx) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m; };

// ---------------------------------------------------------------- the creatures
function buildShroom(R) {
  const A = art(), g = new THREE.Group();
  const h = 1.4 + R() * 1.3, r = 0.9 + R() * 0.7;
  const stem = mesh(A.stem, A.stemMat, 0, 0, 0, r * 0.7, h, r * 0.7); g.add(stem);
  const capMat = new THREE.MeshStandardMaterial({ map: A.caps[Math.floor(R() * A.caps.length)], roughness: 0.55, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.28 });
  capMat.emissiveMap = capMat.map;
  const cap = mesh(A.cap, capMat, 0, h * 0.97, 0, r * 1.5, r * 1.15, r * 1.5); cap.rotation.y = R() * TAU; g.add(cap);
  const glow = new THREE.Sprite(A.glowMat('#ff8cff', 0.4)); glow.scale.set(r * 7, r * 7, 1); glow.position.y = h * 0.6; g.add(glow);
  const ph = R() * TAU, hue = R();
  return {
    obj: g, base: 1.6 + R() * 1.4, life: 9 + R() * 9,
    tick(it, dt, t, k) {
      g.rotation.z = Math.sin(t * 1.3 + ph) * 0.05 * k; g.rotation.x = Math.cos(t * 1.1 + ph) * 0.05 * k;
      cap.scale.set(r * 1.5 * (1 + Math.sin(t * 2.2 + ph) * 0.06), r * 1.15 * (1 - Math.sin(t * 2.2 + ph) * 0.05), r * 1.5 * (1 + Math.sin(t * 2.2 + ph) * 0.06));
      capMat.color.setHSL((hue + t * 0.05) % 1, 0.55, 0.78);
      glow.material.color.setHSL((hue + t * 0.1) % 1, 0.9, 0.62);
    },
    dispose() { capMat.dispose(); glow.material.dispose(); },
  };
}

function buildElephant(R) {
  const A = art(), g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  body.add(mesh(A.unit, A.pink, 0, 1.75, 0, 1.0, 0.95, 1.45));
  const head = mesh(A.unit, A.pink, 0, 2.05, 1.35, 0.62, 0.62, 0.66); body.add(head);
  body.add(mesh(A.trunk, A.pink));
  for (const sx of [-1, 1]) {
    const ear = mesh(A.unit, A.ear, sx * 0.66, 2.2, 1.2, 0.07, 0.72, 0.62); ear.rotation.y = sx * 0.45; body.add(ear);
    const tusk = mesh(A.cone, A.ivory, sx * 0.3, 1.78, 1.82, 0.07, 0.55, 0.07); tusk.rotation.set(1.2, 0, sx * 0.25); body.add(tusk);
    const eye = mesh(A.unit, A.black, sx * 0.3, 2.22, 1.78, 0.07); body.add(eye);
  }
  const legs = [];
  for (const [lx, lz] of [[-0.55, 0.85], [0.55, 0.85], [-0.55, -0.85], [0.55, -0.85]]) {
    const pivot = new THREE.Group(); pivot.position.set(lx, 1.35, lz);
    pivot.add(mesh(A.cyl, A.pink, 0, -0.6, 0, 0.27, 1.25, 0.27)); legs.push(pivot); body.add(pivot);
  }
  const tail = mesh(A.cyl, A.pink, 0, 1.95, -1.45, 0.05, 0.9, 0.05); tail.rotation.x = -0.5; body.add(tail);
  const dir = R() < 0.5 ? 1 : -1, ph = R() * TAU;
  return {
    obj: g, base: 1.5, life: 16 + R() * 6, walk: { dir, speed: 2.3 },
    tick(it, dt, t, k) {
      const w = t * 5.2 + ph;
      legs.forEach((p, i) => { p.rotation.x = Math.sin(w + (i % 2 ? 0 : Math.PI) + (i > 1 ? Math.PI * 0.5 : 0)) * 0.5; });
      body.position.y = Math.abs(Math.sin(w)) * 0.08; body.rotation.z = Math.sin(w * 0.5) * 0.04;
      body.children[0].material.emissiveIntensity = 0.18 + 0.12 * Math.sin(t * 2);
    },
    dispose() {},
  };
}

function buildGnome(R) {
  const A = art(), g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  body.add(mesh(A.cone, A.coat, 0, 0.62, 0, 0.42, 1.0, 0.42));
  body.add(mesh(A.unit, A.skin, 0, 1.2, 0, 0.26));
  body.add(mesh(A.unit, A.skin, 0, 1.17, 0.26, 0.07)); // the nose
  const beard = mesh(A.cone, A.beard, 0, 0.94, 0.12, 0.26, 0.55, 0.2); beard.rotation.x = Math.PI; body.add(beard);
  const hat = mesh(A.cone, A.hat, 0, 1.78, 0, 0.3, 0.95, 0.3); hat.rotation.z = 0.15; body.add(hat);
  body.add(mesh(A.cyl, A.black, 0, 0.48, 0, 0.43, 0.06, 0.43));
  const arms = [];
  for (const sx of [-1, 1]) {
    const piv = new THREE.Group(); piv.position.set(sx * 0.34, 0.95, 0); piv.add(mesh(A.cyl, A.skin, 0, -0.22, 0, 0.07, 0.5, 0.07)); body.add(piv); arms.push(piv);
    body.add(mesh(A.unit, A.boot, sx * 0.16, 0.05, 0.06, 0.15, 0.1, 0.22));
  }
  const ph = R() * TAU;
  return {
    obj: g, base: 1.6, life: 10 + R() * 5,
    tick(it, dt, t, k) {
      const w = t * 6 + ph;
      body.position.y = Math.abs(Math.sin(w)) * 0.35; body.rotation.y = Math.sin(w * 0.5) * 0.9 + t * 0.4;
      arms[0].rotation.z = -1.4 + Math.sin(w) * 0.6; arms[1].rotation.z = 1.4 - Math.sin(w + 1) * 0.6;
      hat.rotation.z = 0.15 + Math.sin(w) * 0.12;
    },
    dispose() {},
  };
}

function buildJelly(R) {
  const A = art(), g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#ff7ad9', transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, fog: false }); // (plain alpha, not additive: additive vanishes into a bright daytime sky)
  const bell = mesh(A.half, mat, 0, 0, 0, 3.2, 2.4, 3.2); g.add(bell);
  const core = mesh(A.unit, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false, fog: false }), 0, 0.5, 0, 1.2, 0.9, 1.2); g.add(core);
  const tents = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU, piv = new THREE.Group(); piv.position.set(Math.cos(a) * 2.5, 0, Math.sin(a) * 2.5);
    piv.add(mesh(A.cone, mat, 0, -2.4, 0, 0.09, 4.8, 0.09)).rotation.x = Math.PI; // (a long thin cone, tip down)
    piv.children[0].rotation.x = Math.PI; tents.push(piv); g.add(piv);
  }
  const ph = R() * TAU, hue = R();
  return {
    obj: g, base: 2.2 + R() * 1.8, life: 14 + R() * 8, float: { y: 24 + R() * 26, drift: 1.2 },
    tick(it, dt, t, k) {
      const pulse = Math.sin(t * 1.8 + ph);
      bell.scale.set(3.2 * (1 + pulse * 0.1), 2.4 * (1 - pulse * 0.14), 3.2 * (1 + pulse * 0.1));
      tents.forEach((p, i) => { p.rotation.x = Math.sin(t * 1.5 + i) * 0.22; p.rotation.z = Math.cos(t * 1.2 + i * 1.7) * 0.22; });
      mat.color.setHSL((hue + t * 0.08) % 1, 0.85, 0.62);
    },
    dispose() { mat.dispose(); core.material.dispose(); },
  };
}

function buildEye(R) {
  const A = art(), g = new THREE.Group();
  const ball = mesh(A.unit, A.eyeMat, 0, 0, 0, 1); g.add(ball);
  const lid = mesh(A.half, new THREE.MeshStandardMaterial({ color: '#e6a0b0', roughness: 0.8, side: THREE.DoubleSide }), 0, 0, 0, 1.04); lid.rotation.x = Math.PI / 2; g.add(lid); // (an eyelid that swings down for a blink)
  const glow = new THREE.Sprite(art().glowMat('#c58cff', 0.35)); glow.scale.set(4.2, 4.2, 1); g.add(glow);
  const ph = R() * TAU;
  return {
    obj: g, base: 5 + R() * 4, life: 9 + R() * 6, float: { y: 14 + R() * 16, drift: 0.4 }, faceCam: true,
    tick(it, dt, t) {
      const blink = Math.pow(Math.max(0, Math.sin(t * 0.9 + ph)), 40); // a short blink every few seconds
      lid.rotation.x = Math.PI / 2 - blink * 1.5 * 0 + 0; lid.visible = blink > 0.05; lid.scale.y = 0.04 + blink * 1.0;
      lid.position.y = 0.9 - blink * 0.9;
      glow.material.opacity = 0.3 + Math.sin(t * 2 + ph) * 0.1;
    },
    dispose() { lid.material.dispose(); glow.material.dispose(); },
  };
}

function buildRainbow(R) {
  const g = new THREE.Group(), mats = [];
  RAINBOW.forEach((col, i) => {
    const m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(110 + i * 8, 117.5 + i * 8, 56, 1, 0, Math.PI), m); g.add(ring); mats.push(m);
  });
  return {
    obj: g, base: 1, life: 14 + R() * 6, sky: true, fade: true,
    apply(s) { mats.forEach((m) => { m.opacity = 0.5 * s; }); },
    tick() {}, dispose() { for (const m of mats) m.dispose(); g.traverse((o) => o.geometry?.dispose()); },
  };
}

// ---------------------------------------------------------------- the drifting rainbow motes
function buildMotes(n) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = Math.random() * TAU, r = 3 + Math.random() * 22; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = -2 + Math.random() * 16; pos[i * 3 + 2] = Math.sin(a) * r; ph[i] = Math.random(); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.55, map: radialTexture('#ffffff'), vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  pts.frustumCulled = false;
  return { pts, pos, col, ph, n };
}

// ---------------------------------------------------------------- the whole trip
export class TripWorld {
  constructor(game) {
    this.g = game; this.world = game.world; this.cam = game.camera;
    this.group = new THREE.Group(); this.group.name = 'trip';
    game.scene.add(this.group);
    this.lite = LIGHT_DEVICE || game.app?.settings?.quality === 'low';
    this.items = [];
    this.t = 0; this.k = 0; this.next = 0.8;
    this.motes = buildMotes(this.lite ? 60 : 150);
    this.group.add(this.motes.pts);
    const sm = this.world.skyMat.uniforms, w = this.world;
    this.orig = { top: sm.uTop.value.clone(), hor: sm.uHorizon.value.clone(), bot: sm.uBottom.value.clone(), hemi: w.hemi.color.clone(), hemiG: w.hemi.groundColor.clone(), sun: w.sun.color.clone(), fog: w.scene.fog?.color.clone(), course: w.course };
    this._c = new THREE.Color(); this._f = new THREE.Vector3(); this._r = new THREE.Vector3(); this._sparkT = 0;
    art();
  }

  /** `k` is the trip's strength, 0..1 (it ramps up over the first seconds). */
  update(dt, k) {
    this.t += dt; this.k = k;
    const w = this.world, o = this.orig;
    setTripSway(k);
    // the sky and the light slide round the colour wheel
    if (k > 0.001 && w.course === o.course) {
      const hue = (this.t * 0.07) % 1, c = this._c, m = 0.72 * k, h = 0.5 * k, sm = w.skyMat.uniforms;
      sm.uTop.value.copy(o.top).lerp(c.setHSL(hue, 0.7, 0.4), m);
      sm.uHorizon.value.copy(o.hor).lerp(c.setHSL((hue + 0.12) % 1, 0.75, 0.62), m);
      sm.uBottom.value.copy(o.bot).lerp(c.setHSL((hue + 0.3) % 1, 0.6, 0.55), m);
      w.hemi.color.copy(o.hemi).lerp(c.setHSL((hue + 0.5) % 1, 0.6, 0.72), h);
      w.hemi.groundColor.copy(o.hemiG).lerp(c.setHSL((hue + 0.75) % 1, 0.5, 0.45), h);
      w.sun.color.copy(o.sun).lerp(c.setHSL((hue + 0.2) % 1, 0.55, 0.82), h);
      if (o.fog) w.scene.fog.color.copy(o.fog).lerp(c.setHSL((hue + 0.12) % 1, 0.7, 0.62), m); // (the far hills fade into the same colour as the sky behind them)
    } else if (this._tinted && k <= 0.001) this._restoreLight();
    this._tinted = k > 0.001;
    this._motes(dt, k);
    // new things appear every so often, more as the trip gets going
    this.next -= dt;
    const max = Math.round((this.lite ? 3 : 7) * clamp01(k * 1.3));
    if (this.next <= 0 && k > 0.15) {
      this.next = 1.6 + Math.random() * 2.8 + (1 - k) * 3;
      if (this.items.filter((i) => !i.dying).length < max) this._spawn();
    }
    this._sparkle(dt, k);
    const cp = this.cam.position;
    for (let n = this.items.length - 1; n >= 0; n--) {
      const it = this.items[n];
      it.t += dt;
      if (k < 0.05 && !it.dying) { it.dying = true; it.life = Math.min(it.life, it.t + 0.9); }
      const grow = backOut(it.t / 0.9), shrink = 1 - smooth((it.t - (it.life - 0.9)) / 0.9), s = Math.max(0.0001, grow * shrink);
      if (it.apply) it.apply(s); else it.obj.scale.setScalar(it.base * s);
      it.tick(it, dt, it.t, k);
      if (it.walk) { const sp = it.walk.speed; it.obj.position.addScaledVector(it.vel, dt); this._ground(it.obj.position); }
      if (it.float) {
        it.obj.position.addScaledVector(it.vel, dt); it.obj.position.y = it.baseY + Math.sin(it.t * 0.7 + it.seed) * 1.5;
      }
      if (it.faceCam) it.obj.lookAt(cp);
      if (it.t >= it.life) this._remove(n, true);
    }
  }

  _ground(p) { const f = this.g.field; if (f?.height) p.y = f.height(p.x, p.z); }

  _spawn(force) {
    const A = art(), cam = this.cam, fwd = this._f, right = this._r;
    cam.getWorldDirection(fwd); fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, 1); fwd.normalize();
    right.set(-fwd.z, 0, fwd.x);
    const R = Math.random;
    const roll = R(), lite = this.lite;
    let kind = roll < 0.4 ? 'shroom' : roll < 0.52 ? 'elephant' : roll < 0.64 ? 'gnome' : roll < 0.78 ? 'jelly' : roll < 0.9 ? 'eye' : 'rainbow';
    if (lite && (kind === 'jelly' || kind === 'rainbow')) kind = 'shroom';
    if (kind === 'rainbow' && this.items.some((i) => i.kind === 'rainbow')) kind = 'shroom';
    if (force) kind = force;
    const build = { shroom: buildShroom, elephant: buildElephant, gnome: buildGnome, jelly: buildJelly, eye: buildEye, rainbow: buildRainbow }[kind];
    const it = build(R);
    it.kind = kind; it.t = 0; it.seed = R() * TAU; it.vel = new THREE.Vector3();
    const side = (R() < 0.5 ? -1 : 1) * (9 + R() * 32), cp = cam.position, p = it.obj.position;
    let ok = false;
    for (let tries = 0; tries < 5 && !ok; tries++) {
      const d = kind === 'rainbow' ? 330 : kind === 'jelly' || kind === 'eye' ? 60 + R() * 90 : 22 + R() * 60;
      const lat = kind === 'rainbow' ? 0 : kind === 'jelly' || kind === 'eye' ? (R() - 0.5) * 120 : (tries ? (R() < 0.5 ? -1 : 1) * (9 + R() * 32) : side);
      p.set(cp.x + fwd.x * d + right.x * lat, 0, cp.z + fwd.z * d + right.z * lat);
      const f = this.g.field;
      if (f?.height) { const y = f.height(p.x, p.z); if (!Number.isFinite(y)) continue; p.y = y; ok = f.surface ? f.surface(p.x, p.z) !== 'water' : true; } else ok = true;
      if (it.sky) { p.y = cp.y - 4; ok = true; }
    }
    if (!ok) { it.dispose(); return; }
    if (it.float) { it.baseY = p.y + it.float.y; p.y = it.baseY; it.vel.set(right.x * (R() - 0.5) * it.float.drift * 2, 0, right.z * (R() - 0.5) * it.float.drift * 2); }
    if (it.walk) { it.vel.copy(right).multiplyScalar(it.walk.dir * it.walk.speed); it.obj.rotation.y = Math.atan2(it.vel.x, it.vel.z); p.addScaledVector(right, -it.walk.dir * 14); }
    if (kind === 'gnome' || kind === 'shroom') it.obj.rotation.y = R() * TAU;
    if (it.sky) it.obj.lookAt(cp.x, p.y, cp.z);
    this.group.add(it.obj);
    this.items.push(it);
    this._burst(p, kind === 'rainbow' ? 0 : 18);
  }

  _remove(i, poof) {
    const it = this.items[i];
    if (poof) this._burst(it.obj.position, 14);
    this.group.remove(it.obj); it.dispose?.();
    this.items.splice(i, 1);
  }

  /** A puff of rainbow sparks (also when something appears or goes). */
  _burst(p, n) {
    const P = this.g.particles; if (!P || !n) return;
    P.emit(new THREE.Vector3(p.x, p.y + 1, p.z), this.lite ? Math.ceil(n / 2) : n, { speed: 3.5, up: 2.5, colors: RAINBOW, life: 1.1, gravity: -1.2, drag: 1.1, spread: 3, shape: 'glow', size: 0.5 });
  }

  /** Rainbow sparkles coming off your ball. */
  _sparkle(dt, k) {
    this._sparkT -= dt;
    if (this._sparkT > 0 || k < 0.2) return;
    this._sparkT = this.lite ? 0.18 : 0.07;
    const b = this.g.balls?.get?.(this.g.myId), p = b?.mesh?.position;
    if (!p || !b.mesh.visible) return;
    this.g.particles?.emit(p, 1, { speed: 0.9, up: 0.6, colors: RAINBOW, life: 0.9, gravity: -0.5, drag: 1, spread: 1, shape: 'glow', size: 0.34 });
  }

  _motes(dt, k) {
    const M = this.motes, cp = this.cam.position, c = this._c;
    M.pts.position.copy(cp);
    M.pts.material.opacity = 0.85 * smooth(k * 1.4);
    if (k <= 0.001) return;
    for (let i = 0; i < M.n; i++) {
      const y = M.pos[i * 3 + 1] + (0.5 + M.ph[i]) * dt;
      M.pos[i * 3 + 1] = y > 16 ? -3 : y;
      M.pos[i * 3] += Math.sin(this.t * 0.8 + M.ph[i] * 40) * 0.6 * dt;
      c.setHSL((M.ph[i] + this.t * 0.12) % 1, 0.9, 0.62);
      M.col[i * 3] = c.r; M.col[i * 3 + 1] = c.g; M.col[i * 3 + 2] = c.b;
    }
    M.pts.geometry.attributes.position.needsUpdate = true; M.pts.geometry.attributes.color.needsUpdate = true;
  }

  _restoreLight() {
    const w = this.world, o = this.orig, sm = w.skyMat.uniforms;
    if (w.course !== o.course) return; // (a new hole's sky has been set since: leave it)
    sm.uTop.value.copy(o.top); sm.uHorizon.value.copy(o.hor); sm.uBottom.value.copy(o.bot);
    w.hemi.color.copy(o.hemi); w.hemi.groundColor.copy(o.hemiG); w.sun.color.copy(o.sun);
    if (o.fog && w.scene.fog) w.scene.fog.color.copy(o.fog);
  }

  dispose() {
    for (let i = this.items.length - 1; i >= 0; i--) this._remove(i, false);
    this._restoreLight();
    setTripSway(0);
    this.group.remove(this.motes.pts); this.motes.pts.geometry.dispose(); this.motes.pts.material.dispose();
    this.group.parent?.remove(this.group);
  }
}
