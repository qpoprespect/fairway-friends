// Procedural golfer generator (drawn cartoon-style by character.js: toon shading and ink outlines).
// Bodies are modelled as smooth unions of anatomical shapes (signed distance functions), meshed with
// surface nets, skinned to a simple skeleton by how close each vertex is to each bone's shapes, and
// split into material groups (skin, shirt, trousers, belt, shoes). Heads, hair and hands are built the
// same way at a finer resolution and ride rigidly on their bones. Results are cached per body type.
import * as THREE from 'three';

// ------------------------------------------------------------------ SDF primitives
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function sdEllipsoid(cx, cy, cz, rx, ry, rz) {
  return (x, y, z) => {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const qx = px / rx, qy = py / ry, qz = pz / rz;
    const k1 = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-9;
    return (k0 * (k0 - 1)) / k1;
  };
}

// cone with rounded ends between a (radius r1) and b (radius r2) — Inigo Quilez's formula
function sdRoundCone(a, b, r1, r2) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2];
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x, y, z) => {
    const pax = x - a[0], pay = y - a[1], paz = z - a[2];
    const yy = pax * bax + pay * bay + paz * baz;
    const zz = yy - l2;
    const wx = pax * l2 - bax * yy, wy = pay * l2 - bay * yy, wz = paz * l2 - baz * yy;
    const x2 = wx * wx + wy * wy + wz * wz;
    const y2 = yy * yy * l2, z2 = zz * zz * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
  };
}

function sdTorusY(cx, cy, cz, R, r, sx = 1, sz = 1) {
  return (x, y, z) => {
    const qx = (x - cx) / sx, qz = (z - cz) / sz;
    const q = Math.sqrt(qx * qx + qz * qz) - R;
    const qy = y - cy;
    return Math.sqrt(q * q + qy * qy) - r;
  };
}

function smin(a, b, k) {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a, b, k) { return -smin(-a, -b, k); }

// A primitive: distance function, bone it moves with, blend radius, layer and bounding box.
function prim(d, bone, k, aabb, opts = {}) {
  return { d, bone, k, aabb, layer: opts.layer || 'skin', clip: opts.clip || null, sub: !!opts.sub };
}
function boxAround(points, pad) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], p[i] - pad); b[i + 3] = Math.max(b[i + 3], p[i] + pad); }
  return b;
}
const E = (c, r, bone, k, opts) => prim(sdEllipsoid(c[0], c[1], c[2], r[0], r[1], r[2]), bone, k, boxAround([c], Math.max(r[0], r[1], r[2])), opts);
const C = (a, b, r1, r2, bone, k, opts) => prim(sdRoundCone(a, b, r1, r2), bone, k, boxAround([a, b], Math.max(r1, r2)), opts);
const mirror = (p) => [-p[0], p[1], p[2]];
const tag = (p, t) => { p.tag = t; return p; };

// ------------------------------------------------------------------ surface nets mesher
const CUBE_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

function surfaceNets(field, bounds, res) {
  const [x0, y0, z0, x1, y1, z1] = bounds;
  const nx = Math.ceil((x1 - x0) / res) + 1, ny = Math.ceil((y1 - y0) / res) + 1, nz = Math.ceil((z1 - z0) / res) + 1;
  const vals = new Float32Array(nx * ny * nz);
  const idx = (i, j, k) => i + nx * (j + ny * k);
  // coarse pass: only sample finely where the surface can be
  const F = 4, cr = res * F;
  const cx = Math.ceil((nx - 1) / F) + 1, cy = Math.ceil((ny - 1) / F) + 1, cz = Math.ceil((nz - 1) / F) + 1;
  const cv = new Float32Array(cx * cy * cz);
  const cidx = (i, j, k) => i + cx * (j + cy * k);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) cv[cidx(i, j, k)] = field(x0 + i * cr, y0 + j * cr, z0 + k * cr);
  const near = cr * 1.9;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const ci = Math.min(cx - 2, Math.floor(i / F)), cj = Math.min(cy - 2, Math.floor(j / F)), ck = Math.min(cz - 2, Math.floor(k / F));
    let mn = Infinity, sgn = 0;
    for (let c = 0; c < 8; c++) {
      const v = cv[cidx(ci + (c & 1), cj + ((c >> 1) & 1), ck + ((c >> 2) & 1))];
      const a = Math.abs(v);
      if (a < mn) { mn = a; sgn = v; }
    }
    vals[idx(i, j, k)] = mn < near ? field(x0 + i * res, y0 + j * res, z0 + k * res) : sgn;
  }
  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corner = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const v = vals[idx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
      corner[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of CUBE_EDGES) {
      const va = corner[a], vb = corner[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t;
      sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n++;
    }
    cellVert[idx(i, j, k)] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * res, y0 + (j + sy / n) * res, z0 + (k + sz / n) * res);
  }
  const tris = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, d, c, a, c, b); else tris.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v0 = vals[idx(i, j, k)] < 0;
    if (i < nx - 1 && j > 0 && k > 0 && v0 !== (vals[idx(i + 1, j, k)] < 0))
      quad(cellVert[idx(i, j - 1, k - 1)], cellVert[idx(i, j, k - 1)], cellVert[idx(i, j, k)], cellVert[idx(i, j - 1, k)], !v0);
    if (j < ny - 1 && i > 0 && k > 0 && v0 !== (vals[idx(i, j + 1, k)] < 0))
      quad(cellVert[idx(i - 1, j, k - 1)], cellVert[idx(i - 1, j, k)], cellVert[idx(i, j, k)], cellVert[idx(i, j, k - 1)], !v0);
    if (k < nz - 1 && i > 0 && j > 0 && v0 !== (vals[idx(i, j, k + 1)] < 0))
      quad(cellVert[idx(i - 1, j - 1, k)], cellVert[idx(i, j - 1, k)], cellVert[idx(i, j, k)], cellVert[idx(i - 1, j, k)], !v0);
  }
  return { pos: new Float32Array(pos), tris };
}

