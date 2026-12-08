// The golf cart model: lofted/curved body panels, flared fenders, moulded seats, a domed roof, real tyres with
// tread, lamps, grille, bumpers, steering column, golf bags (or the beverage girl's cooler).
// Everything static is baked once per variant into a handful of meshes (one per material) and the geometry is shared
// between every cart on the course, so eight carts cost almost the same as one.
import * as THREE from 'three';
import { metalEnv } from './envmap.js';

// seats in cart space (+z forward, +x is the cart's left)
export const SEATS = { driver: [0.3, -0.12], pass: [-0.3, -0.12] };
export const SEAT_Y = 0.62;
export const WHEEL_POS = [[0.58, 0.78], [-0.58, 0.78], [0.58, -0.78], [-0.58, -0.78]]; // wheel centres in cart space (x, z)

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

// ---------------------------------------------------------------- geometry helpers
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/** move/rotate/scale a geometry in place (rotation order YXZ, like the cart itself) */
function xf(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e); _p.set(x, y, z);
  if (Array.isArray(s)) _s.set(s[0], s[1], s[2]); else _s.setScalar(s);
  return geo.applyMatrix4(_m.compose(_p, _q, _s));
}

/** A smooth solid made by sweeping a rounded-rectangle cross-section along +z.
 *  stations: [{ z, w (half width), cy (centre height), h (half height), n (squareness, 2 = ellipse), crown (arch of the top) }] */
function loft(stations, P = 36) {
  const pos = [], idx = [];
  const ring = (s) => {
    const e = 2 / (s.n || 4), w = Math.max(s.w, 1e-4);
    const pts = [];
    for (let j = 0; j < P; j++) {
      const th = (j / P) * Math.PI * 2, c = Math.cos(th), si = Math.sin(th);
      const x = w * Math.sign(c) * Math.pow(Math.abs(c), e);
      let y = s.cy + s.h * Math.sign(si) * Math.pow(Math.abs(si), e);
      if (si > 0 && s.crown) y += s.crown * (1 - (x / w) * (x / w));
      pts.push([x, y, s.z]);
    }
    return pts;
  };
  const rings = stations.map(ring);
  for (const r of rings) for (const p of r) pos.push(...p);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < P; j++) {
      const a = i * P + j, b = i * P + (j + 1) % P, c = (i + 1) * P + j, d = (i + 1) * P + (j + 1) % P;
      idx.push(a, b, c, b, d, c);
    }
  }
  // flat end caps (own vertices so the edge stays crisp)
  const cap = (r, s, front) => {
    const base = pos.length / 3;
    let cx = 0, cy = 0;
    for (const p of r) { cx += p[0]; cy += p[1]; }
    pos.push(cx / P, cy / P, s.z);
    for (const p of r) pos.push(...p);
    for (let j = 0; j < P; j++) { const a = base + 1 + j, b = base + 1 + (j + 1) % P; if (front) idx.push(base, a, b); else idx.push(base, b, a); }
  };
  cap(rings[0], stations[0], false);
  cap(rings[rings.length - 1], stations[stations.length - 1], true);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** a box with properly rounded edges, centred on the origin (w along x, h along y, d along z) */
function softBox(w, h, d, r = 0.03, n = 4, P = 20) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const K = 3, rear = [], front = [];
  for (let k = K; k >= 0; k--) { // rear end, rounding over (rear-most first)
    const f = (k / K) * Math.PI / 2, inset = r * (1 - Math.cos(f));
    rear.push({ z: -d / 2 + r - r * Math.sin(f), w: w / 2 - inset, cy: 0, h: h / 2 - inset, n });
  }
  for (let k = 0; k <= K; k++) { // front end
    const f = (k / K) * Math.PI / 2, inset = r * (1 - Math.cos(f));
    front.push({ z: d / 2 - r + r * Math.sin(f), w: w / 2 - inset, cy: 0, h: h / 2 - inset, n });
  }
  return loft([...rear, ...front], P);
}

/** a curved mud-guard over a wheel: a thick arc, `span` radians each side of the top, `width` along x */
function fender(Ro, thick, width, span) {
  const Ri = Ro - thick, sh = new THREE.Shape(), a0 = Math.PI / 2 - span, a1 = Math.PI / 2 + span;
  sh.absarc(0, 0, Ro, a0, a1, false);
  sh.lineTo(Ri * Math.cos(a1), Ri * Math.sin(a1));
  sh.absarc(0, 0, Ri, a1, a0, true);
  sh.closePath();
  const bev = 0.009;
  const geo = new THREE.ExtrudeGeometry(sh, { depth: width - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev * 0.8, bevelSegments: 2, curveSegments: 22 });
  geo.translate(0, 0, -(width - 2 * bev) / 2);
  return geo.rotateY(Math.PI / 2);
}

