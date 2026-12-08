// The cars on the drive home: a smooth lofted body (hood, glasshouse, boot) instead of a box, with wheel arches,
// rims, lamps, grille, plates, mirrors and door seams. Three shapes (sedan / hatch / SUV) so a street of them
// doesn't look like one car repeated. All static meshes get merged at the end (a few draw calls per car).
import * as THREE from 'three';
import { glowSprite, beamMesh, mergeScenery } from './race.js';
import { LIGHT_DEVICE, loadSettings } from './cosmetics.js';

const sgnp = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
const PI = Math.PI;

// slow devices (and the 'low' quality setting) get a lighter mesh: fewer segments, plain wheels
let liteAt = 0, liteVal = false;
export function liteDevice() {
  const now = Date.now();
  if (now - liteAt > 2000) { liteAt = now; try { liteVal = LIGHT_DEVICE || loadSettings().quality === 'low'; } catch { liteVal = LIGHT_DEVICE; } }
  return liteVal;
}

/** a smooth (monotone cubic) curve through [x, y] points */
export function curve(pts) {
  const n = pts.length, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** A lofted shell. Each station {z, y0, y1, hw, taper} is a rounded-rectangle ring (superellipse) between heights y0..y1,
 * half-width hw; ring angles run a0..a1 (a full turn = closed tube with end caps, otherwise an open arc), `grow` pushes the
 * surface outward (for trim strips that sit on a bigger shell). */
export function loft(stations, { n = 4.2, M = 28, a0 = 0, a1 = PI * 2, grow = 0, caps = true } = {}) {
  const open = Math.abs(a1 - a0 - PI * 2) > 1e-6;
  const R = open ? M + 1 : M, ex = 2 / n;
  const pos = [], idx = [];
  for (const s of stations) {
    const ym = (s.y0 + s.y1) / 2, hh = Math.max(0.002, (s.y1 - s.y0) / 2);
    for (let i = 0; i < R; i++) {
      const a = a0 + (a1 - a0) * (i / M), c = Math.cos(a), sn = Math.sin(a);
      let x = s.hw * sgnp(c, ex), y = ym + hh * sgnp(sn, ex);
      if (s.taper) x *= 1 - s.taper * (0.5 + 0.5 * sn);
      pos.push(x + grow * c, y + grow * sn, s.z);
    }
  }
  const K = stations.length, segs = open ? M : M;
  for (let k = 0; k < K - 1; k++) for (let i = 0; i < segs; i++) {
    const i1 = open ? i + 1 : (i + 1) % M;
    const p00 = k * R + i, p01 = k * R + i1, p10 = (k + 1) * R + i, p11 = (k + 1) * R + i1;
    idx.push(p00, p01, p10, p01, p11, p10);
  }
  if (!open && caps) {
    for (const [k, up] of [[0, false], [K - 1, true]]) {
      const base = pos.length / 3, s = stations[k];
      pos.push(0, (s.y0 + s.y1) / 2, s.z);
      for (let i = 0; i < M; i++) { const o = (k * R + i) * 3; pos.push(pos[o], pos[o + 1], pos[o + 2]); }
      for (let i = 0; i < M; i++) {
        const a = base + 1 + i, b = base + 1 + ((i + 1) % M);
        if (up) idx.push(base, a, b); else idx.push(base, b, a);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}

// ------------------------------------------------------------------ shapes
// z runs rear (-) to front (+). top = the top of the lower body (bonnet / belt / boot), bot = its underside,
// rise = how far the glasshouse stands above the belt, gw = glasshouse half-width.
const SHAPES = {
  sedan: {
    L: 4.5, hw: 0.9, wb: 1.4, wr: 0.34, belt: 0.1,
    top: curve([[-2.25, 0.72], [-2.05, 0.92], [-1.6, 0.99], [-0.2, 1.0], [0.9, 0.97], [1.6, 0.89], [2.25, 0.72]]),
    bot: curve([[-2.25, 0.46], [-2.05, 0.31], [-1.7, 0.27], [1.7, 0.27], [2.05, 0.31], [2.25, 0.44]]),
    gz: [-1.28, 1.02],
    rise: curve([[-1.28, 0], [-1.05, 0.17], [-0.75, 0.36], [-0.2, 0.43], [0.3, 0.42], [0.62, 0.29], [1.02, 0]]),
    gw: curve([[-1.28, 0.6], [-0.85, 0.79], [0.4, 0.79], [1.02, 0.64]]),
    roof: [-0.78, 0.34], bpillar: -0.34, rear: 'boot',
  },
  hatch: {
    L: 3.95, hw: 0.88, wb: 1.2, wr: 0.33, belt: 0.1,
    top: curve([[-1.98, 0.8], [-1.85, 0.97], [-1.2, 1.0], [0.8, 0.97], [1.45, 0.88], [1.98, 0.72]]),
    bot: curve([[-1.98, 0.44], [-1.8, 0.31], [-1.5, 0.27], [1.5, 0.27], [1.85, 0.31], [1.98, 0.43]]),
    gz: [-1.88, 0.88],
    rise: curve([[-1.88, 0.1], [-1.78, 0.3], [-1.55, 0.44], [-1.0, 0.5], [0.15, 0.5], [0.5, 0.36], [0.88, 0]]),
    gw: curve([[-1.88, 0.66], [-1.5, 0.78], [0.3, 0.78], [0.88, 0.64]]),
    roof: [-1.55, 0.32], bpillar: -0.5, rear: 'hatch',
  },
  suv: {
    L: 4.65, hw: 0.95, wb: 1.5, wr: 0.39, belt: 0.1,
    top: curve([[-2.33, 0.86], [-2.15, 1.08], [-1.8, 1.14], [0.1, 1.14], [0.95, 1.1], [1.7, 1.0], [2.33, 0.84]]),
    bot: curve([[-2.33, 0.56], [-2.1, 0.4], [-1.7, 0.36], [1.7, 0.36], [2.1, 0.4], [2.33, 0.52]]),
    gz: [-2.1, 1.1],
    rise: curve([[-2.1, 0.12], [-1.98, 0.36], [-1.7, 0.52], [-1.0, 0.56], [0.1, 0.56], [0.5, 0.52], [0.78, 0.36], [1.1, 0]]),
    gw: curve([[-2.1, 0.74], [-1.7, 0.84], [0.5, 0.84], [1.1, 0.68]]),
    roof: [-1.8, 0.5], bpillar: -0.5, rear: 'hatch',
  },
};
export const CAR_KINDS = Object.keys(SHAPES);

// shared materials (merging groups meshes by material look, so reuse keeps the draw calls down)
const MAT = {};
const std = (key, p) => (MAT[key] ||= new THREE.MeshStandardMaterial(p));
const glassMat = () => std('glass', { color: '#0d131a', roughness: 0.08, metalness: 0.55 });
const trimMat = () => std('trim', { color: '#0d0e10', roughness: 0.65, metalness: 0.15 });
const chromeMat = () => std('chrome', { color: '#b8c0c8', roughness: 0.25, metalness: 0.9 });
const rubberMat = () => trimMat(); // (tyres, arches, bumpers, grille: one dark material, so a car is only a handful of draw calls)
const archMat = () => trimMat();
const plateMat = () => (MAT.plate ||= new THREE.MeshLambertMaterial({ color: '#e8e6dc' }));
const paint = (color) => std('paint' + color, { color, roughness: 0.32, metalness: 0.45 });

let TYRE;
function wheelGeos(r, seg) {
  const key = r.toFixed(2) + seg;
  TYRE ||= {}; if (TYRE[key]) return TYRE[key];
  const w = 0.12;
  const prof = [[r * 0.62, -w], [r * 0.86, -w], [r * 0.985, -w * 0.72], [r, -w * 0.25], [r, w * 0.25], [r * 0.985, w * 0.72], [r * 0.86, w], [r * 0.62, w]].map(([x, y]) => new THREE.Vector2(x, y));
  const tyre = new THREE.LatheGeometry(prof, seg); tyre.rotateZ(PI / 2);
  return (TYRE[key] = tyre);
}

/** One wheel (axis along x): tyre, dark dish, five spokes and a hub cap (parked cars skip the spokes). */
function wheel(r, out, D) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(wheelGeos(r, D.seg), rubberMat()));
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.64, r * 0.64, 0.2, D.seg), std('dish', { color: '#2a2d33', roughness: 0.5, metalness: 0.6 }));
  dish.rotation.z = PI / 2; dish.position.x = out * -0.012; g.add(dish);
  if (D.spokes) {
    for (let i = 0; i < 5; i++) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.02, r * 0.58, 0.05), chromeMat());
      const a = (i / 5) * PI * 2;
      sp.position.set(out * 0.103, Math.cos(a) * r * 0.31, Math.sin(a) * r * 0.31);
      sp.rotation.x = -a; g.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.17, r * 0.17, 0.05, 8), chromeMat());
    hub.rotation.z = PI / 2; hub.position.x = out * 0.104; g.add(hub);
  }
  return g;
}