// ------------------------------------------------------------------ model evaluation helpers
function makeModel(prims, adjust = {}) {
  const layers = [...new Set(prims.map((p) => p.layer))];
  const byLayer = Object.fromEntries(layers.map((L) => [L, prims.filter((p) => p.layer === L)]));
  for (const p of prims) {
    const pad = Math.max(p.k, 0.015) + 0.01;
    p.box = [p.aabb[0] - pad, p.aabb[1] - pad, p.aabb[2] - pad, p.aabb[3] + pad, p.aabb[4] + pad, p.aabb[5] + pad];
  }
  const layerDist = (layer, x, y, z) => {
    let d = 0.2, sub = null;
    for (const p of byLayer[layer]) {
      const b = p.box;
      if (x < b[0] || x > b[3] || y < b[1] || y > b[4] || z < b[2] || z > b[5]) continue;
      let pd = p.d(x, y, z);
      if (p.clip) pd = Math.max(pd, p.clip(x, y, z));
      if (p.sub) { sub = sub == null ? pd : Math.min(sub, pd); continue; }
      d = smin(d, pd, p.k);
    }
    if (sub != null) d = smax(d, -sub, 0.008);
    if (adjust[layer]) d -= adjust[layer](x, y, z);
    return d;
  };
  const field = (x, y, z) => {
    let d = 0.2;
    for (const L of layers) { const v = layerDist(L, x, y, z); if (v < d) d = v; }
    return d;
  };
  const layerAt = (x, y, z) => {
    let best = null, bd = Infinity;
    for (const L of layers) { const v = layerDist(L, x, y, z); if (v < bd - 1e-5) { bd = v; best = L; } }
    return best;
  };
  return { prims, layers, field, layerAt, layerDist };
}

function polish(model, pos, res) {
  // snap vertices onto the surface and compute smooth normals from the distance field gradient
  const nrm = new Float32Array(pos.length);
  const h = res * 0.35;
  const f = model.field;
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i], y = pos[i + 1], z = pos[i + 2];
    for (let it = 0; it < 2; it++) {
      const gx = f(x + h, y, z) - f(x - h, y, z), gy = f(x, y + h, z) - f(x, y - h, z), gz = f(x, y, z + h) - f(x, y, z - h);
      const gl = Math.hypot(gx, gy, gz) || 1;
      const d = f(x, y, z);
      if (Math.abs(d) > res) break;
      x -= (gx / gl) * d; y -= (gy / gl) * d; z -= (gz / gl) * d;
    }
    pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
    const gx = f(x + h, y, z) - f(x - h, y, z), gy = f(x, y + h, z) - f(x, y - h, z), gz = f(x, y, z + h) - f(x, y, z - h);
    const gl = Math.hypot(gx, gy, gz) || 1;
    nrm[i] = gx / gl; nrm[i + 1] = gy / gl; nrm[i + 2] = gz / gl;
  }
  return nrm;
}

/** Baked ambient occlusion from the distance field: how much of the space just above each vertex is taken up by other parts of the body
 *  (armpits, between the legs, under the chin, around the ears). 1 = open, lower = tucked in. */
function bakeAO(model, pos, nrm, strength = 0.65) {
  const nv = pos.length / 3, ao = new Float32Array(nv), f = model.field;
  const H = [0.012, 0.03, 0.06], W = [0.4, 0.35, 0.25];
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    let occ = 0;
    for (let k = 0; k < 3; k++) occ += W[k] * clamp((H[k] - f(x + nx * H[k], y + ny * H[k], z + nz * H[k])) / H[k], 0, 1);
    ao[i] = 1 - strength * occ;
  }
  return ao;
}