/** a rod from a to b */
function rod(a, b, r, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), len = A.distanceTo(B);
  const geo = new THREE.CylinderGeometry(r, r, len, seg, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return geo.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
}
const cyl = (r, h, seg = 12) => new THREE.CylinderGeometry(r, r, h, seg);
const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg);

// ---------------------------------------------------------------- textures (shared)
let TREAD = null;
function treadTextures() {
  if (TREAD) return TREAD;
  const W = 512, H = 128, LUGS = 26;
  const mk = (base, gap, lug, side) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    // tread band is v 0.36 .. 0.64 of the profile
    const y0 = H * 0.36, y1 = H * 0.64, lw = W / LUGS;
    g.fillStyle = lug; g.fillRect(0, y0, W, y1 - y0);
    g.fillStyle = gap;
    for (let i = 0; i < LUGS; i++) {
      const x = i * lw;
      // herringbone chevron: two slanted gaps meeting in the middle of the tread
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + lw * 0.34, y0); g.lineTo(x + lw * 0.62, (y0 + y1) / 2); g.lineTo(x + lw * 0.34, (y0 + y1) / 2 + 2); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x, y1); g.lineTo(x + lw * 0.34, y1); g.lineTo(x + lw * 0.62, (y0 + y1) / 2); g.lineTo(x + lw * 0.34, (y0 + y1) / 2 - 2); g.closePath(); g.fill();
    }
    g.fillStyle = gap; g.fillRect(0, (y0 + y1) / 2 - 1.5, W, 3); // centre rib groove
    g.fillStyle = side; // sidewall: a moulded ring and a few raised ticks
    for (const v of [0.14, 0.86]) g.fillRect(0, H * v - 1.5, W, 3);
    for (let i = 0; i < 64; i++) { g.fillRect(i * (W / 64), H * 0.06, 2, H * 0.06); g.fillRect(i * (W / 64), H * 0.88, 2, H * 0.06); }
    return c;
  };
  const col = new THREE.CanvasTexture(mk('#26282b', '#080809', '#1a1b1d', '#34373b')); col.colorSpace = THREE.SRGBColorSpace; col.anisotropy = 8;
  const bump = new THREE.CanvasTexture(mk('#7a7a7a', '#000000', '#c8c8c8', '#bdbdbd')); bump.anisotropy = 8;
  return (TREAD = { col, bump });
}

// ---------------------------------------------------------------- shared materials
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const std = (c, r, m = 0, extra = {}) => { const x = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra }); if (m > 0.3) { x.envMap = metalEnv(); x.envMapIntensity = 0.85; } return x; };
  const tx = treadTextures();
  SHARED = {
    dark: std('#23272b', 0.65),
    rubber: std('#17181b', 0.92),
    floor: std('#1c1e21', 0.95),
    chrome: std('#d4dadf', 0.22, 0.85),
    alu: std('#b9c0c7', 0.38, 0.7),
    lamp: new THREE.MeshStandardMaterial({ color: '#fff6cf', emissive: '#fff0a8', emissiveIntensity: 0.6, roughness: 0.25 }),
    tail: new THREE.MeshStandardMaterial({ color: '#b3141e', emissive: '#7a0a10', emissiveIntensity: 0.5, roughness: 0.35 }),
    amber: new THREE.MeshStandardMaterial({ color: '#ffb23d', emissive: '#a35a00', emissiveIntensity: 0.4, roughness: 0.35 }),
    tyre: new THREE.MeshStandardMaterial({ color: '#ffffff', map: tx.col, bumpMap: tx.bump, bumpScale: 1.6, roughness: 0.92 }),
    rim: std('#cfd4d9', 0.3, 0.75),
    rimDark: std('#2a2d31', 0.55),
    cooler: std('#2f80ed', 0.4), coolerWhite: std('#f4f6f8', 0.4), coolerHardware: std('#c8d0d8', 0.3, 0.6),
    cream: std('#e9e2d0', 0.7), black: std('#111214', 0.7),
    hc0: std('#d9b24a', 0.6), hc1: std('#f4f4f4', 0.6), hc2: std('#2c8c4a', 0.6), hc3: std('#c8402f', 0.6),
    bagBlue: std('#1f3b73', 0.55), bagRed: std('#7a1f1f', 0.55),
    glass: new THREE.MeshStandardMaterial({ color: '#cfe8ff', transparent: true, opacity: 0.22, roughness: 0.04, metalness: 0.0, side: THREE.DoubleSide, envMap: metalEnv(), envMapIntensity: 0.9, depthWrite: false }),
  };
  return SHARED;
}
/** per-cart paint, seats and trim */
function paint(color, trim, girl) {
  const body = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12, envMap: metalEnv(), envMapIntensity: 0.55 });
  return {
    body,
    roof: girl ? new THREE.MeshPhysicalMaterial({ color: '#ff6fae', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15, envMap: metalEnv(), envMapIntensity: 0.45 }) : body,
    stripe: new THREE.MeshStandardMaterial({ color: trim, roughness: 0.4 }),
    seat: new THREE.MeshStandardMaterial({ color: girl ? '#f7f2ea' : '#3b2c22', roughness: 0.55 }),
    seatPipe: new THREE.MeshStandardMaterial({ color: girl ? '#d8cdbd' : '#1c1511', roughness: 0.6 }),
  };
}