function plateTex(text) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#ece9de'; x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#1b3a8a'; x.fillRect(0, 0, 128, 12);
  x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(2, 2, 124, 60);
  x.fillStyle = '#111'; x.font = '700 34px "Barlow Condensed", Arial Narrow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 64, 40);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
let plateN = 0;
const plateMats = [];
function plate() {
  if (plateMats.length < 3) {
    const L = 'ABCDEFGHJKLMNPRSTUVWXYZ', D = '0123456789';
    const pick = (s) => s[Math.floor(Math.random() * s.length)];
    const text = pick(L) + pick(L) + pick(D) + ' ' + pick(D) + pick(L) + pick(L);
    plateMats.push(new THREE.MeshLambertMaterial({ map: plateTex(text) }));
  }
  return plateMats[plateN++ % plateMats.length];
}

const copTexCache = {};
function policeTex() {
  if (copTexCache.t) return copTexCache.t;
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#f2f4f6'; x.font = '700 50px "Barlow Condensed", Arial Narrow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('POLICE', 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (copTexCache.t = t);
}

/**
 * @param color    paint
 * @param lights   headlamps lit (with glow + beam on the ground); parked cars are dark
 * @param opts     { kind: 'sedan'|'hatch'|'suv', cop: bool, lite: bool (default: slow devices / low quality) }
 */