// cylindrical UVs so shirt patterns wrap around the body
function wrapUVs(pos, scale = 3.2) {
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
    uv[j] = (Math.atan2(pos[i], pos[i + 2]) / (Math.PI * 2) + 0.5) * scale;
    uv[j + 1] = pos[i + 1] * scale;
  }
  return new THREE.BufferAttribute(uv, 2);
}

// ------------------------------------------------------------------ body types
// Each golfer: sex, height (m), build tweaks, skin tone, hair style/colour, eye colour.
export const BODY_TYPES = {
  ace: { sex: 'm', height: 1.8, build: 1.0, skin: '#e9bc98', hair: 'short', hairColor: '#4a2e17', eyes: '#4a7bb0' },
  bree: { sex: 'f', height: 1.68, build: 0.95, skin: '#c98d5e', hair: 'ponytail', hairColor: '#24160f', eyes: '#5a3a1e' },
  cole: { sex: 'm', height: 1.84, build: 1.06, skin: '#7a4a2e', hair: 'buzz', hairColor: '#120c09', eyes: '#3a2414' },
  maya: { sex: 'f', height: 1.7, build: 1.0, skin: '#5e3a24', hair: 'bun', hairColor: '#0f0a08', eyes: '#2e1c10' },
  kenji: { sex: 'm', height: 1.74, build: 0.95, skin: '#e3bb93', hair: 'side', hairColor: '#0d0d10', eyes: '#2a1d14' },
  rosa: { sex: 'f', height: 1.65, build: 0.92, skin: '#f0c9a8', hair: 'long', hairColor: '#8a4b22', eyes: '#3f7a4e' },
  gus: { sex: 'm', height: 1.78, build: 1.18, skin: '#dba887', hair: 'bald', hairColor: '#b9b4ad', eyes: '#55728f', beard: true },
};

// Joint positions of the bind pose (metres, for a 1.80 m figure facing +z; character's right is -x).
function joints(t) {
  const f = t.sex === 'f';
  const sw = f ? 0.168 : 0.198; // shoulder joint half-width
  const hw = f ? 0.1 : 0.093; // hip joint half-width
  const armDir = [0.64, -0.768, 0]; // A-pose: arms 50 degrees below horizontal
  const UA = 0.3, FA = 0.27;
  const shL = [sw, 1.44, -0.012];
  const elL = [shL[0] + armDir[0] * UA, shL[1] + armDir[1] * UA, shL[2] - 0.01];
  const wrL = [elL[0] + armDir[0] * FA, elL[1] + armDir[1] * FA, elL[2] + 0.01];
  const hpL = [hw, 0.93, 0];
  const knL = [hw + 0.006, 0.5, 0.012];
  const anL = [hw + 0.01, 0.085, -0.012];
  return {
    hips: [0, 0.97, 0], spine: [0, 1.1, 0], chest: [0, 1.27, 0], neck: [0, 1.47, -0.012], head: [0, 1.575, 0.0],
    shL, elL, wrL, hpL, knL, anL, shR: mirror(shL), elR: mirror(elL), wrR: mirror(wrL), hpR: mirror(hpL), knR: mirror(knL), anR: mirror(anL),
    UA, FA,
  };
}

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArm.L', 'foreArm.L', 'hand.L', 'upperArm.R', 'foreArm.R', 'hand.R', 'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R'];
export const BONE_PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', 'upperArm.L': 'chest', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L', 'upperArm.R': 'chest', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R', 'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R' };
export function bonePositions(J) {
  return {
    hips: J.hips, spine: J.spine, chest: J.chest, neck: J.neck, head: J.head,
    'upperArm.L': J.shL, 'foreArm.L': J.elL, 'hand.L': J.wrL, 'upperArm.R': J.shR, 'foreArm.R': J.elR, 'hand.R': J.wrR,
    'thigh.L': J.hpL, 'shin.L': J.knL, 'foot.L': J.anL, 'thigh.R': J.hpR, 'shin.R': J.knR, 'foot.R': J.anR,
  };
}