// ---------------------------------------------------------------- the model, built once per variant
const CACHE = {};
function parts(girl) {
  const key = girl ? 'girl' : 'std';
  if (CACHE[key]) return CACHE[key];
  const acc = new Map();
  const put = (k, geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!acc.has(k)) acc.set(k, []);
    acc.get(k).push(g);
  };
  const W = [[0.58, 0.78], [-0.58, 0.78], [0.58, -0.78], [-0.58, -0.78]];
  const WY = 0.235;

  // ---- chassis & running gear (dark)
  put('dark', xf(softBox(1.12, 0.08, 2.3, 0.035), 0, 0.245, 0.03));
  put('dark', xf(softBox(0.3, 0.09, 0.5, 0.03), 0, 0.19, -0.6));            // motor can
  put('alu', xf(cyl(0.07, 0.34, 14), 0, 0.235, -0.78, 0, 0, Math.PI / 2));    // rear axle + diff
  put('dark', xf(new THREE.SphereGeometry(0.1, 14, 10), 0, 0.235, -0.78, 0, 0, 0, [1, 0.9, 1.1]));
  put('dark', xf(cyl(0.022, 1.2, 8), 0, 0.235, -0.78, 0, 0, Math.PI / 2));
  put('dark', xf(cyl(0.022, 1.2, 8), 0, 0.235, 0.78, 0, 0, Math.PI / 2));    // front axle
  for (const sx of [-0.4, 0.4]) {
    put('dark', xf(softBox(0.05, 0.025, 0.7, 0.01), sx, 0.27, -0.78));       // rear leaf springs
    put('chrome', xf(cyl(0.017, 0.2, 8), sx * 1.05, 0.33, -0.66, 0.35));      // shocks
    put('chrome', xf(cyl(0.017, 0.2, 8), sx * 1.05, 0.34, 0.66, -0.35));
    put('dark', xf(softBox(0.05, 0.04, 0.9, 0.012), sx * 0.98, 0.235, 0.03));   // chassis rails seen under the sills
  }

  // ---- front body: hood, cowl and nose
  put('body', xf(loft([
    { z: 0.44, w: 0.5, cy: 0.62, h: 0.225, n: 4.8, crown: 0.02 },
    { z: 0.58, w: 0.5, cy: 0.62, h: 0.225, n: 4.8, crown: 0.02 },
    { z: 0.86, w: 0.5, cy: 0.6, h: 0.2, n: 4.8, crown: 0.018 },
    { z: 1.04, w: 0.5, cy: 0.572, h: 0.172, n: 4.6, crown: 0.014 },
    { z: 1.17, w: 0.49, cy: 0.548, h: 0.15, n: 4.2, crown: 0.01 },
    { z: 1.235, w: 0.45, cy: 0.535, h: 0.135, n: 3.6, crown: 0.006 },
    { z: 1.265, w: 0.38, cy: 0.525, h: 0.115, n: 3 },
  ], 40)));
  // grille & bumper
  put('dark', xf(softBox(0.42, 0.12, 0.05, 0.015), 0, 0.5, 1.26));
  for (let k = 0; k < 4; k++) put('chrome', xf(softBox(0.36, 0.012, 0.02, 0.005), 0, 0.46 + k * 0.03, 1.293));
  put('rubber', xf(softBox(1.02, 0.1, 0.13, 0.045), 0, 0.395, 1.2));
  put('chrome', xf(cyl(0.017, 0.86, 10), 0, 0.47, 1.31, 0, 0, Math.PI / 2));       // push bar
  for (const sx of [-0.42, 0.42]) put('chrome', xf(cyl(0.017, 0.14, 8), sx, 0.43, 1.25, Math.PI / 2));
  for (const sx of [-1, 1]) {
    put('stripe', xf(softBox(0.012, 0.035, 0.6, 0.005), sx * 0.503, 0.575, 0.78));      // hood-side stripe
    put('stripe', xf(softBox(0.012, 0.035, 0.46, 0.005), sx * 0.503, 0.535, -0.82));    // rear-body stripe
  }
  // headlights: chrome bezel, lens, little amber indicators, a badge over the grille
  for (const sx of [-1, 1]) {
    put('chrome', xf(new THREE.TorusGeometry(0.058, 0.011, 8, 22), sx * 0.285, 0.565, 1.262, 0, sx * 0.25));
    put('lamp', xf(new THREE.SphereGeometry(0.056, 14, 10), sx * 0.285, 0.565, 1.252, 0, sx * 0.25, 0, [1, 1, 0.55]));
    put('amber', xf(softBox(0.04, 0.03, 0.05, 0.012), sx * 0.41, 0.6, 1.215, 0, sx * 0.9));
  }
  put('chrome', xf(new THREE.SphereGeometry(0.03, 12, 8), 0, 0.605, 1.268, 0, 0, 0, [1.5, 0.8, 0.35]));

  // ---- fenders: a raised arch over each wheel, joined to the body
  for (const [x, z] of W) {
    const front = z > 0;
    put('body', xf(fender(0.305, 0.03, 0.27, front ? 1.18 : 1.1), x, WY, z));
    // moulded rubbing strip on the outer lip
    put('rubber', xf(fender(0.31, 0.012, 0.012, front ? 1.18 : 1.1), x + Math.sign(x) * 0.126, WY, z));
  }

  // ---- floor, sills and step boards
  put('floor', xf(softBox(1.02, 0.03, 0.98, 0.012), 0, 0.255, 0.03));
  for (let k = 0; k < 10; k++) put('rubber', xf(softBox(0.98, 0.008, 0.026, 0.004), 0, 0.272, -0.4 + k * 0.1)); // ribbed mat
  for (const sx of [-1, 1]) {
    put('body', xf(softBox(0.075, 0.24, 1.02, 0.03), sx * 0.605, 0.395, 0.03));        // rocker panel
    put('stripe', xf(softBox(0.014, 0.05, 0.9, 0.006), sx * 0.64, 0.45, 0.03));       // side stripe
    put('rubber', xf(softBox(0.17, 0.028, 0.92, 0.012), sx * 0.64, 0.25, 0.03));     // step board
    for (let k = 0; k < 7; k++) put('dark', xf(softBox(0.14, 0.008, 0.03, 0.004), sx * 0.64, 0.268, -0.34 + k * 0.115));
  }
  put('dark', xf(softBox(1.04, 0.34, 0.05, 0.02), 0, 0.44, 0.45));                      // toe board
  put('rubber', xf(softBox(0.16, 0.03, 0.12, 0.012), SEATS.driver[0] - 0.05, 0.31, 0.3, -0.4)); // brake
  put('rubber', xf(softBox(0.09, 0.03, 0.2, 0.012), SEATS.driver[0] + 0.14, 0.31, 0.3, -0.4)); // accelerator
  // dash: dark pad, cup holders, scorecard clip, grab handle
  put('dark', xf(softBox(0.94, 0.04, 0.17, 0.016), 0, 0.915, 0.53, -0.07));
  for (const sx of [-0.12, 0.05]) put('black', xf(cyl(0.035, 0.012, 14), sx - 0.28, 0.936, 0.52));
  put('dark', xf(softBox(0.22, 0.035, 0.12, 0.012), -0.31, 0.936, 0.55));
  put('cream', xf(softBox(0.18, 0.004, 0.1, 0.002), -0.31, 0.957, 0.55));
  put('alu', xf(new THREE.TorusGeometry(0.1, 0.012, 8, 18, Math.PI), -0.3, 0.95, 0.47, 0, 0, 0)); // passenger grab handle
  // key switch and forward/reverse lever
  put('chrome', xf(cyl(0.012, 0.02, 8), 0.12, 0.87, 0.43, Math.PI / 2));
  put('dark', xf(softBox(0.025, 0.11, 0.03, 0.01), 0.04, 0.9, 0.5, 0.35));

  // ---- seating: moulded base, split cushions with piping, a deep backrest and its shell
  put('body', xf(softBox(1.04, 0.36, 0.6, 0.06), 0, 0.45, -0.12));
  for (const sx of [-1, 1]) {
    const cx = sx * 0.295;
    put('seat', xf(softBox(0.55, 0.14, 0.52, 0.055), cx, SEAT_Y - 0.07, -0.12, 0.03));     // cushion, slight tilt to the back
    put('seatPipe', xf(softBox(0.57, 0.02, 0.54, 0.01), cx, SEAT_Y - 0.145, -0.12));
    put('seat', xf(softBox(0.55, 0.52, 0.11, 0.05), cx, SEAT_Y + 0.28, -0.4, -0.13));      // backrest
    put('seatPipe', xf(softBox(0.5, 0.012, 0.012, 0.005), cx, SEAT_Y + 0.21, -0.347, -0.13));
    put('seatPipe', xf(softBox(0.5, 0.012, 0.012, 0.005), cx, SEAT_Y + 0.37, -0.364, -0.13));
    put('seatPipe', xf(softBox(0.012, 0.44, 0.012, 0.005), cx, SEAT_Y + 0.28, -0.341, -0.13));
  }
  put('body', xf(softBox(1.18, 0.62, 0.06, 0.03), 0, SEAT_Y + 0.28, -0.5, -0.13));        // backrest shell
  put('alu', xf(new THREE.TorusGeometry(0.2, 0.014, 8, 20, Math.PI), 0, SEAT_Y + 0.6, -0.56, 0, 0, 0)); // rear grab handle
  put('rubber', xf(softBox(0.16, 0.012, 0.16, 0.005), 0, SEAT_Y - 0.003, -0.12));         // divider between cushions

  // ---- rear body: deck for the bags (or the cooler), tail lamps, bumper
  put('body', xf(loft([
    { z: -1.15, w: 0.46, cy: 0.52, h: 0.125, n: 3.6, crown: 0.004 },
    { z: -1.1, w: 0.5, cy: 0.53, h: 0.14, n: 4.4, crown: 0.008 },
    { z: -0.92, w: 0.5, cy: 0.535, h: 0.145, n: 4.8, crown: 0.01 },
    { z: -0.6, w: 0.5, cy: 0.535, h: 0.145, n: 4.8, crown: 0.01 },
    { z: -0.44, w: 0.5, cy: 0.53, h: 0.14, n: 4.8, crown: 0.01 },
  ], 36)));
  put('stripe', xf(softBox(0.9, 0.025, 0.02, 0.008), 0, 0.5, -1.155));
  put('rubber', xf(softBox(1.0, 0.09, 0.1, 0.04), 0, 0.395, -1.17));
  for (const sx of [-0.34, 0.34]) {
    put('chrome', xf(softBox(0.17, 0.085, 0.03, 0.012), sx, 0.54, -1.163));
    put('tail', xf(softBox(0.14, 0.06, 0.03, 0.012), sx, 0.54, -1.173));
  }
  put('cream', xf(softBox(0.18, 0.075, 0.012, 0.004), 0, 0.46, -1.157));

  // ---- roof: a domed canopy that droops front and back, trim edge, posts
  const roofSt = [
    { z: -0.96, w: 0.6, cy: 1.915, h: 0.026, n: 3.4 },
    { z: -0.88, w: 0.67, cy: 1.945, h: 0.032, n: 3.6, crown: 0.012 },
    { z: -0.5, w: 0.7, cy: 1.97, h: 0.036, n: 3.8, crown: 0.03 },
    { z: 0.1, w: 0.7, cy: 1.98, h: 0.036, n: 3.8, crown: 0.036 },
    { z: 0.6, w: 0.7, cy: 1.975, h: 0.036, n: 3.8, crown: 0.034 },
    { z: 0.9, w: 0.67, cy: 1.945, h: 0.032, n: 3.6, crown: 0.02 },
    { z: 0.99, w: 0.6, cy: 1.905, h: 0.026, n: 3.4 },
  ];
  put('roof', xf(loft(roofSt, 40)));
  put('stripe', xf(loft(roofSt.map((s) => ({ ...s, w: s.w + 0.004, cy: s.cy - s.h * 0.6, h: s.h * 0.42, crown: 0 })), 40), 0, 0, 0));
  put('dark', xf(loft(roofSt.map((s) => ({ ...s, w: s.w * 0.9, cy: s.cy - s.h - 0.012, h: 0.006, crown: 0 })), 24))); // headliner
  for (const sx of [-1, 1]) {
    put('alu', rod([sx * 0.585, 0.6, -0.55], [sx * 0.585, 1.9, -0.62], 0.021));                // rear posts
    put('dark', rod([sx * 0.6, 0.88, 0.64], [sx * 0.6, 1.88, 0.5], 0.026));                    // windshield pillars
    put('alu', xf(cyl(0.032, 0.03, 10), sx * 0.585, 0.605, -0.55));                            // post feet
    put('alu', xf(softBox(0.1, 0.02, 0.06, 0.008), sx * 0.6, 0.89, 0.645));                    // windshield hinge blocks
  }
  put('dark', xf(softBox(1.2, 0.03, 0.03, 0.01), 0, 0.88, 0.642, -0.12));                       // windshield bottom rail
  put('dark', xf(softBox(1.2, 0.034, 0.03, 0.01), 0, 1.875, 0.503, -0.12));                     // top rail
  put('dark', xf(softBox(1.2, 0.025, 0.03, 0.01), 0, 1.38, 0.572, -0.12));                      // a middle rail (it folds)
  put('dark', xf(softBox(0.05, 0.12, 0.05, 0.015), 0, 1.78, 0.52));                             // mirror mount
  put('black', xf(softBox(0.3, 0.075, 0.025, 0.01), 0, 1.76, 0.49, 0.04));                      // rear-view mirror
  put('chrome', xf(softBox(0.27, 0.05, 0.004, 0.002), 0, 1.76, 0.4765, 0.04));

  // ---- steering column and wheel (the wheel itself is a separate group so it can turn)
  put('dark', rod([SEATS.driver[0], 0.87, 0.5], [SEATS.driver[0], 1.0, 0.31], 0.024));
  put('dark', xf(softBox(0.09, 0.07, 0.07, 0.02), SEATS.driver[0], 0.9, 0.5));

  // ---- golf bags, or the beverage cooler
  if (girl) {
    put('cooler', xf(softBox(0.9, 0.42, 0.5, 0.05), 0, 0.855, -0.75));
    put('coolerWhite', xf(softBox(0.95, 0.08, 0.55, 0.035), 0, 1.09, -0.75));
    put('coolerWhite', xf(softBox(0.3, 0.05, 0.07, 0.02), 0, 1.15, -0.75));
    for (const sx of [-0.12, 0.12]) put('coolerWhite', xf(softBox(0.05, 0.08, 0.06, 0.015), sx, 1.12, -0.75));
    for (const sx of [-0.43, 0.43]) put('coolerHardware', xf(softBox(0.05, 0.12, 0.08, 0.015), sx, 1.0, -0.75));
    put('coolerHardware', xf(softBox(0.9, 0.015, 0.012, 0.005), 0, 0.68, -0.495)); // lower trim
    // a tub of ice, a cap on top, and a little towel
    put('cream', xf(cyl(0.05, 0.02, 12), 0.25, 1.15, -0.62));
  } else {
    // bags lean back against the rear body; each has a Lathe body, a cuff, a pocket, strap and a few clubs
    const bagBody = [[0, 0], [0.085, 0.0], [0.108, 0.04], [0.118, 0.2], [0.124, 0.48], [0.13, 0.7], [0.138, 0.8], [0.14, 0.86], [0.125, 0.862]];
    for (const sx of [-0.25, 0.25]) {
      const col = sx < 0 ? 'bagBlue' : 'bagRed';
      const lean = -0.25, cx = sx, cz = -0.83, by = 0.66;
      put(col, xf(lathe(bagBody, 22), cx, by, cz, lean));
      put('black', xf(cyl(0.121, 0.012, 20), cx - 0.0, by + 0.857 * Math.cos(lean), cz + 0.857 * Math.sin(lean), lean)); // dark opening
      put('cream', xf(lathe([[0.13, 0.5], [0.135, 0.5], [0.139, 0.55], [0.1385, 0.575], [0.131, 0.575]], 22), cx, by, cz, lean)); // band
      put('cream', xf(softBox(0.17, 0.3, 0.07, 0.03), cx, 0.88, -0.7, lean));                                           // pocket
      put('black', xf(softBox(0.14, 0.012, 0.012, 0.005), cx, 0.99, -0.67, lean));                                       // zip
      put('black', xf(softBox(0.04, 0.2, 0.025, 0.01), cx + 0.1 * Math.sign(sx), 1.05, -0.78, lean));                    // carry strap
      put('black', xf(new THREE.TorusGeometry(0.14, 0.008, 6, 20), cx, 1.34, -0.97, lean + Math.PI / 2 - 0.1));          // rim ring
      // a cart strap holding the bags in
      put('rubber', xf(softBox(0.62, 0.035, 0.012, 0.005), 0, 0.93, -0.68, lean));
      for (let k = 0; k < 5; k++) {
        const ox = (k - 2) * 0.045 + sx, shaftLen = 0.26 + (k % 3) * 0.05;
        put('chrome', rod([ox, 1.38 + (k % 2) * 0.02, -0.88 - k * 0.012], [ox + (k - 2) * 0.012, 1.38 + shaftLen, -0.99 - k * 0.012], 0.0085, 5));
        const hc = ['hc0', 'hc1', 'hc2', 'hc3', 'hc0'][(k + (sx < 0 ? 0 : 2)) % 5];
        const big = k === 0 || k === 4;
        put(hc, xf(new THREE.SphereGeometry(big ? 0.045 : 0.034, 10, 8), ox + (k - 2) * 0.012, 1.38 + shaftLen + 0.03, -0.99 - k * 0.012, 0, 0, 0, big ? [1, 1.35, 1.1] : [1, 1.1, 1]));
      }
    }
    put('dark', rod([-0.08, 1.12, -0.94], [-0.02, 1.62, -1.04], 0.013)); // umbrella tube
    put('dark', xf(cyl(0.02, 0.07, 8), -0.015, 1.65, -1.045, -0.25));
    put('alu', xf(cyl(0.018, 0.14, 8), 0, 0.64, -1.0, Math.PI / 2, 0, 0)); // grab-bar for the bags
  }
  // ---- merge: one geometry per material
  const merged = new Map();
  for (const [k, geos] of acc) {
    const n = geos.reduce((t, q) => t + q.attributes.position.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const q of geos) {
      pos.set(q.attributes.position.array, o * 3);
      nor.set(q.attributes.normal.array, o * 3);
      o += q.attributes.position.count;
      q.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.computeBoundingSphere();
    geo.dispose = () => {}; // shared between carts: never freed by one of them
    merged.set(k, geo);
  }

  // wheels: lathe tyre with sidewall bulge + tread, dished steel rim, lug nuts, centre cap
  const tyre = lathe([[0.128, -0.07], [0.152, -0.088], [0.2, -0.094], [0.228, -0.078], [0.2375, -0.05], [0.24, -0.022], [0.24, 0.022], [0.2375, 0.05], [0.228, 0.078], [0.2, 0.094], [0.152, 0.088], [0.128, 0.07]], 40).rotateZ(Math.PI / 2);
  const rim = [
    lathe([[0, -0.096], [0.03, -0.1], [0.047, -0.092], [0.052, -0.078], [0.115, -0.078], [0.14, -0.066], [0.148, -0.045], [0.148, 0.06]], 28).rotateZ(Math.PI / 2),
    lathe([[0.138, -0.078], [0.148, -0.074], [0.152, -0.06]], 28).rotateZ(Math.PI / 2),
  ];
  const lugs = [];
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; lugs.push(xf(cyl(0.011, 0.016, 8), 0.09, 0.075 * Math.cos(a), 0.075 * Math.sin(a), 0, 0, Math.PI / 2)); }
  const cap = lathe([[0, -0.108], [0.034, -0.104], [0.046, -0.092], [0.044, -0.082]], 20).rotateZ(Math.PI / 2);
  const mergeSimple = (arr) => {
    const gs = arr.map((q) => (q.index ? q.toNonIndexed() : q));
    const n = gs.reduce((t, q) => t + q.attributes.position.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const q of gs) { pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3); o += q.attributes.position.count; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.computeBoundingSphere();
    geo.dispose = () => {};
    return geo;
  };
  // the rim geometry is built with its face toward +x; the far-side wheels get a copy turned round
  const rimR = mergeSimple([...rim, ...lugs]), capR = mergeSimple([cap]);
  const rimL = rimR.clone().rotateY(Math.PI), capL = capR.clone().rotateY(Math.PI);
  for (const q of [rimL, capL]) q.dispose = () => {};
  tyre.dispose = () => {};
  return (CACHE[key] = { merged, tyre, rimR, rimL, capR, capL, W, WY });
}