export function buildCar(color, lights = true, opts = {}) {
  const S = SHAPES[opts.kind] || SHAPES.sedan;
  const car = new THREE.Group();
  const { L, hw: HW, wb, wr, belt } = S;
  const zf = L / 2, zr = -L / 2;
  const body = paint(color);
  // (parked cars are seen from the road and don't need as much; slow devices get a lighter mesh again)
  const D = (opts.lite ?? liteDevice())
    ? lights ? { K: 16, M: 16, KG: 20, MG: 10, AM: 6, seg: 12, spokes: false } : { K: 12, M: 12, KG: 14, MG: 8, AM: 4, seg: 8, spokes: false }
    : lights ? { K: 24, M: 22, KG: 28, MG: 16, AM: 8, seg: 16, spokes: true } : { K: 18, M: 18, KG: 22, MG: 10, AM: 6, seg: 12, spokes: false };

  // plan-view rounding at the nose and tail, so the corners aren't square
  const hwAt = (z) => {
    const r = 0.75, d = Math.abs(z) - (L / 2 - r);
    let w = HW;
    if (d > 0) w = THREE.MathUtils.lerp(0.4, HW, Math.sqrt(Math.max(0, 1 - (d / r) * (d / r))));
    const flare = Math.exp(-((Math.abs(z) - wb) ** 2) / 0.2) * 0.025; // slight haunches over the wheels
    return w + flare;
  };

  // ---- lower body: a closed lofted tube
  const sts = [];
  const K = D.K;
  for (let k = 0; k <= K; k++) {
    const s = k / K, z = zr + L * (0.5 - 0.5 * Math.cos(PI * s)); // dense at the ends
    sts.push({ z, y0: S.bot(z), y1: S.top(z), hw: hwAt(z) });
  }
  const lower = new THREE.Mesh(loft(sts, { n: 4.6, M: D.M }), body);
  lower.castShadow = true; car.add(lower);

  // ---- glasshouse: half-rings standing on the belt line; dark glass with body-coloured roof, pillars and rails
  const gz0 = S.gz[0], gz1 = S.gz[1];
  const gst = [];
  const KG = D.KG;
  for (let k = 0; k <= KG; k++) {
    const z = gz0 + ((gz1 - gz0) * k) / KG;
    const base = S.top(z) - belt;
    gst.push({ z, y0: base, y1: base + belt + S.rise(z), hw: S.gw(z), taper: 0.2 });
  }
  const glass = new THREE.Mesh(loft(gst, { n: 3.2, M: D.MG, a0: 0, a1: PI }), glassMat());
  car.add(glass);
  const sub = (z0, z1) => gst.filter((s) => s.z >= z0 - 1e-6 && s.z <= z1 + 1e-6);
  const arcMesh = (list, a0, a1, grow = 0.012) => { if (list.length > 1) { const m = new THREE.Mesh(loft(list, { n: 3.2, M: D.AM, a0, a1, grow }), body); m.castShadow = true; car.add(m); } };
  // roof panel + rails
  arcMesh(sub(S.roof[0], S.roof[1]), 0.95, PI - 0.95);
  // A pillars + roof edge down the windscreen, C pillars down the back window
  arcMesh(sub(S.roof[1] - 0.02, gz1), 0, 0.42); arcMesh(sub(S.roof[1] - 0.02, gz1), PI - 0.42, PI);
  arcMesh(sub(gz0, S.roof[0] + 0.02), 0, 0.5); arcMesh(sub(gz0, S.roof[0] + 0.02), PI - 0.5, PI);
  // windscreen header + back window header
  arcMesh(sub(S.roof[1] - 0.06, S.roof[1] + 0.06), 0, PI, 0.012);
  arcMesh(sub(S.roof[0] - 0.06, S.roof[0] + 0.04), 0, PI, 0.012);
  // B pillar
  arcMesh(sub(S.bpillar - 0.07, S.bpillar + 0.07), 0, PI, 0.012);

  // ---- wheels + arches
  const wy = wr, wx = HW - 0.03;
  for (const sx of [-1, 1]) for (const wz of [wb, -wb * (S === SHAPES.hatch ? 0.98 : 1)]) {
    const arch = new THREE.Mesh(new THREE.CircleGeometry(wr * 1.2, 14), archMat());
    arch.rotation.y = sx * PI / 2; arch.position.set(sx * (hwAt(wz) + 0.004), wr + 0.07, wz); car.add(arch);
    const w = wheel(wr, sx, D); w.position.set(sx * wx, wy, wz); car.add(w);
  }

  // ---- nose: lamps, grille, bumper, plate
  const edgeZ = (x, dir) => { // the body's outline z at lateral x
    let lo = 0, hi = L / 2;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (hwAt(dir * m) >= x) lo = m; else hi = m; }
    return dir * lo;
  };
  const head = new THREE.MeshBasicMaterial({ color: lights ? new THREE.Color('#fff6d8').multiplyScalar(3) : '#8d979c' });
  const tail = new THREE.MeshBasicMaterial({ color: lights ? new THREE.Color('#ff2a2a').multiplyScalar(4) : '#6d1414' });
  const lampG = new THREE.SphereGeometry(0.5, 8, 6);
  const hy = S.top(zf - 0.2) - 0.14;
  for (const sx of [-1, 1]) {
    const x = HW * 0.66, zz = edgeZ(x, 1);
    const hl = new THREE.Mesh(lampG, head); hl.scale.set(0.3, 0.1, 0.12); hl.position.set(sx * x, hy, zz - 0.03); hl.rotation.y = sx * 0.28; car.add(hl);
    const bez = new THREE.Mesh(lampG, trimMat()); bez.scale.set(0.34, 0.135, 0.12); bez.position.set(sx * x, hy, zz - 0.045); bez.rotation.y = sx * 0.28; car.add(bez);
    const tx = HW * 0.7, tz = edgeZ(tx, -1), ty = S.top(zr + 0.2) - 0.12;
    const tl = new THREE.Mesh(lampG, tail); tl.scale.set(0.34, 0.1, 0.1); tl.position.set(sx * tx, ty, tz + 0.03); tl.rotation.y = -sx * 0.3; car.add(tl);
    if (lights) {
      const hg = glowSprite('#fff2c4', 1.5, 0.9); hg.position.set(sx * x, hy, zz + 0.12); car.add(hg);
      const tg = glowSprite('#ff3030', 0.85, 0.8); tg.position.set(sx * tx, ty, tz - 0.1); car.add(tg);
    }
  }
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.15, 0.08), trimMat()); grille.position.set(0, hy - 0.02, edgeZ(0.3, 1) - 0.02); car.add(grille);
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.015, 0.09), chromeMat()); grilleBar.position.set(0, hy + 0.06, edgeZ(0.3, 1) - 0.015); car.add(grilleBar);
  const intake = new THREE.Mesh(new THREE.BoxGeometry(HW * 1.05, 0.11, 0.08), trimMat()); intake.position.set(0, S.bot(zf - 0.12) + 0.09, edgeZ(HW * 0.5, 1) - 0.03); car.add(intake);
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(HW * 1.5, 0.04, 0.2), trimMat()); splitter.position.set(0, S.bot(zf - 0.2) + 0.015, zf - 0.28); car.add(splitter);
  const rearBar = new THREE.Mesh(new THREE.BoxGeometry(HW * 1.5, 0.05, 0.2), trimMat()); rearBar.position.set(0, S.bot(zr + 0.2) + 0.02, zr + 0.28); car.add(rearBar);
  const fp = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), plate()); fp.position.set(0, S.bot(zf - 0.12) + 0.19, zf - 0.07); car.add(fp);
  const rp = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21), plate()); rp.rotation.y = PI; rp.position.set(0, S.top(zr + 0.2) - 0.32, edgeZ(0.2, -1) - 0.012); car.add(rp);
  // wing mirrors
  for (const sx of [-1, 1]) {
    const mz = gz1 - (S === SHAPES.suv ? 0.5 : 0.36);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.2), body); m.position.set(sx * (S.gw(mz) + 0.12), S.top(mz) + 0.04, mz); m.castShadow = true; car.add(m);
    const mg = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.1), glassMat()); mg.position.set(sx * (S.gw(mz) + 0.12), S.top(mz) + 0.04, mz - 0.102); mg.rotation.y = PI; car.add(mg);
  }
  // door seams and handles on both flanks
  const seamZ = [S.bpillar + 0.55, S.bpillar - 0.02, S.bpillar - 0.62].filter((z) => z > gz0 + 0.1);
  for (const sx of [-1, 1]) {
    for (const z of seamZ) {
      const sm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.56, 0.012), trimMat());
      sm.position.set(sx * (hwAt(z) + 0.004), 0.7, z); car.add(sm);
    }
    for (const z of [S.bpillar + 0.45, S.bpillar - 0.1]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.022, 0.15), chromeMat());
      h.position.set(sx * (hwAt(z) + 0.01), S.top(z) - 0.1, z); car.add(h);
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.07, wb * 1.2), trimMat()); sill.position.set(sx * (HW - 0.0), 0.34, 0); car.add(sill);
  }
  // SUV / hatch roof rails and a rear wiper; sedan gets a tiny antenna
  if (S === SHAPES.suv) for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, S.roof[1] - S.roof[0] + 0.1), trimMat());
    rail.position.set(sx * 0.6, S.top(0) - belt + belt + S.rise(0) + 0.045, (S.roof[0] + S.roof[1]) / 2); car.add(rail);
  }

  // ---- police livery: black doors, POLICE lettering
  if (opts.cop) {
    const lowerSt = sts.filter((s) => s.z >= S.bpillar - 0.95 && s.z <= S.bpillar + 0.78);
    const panelMat = std('copdoor', { color: '#111418', roughness: 0.4, metalness: 0.4 });
    for (const [a0, a1] of [[-0.62, 0.3], [PI - 0.3, PI + 0.62]]) {
      const m = new THREE.Mesh(loft(lowerSt, { n: 4.6, M: 5, a0, a1, grow: 0.004 }), panelMat); car.add(m);
    }
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: policeTex(), transparent: true, depthWrite: false }));
      t.rotation.y = sx * PI / 2; t.position.set(sx * (hwAt(S.bpillar) + 0.012), 0.66, S.bpillar - 0.02); car.add(t);
    }
  }

  if (lights) car.add(beamMesh(3.2, 7, 7.5, 0.35));
  mergeScenery(car, new Set());
  car.userData.size = { L, W: HW * 2, kind: opts.kind || 'sedan' };
  car.userData.color = color; car.userData.kind = opts.kind || 'sedan';
  return car;
}