function bodyPrims(t, J) {
  const f = t.sex === 'f';
  const b = t.build;
  const P = [];
  const add = (p) => { P.push(p); return p; };
  const both = (fn) => { fn(1, 'L'); fn(-1, 'R'); };
  const belly = b > 1.1 ? 1.25 : 1;
  // ---- torso
  add(E([0, 0.955, -0.012], [f ? 0.175 : 0.158, 0.115, f ? 0.118 : 0.108], 'hips', 0.06));
  add(E([0, 1.075, 0.004 + (belly - 1) * 0.04], [(f ? 0.128 : 0.14) * b, 0.12, 0.098 * belly * b], 'spine', 0.07));
  add(E([0, 1.255, -0.004], [(f ? 0.142 : 0.165) * b, 0.165, 0.112 * b], 'chest', 0.07));
  add(E([0, 1.36, -0.045], [(f ? 0.13 : 0.155) * b, 0.11, 0.075], 'chest', 0.05));
  if (f) both((s) => add(E([s * 0.072, 1.3, 0.068], [0.062, 0.062, 0.058], 'chest', 0.035)));
  else both((s) => add(E([s * 0.068, 1.325, 0.058 + (b - 1) * 0.03], [0.074 * b, 0.058, 0.048], 'chest', 0.04)));
  // shoulders / trapezius
  both((s, n) => {
    const sh = J['sh' + n];
    add(C([s * 0.045, 1.475, -0.025], [sh[0], sh[1] + 0.01, sh[2]], 0.058, 0.055, 'chest', 0.05));
  });
  // glutes
  both((s) => add(E([s * 0.072, 0.9, -0.065], [0.088, 0.095, 0.075], 'hips', 0.05)));
  // neck
  add(C([0, 1.43, -0.018], [0, 1.6, -0.006], f ? 0.05 : 0.058, f ? 0.045 : 0.052, 'neck', 0.04));
  // ---- arms
  const ar = (f ? 0.9 : 1) * (0.94 + b * 0.06);
  both((s, n) => {
    const sh = J['sh' + n], el = J['el' + n], wr = J['wr' + n];
    add(E([sh[0] + s * 0.01, sh[1] - 0.022, sh[2]], [0.062 * ar, 0.068 * ar, 0.062 * ar], 'upperArm.' + n, 0.045)); // deltoid
    add(C(sh, el, 0.05 * ar, 0.038 * ar, 'upperArm.' + n, 0.03));
    const mid = [(sh[0] + el[0]) / 2, (sh[1] + el[1]) / 2, (sh[2] + el[2]) / 2 + 0.012];
    add(E(mid, [0.042 * ar, 0.07 * ar, 0.045 * ar], 'upperArm.' + n, 0.03)); // biceps
    add(C(el, wr, 0.039 * ar, 0.026 * ar, 'foreArm.' + n, 0.025));
    const fm = [el[0] + (wr[0] - el[0]) * 0.3, el[1] + (wr[1] - el[1]) * 0.3, el[2] + 0.004];
    add(E(fm, [0.038 * ar, 0.05 * ar, 0.036 * ar], 'foreArm.' + n, 0.025));
  });
  // ---- legs
  const lr = (f ? 1.04 : 1) * (0.93 + b * 0.07);
  both((s, n) => {
    const hp = J['hp' + n], kn = J['kn' + n], an = J['an' + n];
    add(C([hp[0] * 0.9, hp[1] + 0.02, hp[2]], kn, 0.08 * lr, 0.05, 'thigh.' + n, 0.05));
    add(E([hp[0] + s * 0.004, 0.72, 0.018], [0.06 * lr, 0.15, 0.058 * lr], 'thigh.' + n, 0.04)); // quads
    add(C(kn, an, 0.05, 0.03, 'shin.' + n, 0.03));
    add(E([kn[0], 0.36, -0.022], [0.048 * lr, 0.1, 0.05 * lr], 'shin.' + n, 0.035)); // calf
    add(E([kn[0], 0.5, 0.022], [0.036, 0.036, 0.026], 'shin.' + n, 0.02)); // knee cap
  });
  // ---- clothing: smooth masks from body landmarks (not separate shapes), so hems are clean lines
  const waistY = 1.0;
  const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  const arms = ['L', 'R'].map((n) => {
    const sh = J['sh' + n], wr = J['wr' + n], el = J['el' + n];
    const ax = [wr[0] - sh[0], wr[1] - sh[1], wr[2] - sh[2]];
    const len = Math.hypot(...ax);
    const upperLen = Math.hypot(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]);
    return { sh, u: ax.map((v) => v / len), len, upperLen };
  });
  const cloth = (x, y, z) => {
    // how much this point belongs to an arm (beyond the shoulder and near the arm's axis)
    let armness = 0, sleeve = 0;
    for (const a of arms) {
      const px = x - a.sh[0], py = y - a.sh[1], pz = z - a.sh[2];
      const tt = px * a.u[0] + py * a.u[1] + pz * a.u[2];
      const tc = clamp(tt, 0, a.len);
      const dist = Math.hypot(px - a.u[0] * tc, py - a.u[1] * tc, pz - a.u[2] * tc);
      const w = ss(-0.012, 0.03, tt) * ss(0.11, 0.075, dist);
      if (w > armness) armness = w;
      sleeve = Math.max(sleeve, w * ss(a.upperLen * 0.56, a.upperLen * 0.5, tt));
    }
    const neck = ss(1.425, 1.448, y) * ss(0.088, 0.07, Math.hypot(x, z + 0.012 - Math.max(0, z) * 0.6));
    const torso = (1 - armness) * ss(waistY - 0.035, waistY - 0.02, y) * (1 - neck) * ss(1.62, 1.58, y);
    const shirt = Math.max(torso, sleeve);
    const pants = (1 - armness) * ss(0.1, 0.114, y) * ss(waistY + 0.012, waistY + 0.002, y);
    const belt = (1 - armness) * ss(waistY - 0.034, waistY - 0.027, y) * ss(waistY + 0.005, waistY - 0.001, y);
    const shoe = ss(0.104, 0.094, y);
    return [shirt, pants, belt, shoe];
  };
  const inflate = (x, y, z) => {
    const [shirt, pants, belt] = cloth(x, y, z);
    return Math.max(0.01 * shirt, 0.013 * pants) + 0.006 * belt;
  };
  // polo collar
  add(prim(sdTorusY(0, 1.45, -0.012, f ? 0.054 : 0.062, 0.017, 1, 1.05), 'chest', 0, [-0.1, 1.41, -0.1, 0.1, 1.5, 0.1], { layer: 'collar' }));
  // ankle sock (the shoes themselves are separate, finer meshes: see buildShoe)
  both((s, n) => {
    const an = J['an' + n];
    P.push(prim(sdRoundCone([an[0], 0.1, an[2]], [an[0], 0.064, an[2] - 0.01], 0.04, 0.043), 'foot.' + n, 0.02, boxAround([[an[0], 0.08, an[2]]], 0.07), { layer: 'shoes' }));
  });
  return { prims: P, cloth, inflate };
}