// ---------------------------------------------------------------- the cart
export function buildCart(color = '#ffffff', trim = '#2e7d32', girl = false) {
  const P = parts(girl), S = shared(), M = { ...S, ...paint(color, trim, girl) };
  const g = new THREE.Group();
  for (const [k, geo] of P.merged) { const me = new THREE.Mesh(geo, M[k]); me.castShadow = true; me.receiveShadow = k === 'body'; g.add(me); }
  // windshield: tinted glass between the pillars, raked back like the frame
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.17, 1.0), S.glass);
  ws.position.set(0, 1.375, 0.572); ws.rotation.x = -0.12; g.add(ws);
  // steering wheel: rim, hub and three spokes in a group tilted toward the driver; the whole group is `steer`
  const wheel = new THREE.Group();
  const rimG = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.021, 8, 26), M.dark); wheel.add(rimG);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.04, 12).rotateX(Math.PI / 2), M.dark); wheel.add(hub);
  for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.022, 0.016), M.dark); sp.position.set(0.075 * Math.cos(k * 2.094 + 0.5), 0.075 * Math.sin(k * 2.094 + 0.5), 0); sp.rotation.z = k * 2.094 + 0.5; wheel.add(sp); }
  wheel.position.set(SEATS.driver[0], 1.03, 0.31); wheel.rotation.x = 0.6;
  g.add(wheel);
  g.userData.steer = wheel;
  // wheels
  g.userData.wheels = [];
  g.userData.pivots = [];
  for (const [x, z] of P.W) {
    const w = new THREE.Mesh(P.tyre, M.tyre); g.userData.wheels.push(w);
    if (z > 0) { // the front wheels hang from pivots so they can steer
      const pv = new THREE.Group(); pv.position.set(x, P.WY, z); pv.add(w); g.add(pv); g.userData.pivots.push(pv);
    } else { w.position.set(x, P.WY, z); g.add(w); }
    const left = x < 0;
    w.add(new THREE.Mesh(left ? P.rimL : P.rimR, M.rim), new THREE.Mesh(left ? P.capL : P.capR, M.rimDark));
  }
  if (girl) {
    // "COLD BREWS" painted on the cooler (back and both sides)
    const decal = new THREE.MeshBasicMaterial({ map: coolerDecal(), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const [x, z, ry, w] of [[0, -1.006, Math.PI, 0.78], [-0.456, -0.75, -Math.PI / 2, 0.42], [0.456, -0.75, Math.PI / 2, 0.42]]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.4), decal); d.position.set(x, 0.86, z); d.rotation.y = ry; g.add(d);
    }
  }
  g.rotation.order = 'YXZ';
  return g;
}

/** Visual-only cart motion: turns the steering wheel and the front wheels to match how the cart is actually turning.
 *  Call once per frame with the cart's (smoothed) yaw and signed speed. Leaves the result in mesh.userData.steerAng (radians at the road wheels). */
export function animateCart(mesh, yaw, sp, dt) {
  const u = mesh.userData;
  if (u.lastYaw === undefined) u.lastYaw = yaw;
  let dy = yaw - u.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); u.lastYaw = yaw;
  const rate = dt > 0 ? dy / dt : 0;
  const v = Math.abs(sp) < 0.4 ? 0 : sp;
  const target = v ? Math.max(-0.55, Math.min(0.55, Math.atan(rate * 1.56 / v))) : (u.steerAng || 0) * 0.9;
  u.steerAng = (u.steerAng || 0) + (target - (u.steerAng || 0)) * Math.min(1, dt * 7);
  for (const pv of u.pivots || []) pv.rotation.y = u.steerAng;
  if (u.steer) u.steer.rotation.z = -u.steerAng * 4;
  return u.steerAng;
}