// ------------------------------------------------------------------ head, hair, hands (rigid parts)
function headPrims(t) {
  const f = t.sex === 'f';
  const P = [];
  const add = (p) => { P.push(p); return p; };
  const w = f ? 0.95 : 1;
  add(E([0, 0.115, -0.012], [0.076 * w, 0.093, 0.097], 'head', 0.03)); // cranium
  add(C([0, 0.095, 0.035], [0, 0.012, 0.058 + (f ? 0 : 0.004)], 0.064 * w, 0.03 * (f ? 0.92 : 1.08), 'head', 0.035)); // face to chin
  for (const s of [1, -1]) {
    add(E([s * 0.04 * w, 0.036, 0.02], [0.026, 0.032, 0.044], 'head', 0.03)); // jaw
    add(E([s * 0.046 * w, 0.083, 0.062], [0.026, 0.018, 0.022], 'head', 0.025)); // cheekbones
    add(E([s * 0.077 * w, 0.094, -0.008], [0.011, 0.029, 0.019], 'head', 0.008)); // ears
    add(E([s * 0.031, 0.104, 0.085], [0.0155, 0.0112, 0.0095], 'head', 0, { sub: true })); // eye sockets
    add(E([s * 0.014, 0.068, 0.097], [0.011, 0.009, 0.01], 'head', 0.008)); // nostril wings
  }
  add(C([-0.04, 0.124, 0.077], [0.04, 0.124, 0.077], 0.011, 0.011, 'head', 0.022)); // brow ridge
  for (const s of [1, -1]) add(tag(C([s * 0.016, 0.132, 0.093], [s * 0.05, 0.13, 0.084], f ? 0.0058 : 0.0078, f ? 0.004 : 0.0062, 'head', 0.003), 'hair')); // eyebrows (bold, cartoon)
  add(C([0, 0.118, 0.091], [0, 0.074, 0.108], 0.0075, f ? 0.0115 : 0.0135, 'head', 0.01)); // nose
  add(tag(E([0, 0.049, 0.091], [0.023, 0.008, 0.011], 'head', 0.008), 'lips')); // upper lip
  add(tag(E([0, 0.036, 0.089], [0.02, 0.009, 0.011], 'head', 0.008), 'lips')); // lower lip
  add(E([0, 0.008, 0.072], [0.02, 0.017, 0.017], 'head', 0.022)); // chin
  add(C([0, -0.13, -0.014], [0, 0.035, -0.012], f ? 0.044 : 0.05, f ? 0.042 : 0.048, 'head', 0.03)); // neck stub (hidden in body)
  if (t.beard) {
    const beard = sdEllipsoid(0, 0.035, 0.03, 0.082, 0.075, 0.074);
    add(tag(prim((x, y, z) => {
      const mouth = Math.abs(x) < 0.03 && Math.abs(y - 0.043) < 0.013 && z > 0.06 ? 1 : -1;
      return Math.max(beard(x, y, z), y - 0.064, -z, mouth);
    }, 'head', 0.004, [-0.1, -0.05, -0.05, 0.1, 0.09, 0.13]), 'hair'));
  }
  return P;
}

function hairPrims(t) {
  const P = [];
  const st = t.hair;
  if (st === 'bald') {
    // horseshoe of short hair around the sides and back
    P.push(prim((x, y, z) => {
      const d = sdEllipsoid(0, 0.115, -0.012, 0.083, 0.1, 0.104)(x, y, z);
      return Math.max(d, y - 0.13, 0.065 - y, z - 0.02 + Math.max(0, 0.06 - Math.abs(x)) * 2);
    }, 'head', 0, [-0.1, 0.04, -0.13, 0.1, 0.15, 0.06], { layer: 'hair' }));
    return P;
  }
  const thick = st === 'buzz' ? 0.004 : st === 'short' || st === 'side' ? 0.012 : 0.01;
  const capD = sdEllipsoid(0, 0.118, -0.014, 0.077 + thick, 0.094 + thick, 0.099 + thick);
  // positive where there is no hair: below the forehead hairline, around the ears, below the nape
  const hairline = (x, y, z) => {
    const front = z > 0.015 ? 0.148 - y + (z - 0.015) * 0.45 - (st === 'side' ? Math.max(0, -x) * 0.2 : 0) : -1;
    const ear = Math.abs(x) > 0.05 && y < 0.112 && z > -0.045 ? 0.112 - y : -1;
    const nape = 0.045 - y;
    return Math.max(front, ear, nape);
  };
  P.push(prim((x, y, z) => Math.max(capD(x, y, z), hairline(x, y, z)), 'head', 0, [-0.11, 0.02, -0.14, 0.11, 0.23, 0.12], { layer: 'hair' }));
  if (st === 'side') P.push(prim(sdEllipsoid(0.02, 0.19, 0.04, 0.07, 0.025, 0.06), 'head', 0.03, [-0.06, 0.16, -0.03, 0.1, 0.22, 0.11], { layer: 'hair' }));
  if (st === 'ponytail') {
    P.push(prim(sdRoundCone([0, 0.15, -0.1], [0, 0.0, -0.14], 0.032, 0.016), 'head', 0.02, [-0.05, -0.04, -0.19, 0.05, 0.19, -0.06], { layer: 'hair' }));
    P.push(prim(sdTorusY(0, 0.135, -0.108, 0.026, 0.008), 'head', 0, [-0.05, 0.12, -0.15, 0.05, 0.15, -0.07], { layer: 'band' }));
  }
  if (st === 'bun') P.push(prim(sdEllipsoid(0, 0.205, -0.065, 0.045, 0.04, 0.045), 'head', 0.03, [-0.06, 0.16, -0.12, 0.06, 0.25, -0.01], { layer: 'hair' }));
  if (st === 'long') {
    const back = sdEllipsoid(0, 0.04, -0.045, 0.088, 0.15, 0.072);
    P.push(prim((x, y, z) => Math.max(back(x, y, z), z + 0.01, -0.09 - y), 'head', 0.04, [-0.11, -0.1, -0.13, 0.11, 0.2, 0.03], { layer: 'hair' }));
    for (const s of [1, -1]) P.push(prim(sdRoundCone([s * 0.07, 0.12, 0.0], [s * 0.075, -0.03, -0.02], 0.022, 0.018), 'head', 0.03, [-0.11, -0.06, -0.06, 0.11, 0.15, 0.04], { layer: 'hair' }));
  }
  return P;
}

function handPrims() {
  // a right hand closed around a grip; local frame: wrist at origin, fingers toward -y, palm facing +z
  const P = [];
  const add = (p) => P.push(p);
  add(E([0, -0.045, 0], [0.04, 0.05, 0.02], 'hand', 0.02)); // palm
  add(C([0, 0.02, 0], [0, -0.01, 0], 0.026, 0.03, 'hand', 0.02)); // wrist
  for (let i = 0; i < 4; i++) {
    const x = -0.027 + i * 0.018;
    const len = [0.055, 0.062, 0.058, 0.046][i];
    // curled fingers wrap forward around the grip
    add(C([x, -0.088, 0.006], [x, -0.1, 0.035], 0.0095, 0.009, 'hand', 0.008));
    add(C([x, -0.1, 0.035], [x, -0.08, 0.05 + len * 0.1], 0.009, 0.0085, 'hand', 0.008));
  }
  add(C([0.04, -0.03, 0.012], [0.03, -0.07, 0.045], 0.012, 0.0095, 'hand', 0.012)); // thumb
  return P;
}

// ------------------------------------------------------------------ builders
const RES = { high: { body: 0.016, head: 0.0068, hand: 0.0075 }, medium: { body: 0.02, head: 0.0085, hand: 0.0095 }, low: { body: 0.027, head: 0.011, hand: 0.012 } };
const cache = new Map();
const ss = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

function meshModel(model, bounds, res) {
  const { pos, tris } = surfaceNets(model.field, bounds, res);
  const nrm = polish(model, pos, res);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(tris);
  g.computeBoundingSphere();
  return g;
}

function skinWeights(model, pos, boneIndex) {
  const nv = pos.length / 3;
  const si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  const T = 0.022;
  const acc = new Map();
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    acc.clear();
    let dmin = Infinity;
    const ds = [];
    for (const p of model.prims) {
      if (p.sub) continue;
      const b = p.aabb;
      if (x < b[0] - 0.08 || x > b[3] + 0.08 || y < b[1] - 0.08 || y > b[4] + 0.08 || z < b[2] - 0.08 || z > b[5] + 0.08) continue;
      const d = p.d(x, y, z);
      ds.push([d, p.bone]);
      if (d < dmin) dmin = d;
    }
    for (const [d, bone] of ds) {
      const w = Math.exp(-(d - dmin) / T);
      if (w >= 0.01) acc.set(bone, (acc.get(bone) || 0) + w);
    }
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0) || 1;
    top.forEach(([bone, w], i) => { si[v * 4 + i] = boneIndex[bone]; sw[v * 4 + i] = w / sum; });
    if (!top.length) { si[v * 4] = boneIndex.hips; sw[v * 4] = 1; }
  }
  return { si, sw };
}

function buildBody(t, J, res, boneIndex) {
  const { prims, cloth, inflate } = bodyPrims(t, J);
  const model = makeModel(prims, { skin: inflate });
  const g = meshModel(model, [-0.68, -0.01, -0.22, 0.68, 1.63, 0.27], res);
  const pos = g.attributes.position.array;
  const nv = pos.length / 3;
  // clothing weights per vertex: shirt, trousers, belt, shoes (colours are applied per golfer)
  const cw = new Float32Array(nv * 4);
  const shirtW = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const layer = model.layerAt(x, y, z);
    let w = cloth(x, y, z);
    if (layer === 'collar') w = [1, 0, 0, 0];
    else if (layer === 'shoes') w = [0, 0, 0, 1];
    cw.set(w, i * 4);
    shirtW[i] = w[0];
  }
  g.setAttribute('uv', wrapUVs(pos));
  g.setAttribute('shirtW', new THREE.BufferAttribute(shirtW, 1));
  const collarW = new Float32Array(nv), pantsW = new Float32Array(nv);
  for (let i = 0; i < nv; i++) { pantsW[i] = cw[i * 4 + 1]; collarW[i] = model.layerAt(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) === 'collar' ? 1 : 0; }
  g.setAttribute('collarW', new THREE.BufferAttribute(collarW, 1));
  g.setAttribute('pantsW', new THREE.BufferAttribute(pantsW, 1));
  g.setAttribute('ao', new THREE.BufferAttribute(bakeAO(model, pos, g.attributes.normal.array, 0.6), 1));
  const { si, sw } = skinWeights(model, pos, boneIndex);
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.userData.cloth = cw;
  return g;
}

function buildHead(t, res) {
  const prims = headPrims(t);
  const model = makeModel(prims);
  const g = meshModel(model, [-0.1, -0.06, -0.13, 0.1, 0.23, 0.13], res);
  const pos = g.attributes.position.array;
  const nv = pos.length / 3;
  const skin = new THREE.Color(t.skin), lips = skin.clone().lerp(new THREE.Color('#a8464f'), 0.32), hair = new THREE.Color(t.hairColor);
  const byTag = (tg) => prims.filter((p) => p.tag === tg);
  const lipP = byTag('lips'), hairP = byTag('hair');
  const col = new Float32Array(nv * 3);
  const c = new THREE.Color();
  const ao = bakeAO(model, pos, g.attributes.normal.array, 0.7);
  const near = (list, x, y, z) => { let d = 1; for (const p of list) d = Math.min(d, p.d(x, y, z)); return d; };
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    c.copy(skin);
    if (lipP.length) c.lerp(lips, ss(0.004, 0.0008, near(lipP, x, y, z)));
    if (hairP.length) c.lerp(hair, ss(0.0035, 0.0006, near(hairP, x, y, z)));
    // a touch of warmth on the cheeks and nose, and darker around the eyes
    const cheek = Math.max(0, 1 - Math.hypot(Math.abs(x) - 0.045, y - 0.075, z - 0.07) / 0.03);
    c.lerp(lips, cheek * 0.12);
    const socket = Math.max(0, 1 - Math.hypot(Math.abs(x) - 0.031, y - 0.104, z - 0.08) / 0.022);
    c.multiplyScalar(1 - socket * 0.18);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** One golf shoe (the left one, in the ankle bone's local space): a thin wider sole, a heel cup, a long low vamp with a toe cap, a tongue
 *  and a padded collar. Colours are painted per vertex: white upper, brown saddle across the middle, white laces, dark sole. */
function buildShoe(J, res) {
  const an = J.anL, x0 = an[0], z0 = an[2];
  const ell2 = (cx, cz, rx, rz) => (x, z) => { const px = (x - cx) / rx, pz = (z - cz) / rz, k = Math.hypot(px, pz); return (k - 1) * Math.min(rx, rz) * 0.9; };
  const fore = ell2(x0 + 0.008, z0 + 0.1, 0.0485, 0.11), back = ell2(x0, z0 - 0.025, 0.041, 0.07);
  const sole = (x, y, z) => smax(smin(fore(x, z), back(x, z), 0.045), Math.abs(y - 0.0135) - 0.0135, 0.004);
  const vamp = sdEllipsoid(x0 + 0.008, 0.048, z0 + 0.092, 0.0465, 0.033, 0.11);
  const cup = sdEllipsoid(x0, 0.062, z0 - 0.03, 0.041, 0.04, 0.054);
  const collar = sdRoundCone([x0, 0.072, z0 - 0.012], [x0, 0.094, z0 - 0.014], 0.047, 0.041);
  const tongue = sdRoundCone([x0 + 0.004, 0.066, z0 + 0.075], [x0, 0.098, z0 + 0.006], 0.022, 0.02);
  const upper = (x, y, z) => smin(smin(smin(vamp(x, y, z), cup(x, y, z), 0.035), collar(x, y, z), 0.02), tongue(x, y, z), 0.015);
  const d = (x, y, z) => Math.max(smin(sole(x, y, z), upper(x, y, z), 0.006), -y);
  const model = makeModel([prim(d, 'foot.L', 0, [x0 - 0.075, -0.01, z0 - 0.11, x0 + 0.075, 0.12, z0 + 0.255], { layer: 'shoe' })]);
  const g = meshModel(model, [x0 - 0.075, -0.01, z0 - 0.11, x0 + 0.075, 0.12, z0 + 0.255], res);
  const pos = g.attributes.position.array, nv = pos.length / 3;
  const white = new THREE.Color('#f3efe4'), brown = new THREE.Color('#6b3f22'), sole_ = new THREE.Color('#2a221d'), welt = new THREE.Color('#d9d2c2'), c = new THREE.Color();
  const col = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3] - x0, y = pos[i * 3 + 1], z = pos[i * 3 + 2] - z0;
    if (y < 0.018) c.copy(sole_);
    else if (y < 0.026) c.copy(welt); // the pale welt stitched round the top of the sole
    else {
      c.copy(white);
      // brown saddle band across the mid-foot, white laces down the middle of the instep
      const band = ss(-0.012, -0.004, z) * ss(0.075, 0.067, z);
      c.lerp(brown, band);
      if (y > 0.058 && Math.abs(x) < 0.013 && z > -0.04 && z < 0.1) c.lerp(white, 0.9 * ss(0.013, 0.008, Math.abs(x)));
    }
    // darken toward the ground and in the crease under the collar so it doesn't look moulded in one piece
    c.multiplyScalar(0.78 + 0.22 * ss(0.0, 0.05, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(-x0, -an[1], -z0);
  g.computeBoundingSphere();
  return g;
}

function buildHair(t, res) {
  const prims = hairPrims(t);
  if (!prims.length) return null;
  const model = makeModel(prims);
  const g = meshModel(model, [-0.12, -0.1, -0.2, 0.12, 0.26, 0.13], res);
  const pos = g.attributes.position.array;
  const nv = pos.length / 3;
  const hair = new THREE.Color(t.hairColor), band = new THREE.Color('#202226');
  const col = new Float32Array(nv * 3);
  const ao = bakeAO(model, pos, g.attributes.normal.array, 0.55);
  for (let i = 0; i < nv; i++) {
    const L = model.layerAt(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const c = L === 'band' ? band : hair;
    // subtle streaks so hair isn't a flat colour
    const k = (1 + Math.sin(pos[i * 3] * 380 + pos[i * 3 + 2] * 210) * 0.06) * ao[i];
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Build (or fetch from cache) the geometry and bind-pose joints for a body type at a quality level. */
export function getHumanParts(typeId, quality = 'high') {
  const key = typeId + '|' + quality;
  if (cache.has(key)) return cache.get(key);
  const t = BODY_TYPES[typeId] || BODY_TYPES.ace;
  const R = RES[quality] || RES.high;
  const J = joints(t);
  const boneIndex = Object.fromEntries(BONES.map((b, i) => [b, i]));
  const parts = {
    type: t, joints: J, scale: t.height / 1.8,
    body: buildBody(t, J, R.body, boneIndex),
    head: buildHead(t, R.head),
    hair: buildHair(t, R.head * 1.15),
    shoe: buildShoe(J, R.hand),
    hand: meshModel(makeModel(handPrims()), [-0.05, -0.13, -0.035, 0.065, 0.05, 0.075], R.hand),
  };
  cache.set(key, parts);
  return parts;
}
