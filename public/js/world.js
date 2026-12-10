// Builds and animates the 3D environment for a hole: sky, lighting, terrain, water, vegetation,
// flag & cup, mini golf walls and obstacles. Everything is procedural (no external assets).
import * as THREE from 'three';
import { mulberry32, Noise2D, smoothstep, clamp } from '/shared/noise.js';
import { setMetalEnvTheme } from './envmap.js';
import { windmillGateClosed } from '/shared/field.js';
import { CUP_R } from '/shared/physics.js';

const C = (hex) => new THREE.Color(hex);

// ------------------------------------------------------------------ geometry helpers
function mergeParts(parts) {
  let count = 0;
  const geos = parts.map(({ geo, color }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    count += g.attributes.position.count;
    return { g, color: C(color) };
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  let o = 0;
  for (const { g, color } of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < g.attributes.position.count; i++) {
      col[(o + i) * 3] = color.r; col[(o + i) * 3 + 1] = color.g; col[(o + i) * 3 + 2] = color.b;
    }
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

function leafGeo(cx, cy, cz, ang, L, W, droop) {
  const dx = Math.cos(ang), dz = Math.sin(ang);
  const px = -dz, pz = dx;
  const pts = [];
  const N = 6;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const x = cx + dx * u * L, z = cz + dz * u * L, y = cy + 0.5 * u * L * 0.3 - droop * u * u;
    const w = W * Math.sin(Math.PI * Math.min(1, u * 1.1 + 0.05));
    pts.push([x + px * w, y, z + pz * w], [x, y + 0.08, z], [x - px * w, y, z - pz * w]);
  }
  const arr = [];
  for (let i = 0; i < N; i++) {
    const a = pts.slice(i * 3, i * 3 + 3), b = pts.slice(i * 3 + 3, i * 3 + 6);
    arr.push(...a[0], ...b[0], ...a[1], ...a[1], ...b[0], ...b[1], ...a[1], ...b[1], ...a[2], ...a[2], ...b[1], ...b[2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  return g;
}

const T = (g, x, y, z) => g.translate(x, y, z);

// weld duplicate vertices (polyhedron geometries come unindexed) so displacement keeps the mesh closed
function mergeVerticesSimple(geo) {
  const pa = geo.attributes.position;
  const map = new Map(), verts = [], idx = [];
  for (let i = 0; i < pa.count; i++) {
    const key = `${pa.getX(i).toFixed(4)},${pa.getY(i).toFixed(4)},${pa.getZ(i).toFixed(4)}`;
    let j = map.get(key);
    if (j === undefined) { j = verts.length / 3; map.set(key, j); verts.push(pa.getX(i), pa.getY(i), pa.getZ(i)); }
    idx.push(j);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setIndex(idx);
  return out;
}

// ------------------------------------------------------------------ realistic foliage
// One texture atlas: left half = a cluster of broad leaves, right top = a pine branch,
// right bottom = solid white (used by trunks so the whole tree is one draw call).
let LEAF_TEX = null;
function leafAtlas() {
  if (LEAF_TEX) return LEAF_TEX;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const R = mulberry32(911);
  // broad-leaf cluster
  for (let i = 0; i < 140; i++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 108;
    const x = 128 + Math.cos(a) * r, y = 256 + Math.sin(a) * r * 1.7;
    const l = 200 + R() * 55;
    g.save();
    g.translate(x, y); g.rotate(R() * Math.PI * 2);
    g.fillStyle = `rgb(${l * 0.92},${l},${l * 0.86})`;
    g.beginPath(); g.ellipse(0, 0, 7 + R() * 5, 15 + R() * 8, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = `rgba(0,0,0,0.18)`; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, -14); g.lineTo(0, 14); g.stroke();
    g.restore();
  }
  // pine branch: twig with needles fanning out
  const bx0 = 264, by = 180;
  g.strokeStyle = '#6b5a48'; g.lineWidth = 5;
  g.beginPath(); g.moveTo(bx0, by); g.lineTo(504, by); g.stroke();
  for (let i = 0; i < 420; i++) {
    const t = R();
    const x = bx0 + t * 236, w = (1 - t * 0.55) * 150;
    const side = R() < 0.5 ? -1 : 1;
    const len = (0.35 + R() * 0.65) * w * 0.55;
    const ang = side * (0.5 + R() * 0.9);
    const l = 175 + R() * 80;
    g.strokeStyle = `rgb(${l * 0.85},${l},${l * 0.9})`; g.lineWidth = 2 + R() * 1.5;
    g.beginPath(); g.moveTo(x, by); g.lineTo(x + Math.cos(ang) * len * 0.5 + len * 0.4, by + Math.sin(ang) * len); g.stroke();
  }
  // opaque white for trunks
  g.fillStyle = '#fff'; g.fillRect(272, 392, 232, 112);
  LEAF_TEX = new THREE.CanvasTexture(c);
  LEAF_TEX.colorSpace = THREE.SRGBColorSpace;
  LEAF_TEX.anisotropy = 4;
  return LEAF_TEX;
}
const UV_SOLID = [0.75, 0.1];
const UV_LEAF = [0.0, 0.0, 0.5, 1.0];
const UV_PINE = [0.5, 0.42, 1.0, 0.98];

// Builds a tree from solid parts (trunks, branches) and foliage cards.
// cards: {p:[x,y,z], u:[...], v:[...] (half-extent vectors), n:[...] (normal), c: Color, uv:[u0,v0,u1,v1]}
function buildFoliageTree(solids, cards) {
  const pos = [], nor = [], col = [], uvs = [];
  for (const { geo, color } of solids) {
    const g0 = geo.index ? geo.toNonIndexed() : geo;
    g0.computeVertexNormals();
    const pa = g0.attributes.position, na = g0.attributes.normal, cc = C(color);
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      const ao = 0.75 + 0.25 * Math.min(1, pa.getY(i) / 3);
      col.push(cc.r * ao, cc.g * ao, cc.b * ao);
      uvs.push(UV_SOLID[0], UV_SOLID[1]);
    }
  }
  for (const k of cards) {
    const [px, py, pz] = k.p, [ux, uy, uz] = k.u, [vx, vy, vz] = k.v;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const [u0, v0, u1, v1] = k.uv;
    const P = corners.map(([a, b]) => [px + ux * a + vx * b, py + uy * a + vy * b, pz + uz * a + vz * b]);
    const T = corners.map(([a, b]) => [a < 0 ? u0 : u1, b < 0 ? v0 : v1]);
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...P[i]); nor.push(...k.n); col.push(k.c.r, k.c.g, k.c.b); uvs.push(...T[i]);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.computeBoundingSphere();
  return out;
}

// leafy canopy: cards scattered through a set of blobs; normals point out from the crown
// so light wraps softly around it, and the inside/underside is darker (ambient occlusion)
function canopyCards(blobs, perBlob, baseCol, seed, size = 1) {
  const R = mulberry32(seed);
  let cx = 0, cy = 0, cz = 0, minY = Infinity, maxY = -Infinity;
  for (const b of blobs) { cx += b[0]; cy += b[1]; cz += b[2]; minY = Math.min(minY, b[1] - b[3]); maxY = Math.max(maxY, b[1] + b[3]); }
  cx /= blobs.length; cy /= blobs.length; cz /= blobs.length;
  const cards = [];
  const base = C(baseCol);
  for (const [bx, by, bz, br, tint] of blobs) {
    for (let i = 0; i < perBlob; i++) {
      // random direction, biased toward the blob's surface
      let dx = R() * 2 - 1, dy = R() * 2 - 1, dz = R() * 2 - 1;
      const dl = Math.hypot(dx, dy, dz) || 1;
      const rr = br * (0.45 + 0.55 * Math.sqrt(R()));
      dx /= dl; dy /= dl; dz /= dl;
      const p = [bx + dx * rr, by + dy * rr * 0.85, bz + dz * rr];
      // card orientation: random, size ~ blob scale
      const s = (0.85 + R() * 0.5) * size * Math.max(0.7, br * 0.5);
      const a = R() * Math.PI * 2, tilt = (R() - 0.5) * 1.6;
      const u = [Math.cos(a) * s, 0, Math.sin(a) * s];
      const v = [-Math.sin(a) * Math.sin(tilt) * s, Math.cos(tilt) * s, Math.cos(a) * Math.sin(tilt) * s];
      let nx = p[0] - cx, ny = p[1] - cy + 0.6 * (maxY - minY) * 0.5, nz = p[2] - cz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const out = Math.min(1, rr / br);
      const h = (p[1] - minY) / Math.max(0.01, maxY - minY);
      const ao = 0.62 + 0.25 * out + 0.3 * h;
      const c = base.clone().multiplyScalar(ao * (tint || 1) * (0.92 + R() * 0.16));
      cards.push({ p, u, v, n: [nx / nl, ny / nl, nz / nl], c, uv: UV_LEAF });
    }
  }
  return cards;
}

function pineCards(levels, perLevel, baseCol, seed, height) {
  const R = mulberry32(seed);
  const cards = [];
  const base = C(baseCol);
  for (let l = 0; l < levels; l++) {
    const k = l / (levels - 1);
    const y = 1.9 + k * (height - 2.4);
    const len = (1 - k) * 2.5 + 0.45;
    for (let i = 0; i < perLevel; i++) {
      const a = (i / perLevel) * Math.PI * 2 + l * 0.9 + R() * 0.5;
      const dx = Math.cos(a), dz = Math.sin(a);
      const droop = 0.35 + R() * 0.25;
      const hl = len * 0.5;
      // branch card: runs outward from the trunk, drooping, flat-ish (wide side up)
      const p = [dx * hl, y - droop * hl * 0.6, dz * hl];
      const u = [dx * hl, -droop * hl * 0.6, dz * hl];
      const w = hl * 0.75;
      const v = [-dz * w, 0.25 * w, dx * w];
      const nl = Math.hypot(dx, 1.3, dz);
      const ao = 0.72 + 0.35 * k;
      const c = base.clone().multiplyScalar(ao * (0.9 + R() * 0.2));
      cards.push({ p, u, v, n: [dx / nl, 1.3 / nl, dz / nl], c, uv: UV_PINE });
    }
  }
  // tip
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    cards.push({ p: [0, height - 0.2, 0], u: [Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35], v: [0, 0.6, 0], n: [0, 1, 0], c: base.clone(), uv: UV_PINE });
  }
  return cards;
}

const TREE_GEOS = {};
let TREE_DETAIL = 1; // 1 = high, 0.6 = medium (fewer foliage cards)
function treeGeometry(type) {
  const key = type + (TREE_DETAIL < 1 ? 'm' : '');
  if (TREE_GEOS[key]) return TREE_GEOS[key];
  const leafy = { oak: 1, birch: 1, pine: 1, bush: 1 };
  if (leafy[type]) {
    const D = TREE_DETAIL;
    let geo;
    if (type === 'oak') {
      const trunk = '#5b4330';
      geo = buildFoliageTree([
        { geo: T(new THREE.CylinderGeometry(0.3, 0.5, 4.2, 8), 0, 2.1, 0), color: trunk },
        { geo: T(new THREE.CylinderGeometry(0.1, 0.2, 2.4, 5).rotateZ(0.85), 0.8, 3.9, 0), color: trunk },
        { geo: T(new THREE.CylinderGeometry(0.09, 0.18, 2.2, 5).rotateZ(-0.8).rotateY(0.6), -0.7, 4.1, -0.4), color: trunk },
      ], canopyCards([[0, 6.0, 0, 2.4, 1], [1.7, 5.3, 0.6, 1.9, 1.05], [-1.6, 5.5, -0.5, 2.0, 0.95], [0.3, 7.2, -0.4, 1.7, 1.1], [-0.4, 5.2, 1.6, 1.6, 1], [0.6, 5.0, -1.6, 1.6, 0.97]], Math.round(26 * D), '#5a9c3a', 11));
    } else if (type === 'birch') {
      geo = buildFoliageTree([
        { geo: T(new THREE.CylinderGeometry(0.14, 0.22, 5.6, 7), 0, 2.8, 0), color: '#e6e2da' },
        ...Array.from({ length: 5 }, (_, i) => ({ geo: T(new THREE.CylinderGeometry(0.2, 0.2, 0.09, 7), 0, 0.7 + i * 0.95, 0), color: '#33302b' })),
      ], canopyCards([[0, 5.6, 0, 1.6, 1], [0.9, 4.9, 0.3, 1.25, 1.05], [-0.8, 6.3, -0.2, 1.2, 1.1], [0.2, 4.4, -0.8, 1.1, 0.95]], Math.round(22 * D), '#86b84a', 23, 0.8));
    } else if (type === 'pine') {
      geo = buildFoliageTree([
        { geo: T(new THREE.CylinderGeometry(0.12, 0.34, 7.6, 7), 0, 3.8, 0), color: '#4e3826' },
      ], pineCards(Math.round(11 * Math.max(0.75, D)), Math.round(9 * D), '#3a7a42', 37, 8.2));
    } else {
      geo = buildFoliageTree([], canopyCards([[0, 0.55, 0, 0.8, 1], [0.6, 0.45, 0.2, 0.62, 1.05], [-0.5, 0.47, -0.25, 0.6, 0.95]], Math.round(14 * D), '#4a8a34', 47, 0.55));
    }
    TREE_GEOS[key] = geo;
    return geo;
  }
  const parts = [];
  switch (type) {
    case 'palm': {
      let x = 0, y = 0;
      for (let i = 0; i < 7; i++) {
        const seg = new THREE.CylinderGeometry(0.2 - i * 0.012, 0.26 - i * 0.012, 1.15, 7);
        const nx = 0.05 * (i + 1) * (i + 1) * 0.12;
        seg.rotateZ(-0.06 * i);
        parts.push({ geo: T(seg, x, y + 0.55, 0), color: i % 2 ? '#8a6a45' : '#9b7a52' });
        y += 1.08; x = nx;
      }
      for (let k = 0; k < 9; k++) parts.push({ geo: leafGeo(x, y, 0, (k / 9) * Math.PI * 2 + 0.3, 3.4, 0.5, 1.9), color: k % 2 ? '#2f9a3c' : '#3fb04a' });
      parts.push({ geo: T(new THREE.SphereGeometry(0.28, 6, 5), x + 0.15, y - 0.2, 0.1), color: '#6b4a2a' });
      parts.push({ geo: T(new THREE.SphereGeometry(0.26, 6, 5), x - 0.15, y - 0.25, -0.1), color: '#6b4a2a' });
      break;
    }
    case 'pine':
      parts.push({ geo: T(new THREE.CylinderGeometry(0.22, 0.32, 2.6, 6), 0, 1.3, 0), color: '#5a3d24' });
      parts.push({ geo: T(new THREE.ConeGeometry(2.4, 3.0, 8), 0, 3.6, 0), color: '#1f5e33' });
      parts.push({ geo: T(new THREE.ConeGeometry(1.9, 2.6, 8), 0, 5.1, 0), color: '#25703c' });
      parts.push({ geo: T(new THREE.ConeGeometry(1.3, 2.2, 8), 0, 6.5, 0), color: '#2b7d44' });
      break;
    case 'oak':
      parts.push({ geo: T(new THREE.CylinderGeometry(0.33, 0.5, 3.6, 7), 0, 1.8, 0), color: '#5e4127' });
      parts.push({ geo: T(new THREE.CylinderGeometry(0.12, 0.2, 2, 5).rotateZ(0.8), 0.7, 3.6, 0), color: '#5e4127' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(2.3, 1), 0, 5.8, 0), color: '#3f8a2e' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.8, 1), 1.6, 5.1, 0.6), color: '#4a9935' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.9, 1), -1.5, 5.3, -0.5), color: '#377d28' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.6, 1), 0.3, 7.0, -0.4), color: '#52a33b' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.5, 1), -0.4, 5.0, 1.5), color: '#428f31' });
      break;
    case 'birch':
      parts.push({ geo: T(new THREE.CylinderGeometry(0.16, 0.22, 5.2, 6), 0, 2.6, 0), color: '#e8e4dc' });
      for (let i = 0; i < 4; i++) parts.push({ geo: T(new THREE.CylinderGeometry(0.225, 0.225, 0.12, 6), 0, 0.8 + i * 1.1, 0), color: '#2d2a26' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.6, 1), 0, 5.6, 0), color: '#8cc04a' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.2, 1), 0.9, 4.9, 0.3), color: '#9fcd55' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(1.1, 1), -0.8, 6.3, -0.2), color: '#7fb540' });
      break;
    case 'cactus': {
      const g = '#3f8f3a', g2 = '#4ea347';
      parts.push({ geo: T(new THREE.CylinderGeometry(0.38, 0.42, 4.2, 8), 0, 2.1, 0), color: g });
      parts.push({ geo: T(new THREE.SphereGeometry(0.38, 8, 6), 0, 4.2, 0), color: g });
      parts.push({ geo: T(new THREE.CylinderGeometry(0.22, 0.22, 0.8, 7).rotateZ(Math.PI / 2), 0.7, 1.8, 0), color: g2 });
      parts.push({ geo: T(new THREE.CylinderGeometry(0.22, 0.24, 1.3, 7), 1.1, 2.4, 0), color: g2 });
      parts.push({ geo: T(new THREE.SphereGeometry(0.22, 7, 5), 1.1, 3.05, 0), color: g2 });
      parts.push({ geo: T(new THREE.CylinderGeometry(0.2, 0.2, 0.7, 7).rotateZ(Math.PI / 2), -0.65, 2.5, 0), color: g2 });
      parts.push({ geo: T(new THREE.CylinderGeometry(0.2, 0.22, 1.0, 7), -1.0, 2.95, 0), color: g2 });
      parts.push({ geo: T(new THREE.SphereGeometry(0.2, 7, 5), -1.0, 3.45, 0), color: g2 });
      parts.push({ geo: T(new THREE.SphereGeometry(0.12, 6, 4), 0, 4.55, 0), color: '#ff5f8f' });
      break;
    }
    case 'bush':
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.75, 1), 0, 0.5, 0), color: '#3c8c2f' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.6, 1), 0.6, 0.4, 0.2), color: '#4b9b39' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.55, 1), -0.5, 0.42, -0.25), color: '#357f29' });
      break;
    case 'shrub':
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.55, 0), 0, 0.35, 0), color: '#8a8a4a' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.45, 0), 0.45, 0.3, 0.1), color: '#9c9655' });
      parts.push({ geo: T(new THREE.IcosahedronGeometry(0.4, 0), -0.35, 0.28, -0.2), color: '#7d7a42' });
      break;
    case 'lamp':
      parts.push({ geo: T(new THREE.CylinderGeometry(0.08, 0.14, 5.5, 6), 0, 2.75, 0), color: '#2a2d35' });
      parts.push({ geo: T(new THREE.BoxGeometry(1.0, 0.08, 0.08), 0.45, 5.4, 0), color: '#2a2d35' });
      parts.push({ geo: T(new THREE.BoxGeometry(0.45, 0.18, 0.3), 0.85, 5.3, 0), color: '#2a2d35' });
      break;
    case 'lampHead':
      parts.push({ geo: T(new THREE.BoxGeometry(0.36, 0.06, 0.24), 0.85, 5.19, 0), color: '#fff2c0' });
      break;
    default:
      parts.push({ geo: new THREE.IcosahedronGeometry(1, 0), color: '#888' });
  }
  TREE_GEOS[key] = mergeParts(parts);
  return TREE_GEOS[key];
}

function grassTuftGeo() {
  // a clump of thin, curved blades; vertex colors darken the base so tufts blend into the ground
  const pos = [], col = [];
  const B = 7;
  for (let i = 0; i < B; i++) {
    const a = (i / B) * Math.PI * 2 + Math.sin(i * 7.3) * 0.5;
    const r = 0.03 + (Math.sin(i * 3.1) * 0.5 + 0.5) * 0.05;
    const bx = Math.cos(a) * r, bz = Math.sin(a) * r;
    const h = 0.2 + (Math.sin(i * 5.7) * 0.5 + 0.5) * 0.14;
    const lean = 0.06 + (Math.sin(i * 2.3) * 0.5 + 0.5) * 0.06;
    const tx = bx + Math.cos(a) * lean, tz = bz + Math.sin(a) * lean;
    const w = 0.016, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const mx = bx + Math.cos(a) * lean * 0.35, mz = bz + Math.sin(a) * lean * 0.35;
    // two quads tapering into a tip
    const v = [[bx - px, 0, bz - pz, 0.55], [bx + px, 0, bz + pz, 0.55], [mx + px * 0.7, h * 0.55, mz + pz * 0.7, 0.85], [mx - px * 0.7, h * 0.55, mz - pz * 0.7, 0.85], [tx, h, tz, 1.1]];
    const tri = [0, 1, 2, 0, 2, 3, 3, 2, 4];
    for (const k of tri) { pos.push(v[k][0], v[k][1], v[k][2]); col.push(v[k][3], v[k][3], v[k][3]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1; // light like the ground
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

// wind sway for instanced vegetation
const swayUniforms = { uTime: { value: 0 }, uTrip: { value: 0 } };
/** Magic Mushrooms: how hard the trees and grass sway and breathe (0 = normal wind, 1 = tripping). */
export function setTripSway(k) { swayUniforms.uTrip.value = k; }
function addSway(material, amount, base = 1.0) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = swayUniforms.uTime; sh.uniforms.uTrip = swayUniforms.uTrip;
    sh.vertexShader = 'uniform float uTime;\nuniform float uTrip;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec4 ip = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
      #else
        vec4 ip = vec4(0.0);
      #endif
      float sh = max(0.0, position.y - ${base.toFixed(2)});
      float tw = 1.0 + uTrip * 3.5;
      transformed.x += sin(uTime*1.4 + ip.x*0.13 + ip.z*0.07) * sh * ${amount.toFixed(3)} * tw;
      transformed.z += cos(uTime*1.1 + ip.z*0.11) * sh * ${(amount * 0.6).toFixed(3)} * tw;
      transformed.y += sh * uTrip * 0.07 * sin(uTime*2.1 + ip.x*0.21 + ip.z*0.17);`);
  };
  return material;
}

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  const n = new Noise2D(77);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const v = 0.86 + n.fbm(x / 22, y / 22, 3) * 0.08 + (Math.random() - 0.5) * 0.12;
    const i = (y * 256 + x) * 4;
    const b = clamp(v, 0, 1) * 255;
    img.data[i] = b; img.data[i + 1] = b; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
let GRASS_TEX = null;

export function makeTextSprite(text, { color = '#fff', bg = 'rgba(10,16,30,0.72)', size = 40, border = null, scale = 0.05 } = {}) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  g.font = `700 ${size}px 'Barlow Condensed', Barlow, system-ui, sans-serif`;
  const w = Math.ceil(g.measureText(text).width) + size;
  c.width = w; c.height = Math.ceil(size * 1.5);
  g.font = `700 ${size}px 'Barlow Condensed', Barlow, system-ui, sans-serif`;
  g.fillStyle = bg;
  const r = c.height / 2;
  g.beginPath(); g.roundRect(0, 0, w, c.height, r); g.fill();
  if (border) { g.strokeStyle = border; g.lineWidth = 6; g.stroke(); }
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true }));
  sp.scale.set((w / c.height) * scale, scale, 1);
  sp.renderOrder = 10;
  return sp;
}

/** A little teardrop pin in a player's colour that points down at their ball (a flat dot floating over your own ball while
 *  you aim looked like a stray speck). It's screen-sized, shows through the scenery, and melts away as the camera gets close,
 *  so it only shows for balls that are actually far away. */
export function makeBallPin(color) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 96;
  const g = c.getContext('2d');
  const drop = () => {
    g.beginPath();
    g.moveTo(32, 90);
    g.bezierCurveTo(26, 76, 10, 56, 10, 34);
    g.arc(32, 34, 22, Math.PI, 0, false);
    g.bezierCurveTo(54, 56, 38, 76, 32, 90);
    g.closePath();
  };
  g.lineJoin = 'round';
  g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 7; g.shadowOffsetY = 3;
  drop(); g.fillStyle = '#fff'; g.fill();
  g.shadowColor = 'transparent';
  drop(); g.lineWidth = 7; g.strokeStyle = '#fff'; g.stroke();
  drop(); g.fillStyle = color; g.fill();
  const sheen = g.createLinearGradient(0, 8, 0, 70);
  sheen.addColorStop(0, 'rgba(255,255,255,0.4)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  drop(); g.fillStyle = sheen; g.fill();
  g.beginPath(); g.arc(32, 34, 8, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true }));
  sp.center.set(0.5, 0.04); // the point of the drop sits on the position
  sp.scale.set(0.04 * (64 / 96), 0.04, 1);
  sp.renderOrder = 10;
  const wp = new THREE.Vector3();
  sp.onBeforeRender = (renderer, scene, camera) => {
    sp.getWorldPosition(wp);
    sp.material.opacity = THREE.MathUtils.smoothstep(wp.distanceTo(camera.position), 8, 18) * 0.95;
  };
  return sp;
}

function iconSprite(draw, scale = 0.06) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, transparent: true }));
  sp.scale.set(scale, scale, 1);
  sp.renderOrder = 9;
  return sp;
}

// ------------------------------------------------------------------ shaders
const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const skyFrag = `uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom; uniform vec3 uSunDir; uniform vec3 uSun; uniform float uSunSize; uniform float uNight; uniform float uTime;
varying vec3 vDir;
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.02, 0.55, h), 0.75));
  col = mix(col, uBottom, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  // soft high wispy clouds drifting with time (daytime only)
  if (uNight < 0.5 && h > 0.0) {
    vec2 cp = d.xz / (h + 0.12) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
    float cl = smoothstep(0.5, 0.82, fbm(cp * vec2(1.0, 2.2))) * smoothstep(0.0, 0.18, h);
    vec3 cc = mix(vec3(1.0), uSun, 0.35) * (1.05 + 0.6 * pow(sd, 6.0));
    col = mix(col, cc, cl * 0.7);
  }
  col += uSun * (pow(sd, uSunSize) * (uNight > 0.5 ? 2.0 : 6.0) + pow(sd, 10.0) * (uNight > 0.5 ? 0.08 : 0.28) + pow(sd, 3.0) * (uNight > 0.5 ? 0.0 : 0.12));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ------------------------------------------------------------------ distant horizon
// Rings of far-off hills / islands / mesas drawn behind everything (like the sky, depth = 1) so the horizon is never a bare line.
// Each ring is paler and hazier than the one in front of it (atmospheric perspective).
const horizonVert = `attribute float aT; attribute float aLit; attribute float aA;
varying float vT; varying float vLit; varying float vA;
void main(){ vT = aT; vLit = aLit; vA = aA; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const horizonFrag = `uniform vec3 uBase; uniform vec3 uHaze; uniform vec3 uLit; uniform float uHazeAmt; uniform float uSnow; uniform float uBand; uniform float uRim;
varying float vT; varying float vLit; varying float vA;
void main(){
  vec3 c = uBase;
  c = mix(c * 0.7, c * 1.15, vLit);              // slopes facing the sun are lighter
  c *= 1.0 + uBand * 0.09 * sin(vA * 70.0);                     // rock strata on mesas
  c = mix(c, vec3(0.93, 0.96, 1.0) * (0.72 + 0.34 * vLit), uSnow * smoothstep(0.52, 0.72, vA));
  c += uLit * uRim * pow(vT, 24.0);                             // moonlit crest at night
  c = mix(c, uHaze, clamp(uHazeAmt + (1.0 - vT) * 0.6, 0.0, 1.0));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
// elevation (degrees above the horizon) of the crest as a function of a 0..1 noise value; layers go far -> near
const HORIZON = {
  country: [
    { R: 4200, freq: 3, base: '#7f9fc6', haze: 0.42, h: (n) => 2.4 + 5.4 * n * n },
    { R: 4000, freq: 5, base: '#6f9cae', haze: 0.34, h: (n) => 1.6 + 3.8 * n },
    { R: 3800, freq: 8, base: '#5d9068', haze: 0.24, h: (n) => 0.8 + 2.6 * n },
  ],
  island: [
    { R: 4200, freq: 4, base: '#7fb4c2', haze: 0.42, h: (n) => (n > 0.5 ? 0.4 + 5.2 * Math.pow((n - 0.5) / 0.5, 0.75) : 0) },
    { R: 3900, freq: 6, base: '#3f8f78', haze: 0.28, h: (n) => (n > 0.58 ? 0.3 + 3.6 * Math.pow((n - 0.58) / 0.42, 0.8) : 0) },
  ],
  desert: [
    { R: 4200, freq: 4, base: '#c98c66', haze: 0.45, band: 1, h: (n) => 0.9 + 4.6 * sstep(0.5, 0.55, n) + 2.2 * sstep(0.66, 0.7, n) },
    { R: 3900, freq: 6, base: '#bb6c42', haze: 0.3, band: 1, h: (n) => 0.5 + 3.2 * sstep(0.52, 0.57, n) + 1.4 * sstep(0.68, 0.72, n) },
  ],
  mountain: [
    { R: 4300, freq: 4, base: '#92a4bf', haze: 0.45, snow: 1, h: (n) => 3 + 10 * Math.pow(1 - Math.abs(2 * n - 1), 1.7) },
    { R: 4000, freq: 7, base: '#6b7d98', haze: 0.32, snow: 0.7, h: (n) => 1.5 + 6 * Math.pow(1 - Math.abs(2 * n - 1), 1.5) },
  ],
  night: [
    { R: 4200, freq: 3, base: '#0d1836', haze: 0.12, rim: 0.12, h: (n) => 2.2 + 5 * n * n },
    { R: 3900, freq: 6, base: '#08112a', haze: 0.08, rim: 0.16, h: (n) => 1.2 + 3.2 * n },
    { R: 3700, freq: 9, base: '#050b1c', haze: 0.04, rim: 0.08, h: (n) => 0.5 + 1.8 * n },
  ],
};
function sstep(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

const waterVert = `#include <common>
#include <fog_pars_vertex>
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const waterFrag = `#include <common>
#include <fog_pars_fragment>
uniform float uTime; uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uSky; uniform vec3 uSunDir; uniform vec3 uSunColor;
uniform sampler2D uDepth; uniform vec4 uBounds; uniform float uFoam;
varying vec3 vWorld;
float wHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y); }
// fine ripples: two noise layers drifting in different directions (the big swell below is just sines)
float rip(vec2 p){
  return wNoise(p * 1.35 + vec2(uTime * 0.35, uTime * 0.22)) * 0.55 + wNoise(p * 3.1 - vec2(uTime * 0.28, uTime * 0.4)) * 0.3 + wNoise(p * 7.3 + vec2(uTime * 0.5, -uTime * 0.3)) * 0.12;
}
float wv(vec2 p){
  return sin(p.x*0.21+uTime*1.1)*0.5 + sin(p.y*0.17-uTime*0.9)*0.5 + sin((p.x+p.y)*0.43+uTime*1.7)*0.25 + sin((p.x-p.y)*0.9-uTime*2.3)*0.12 + sin(p.x*1.9+p.y*1.3+uTime*3.1)*0.06;
}
void main(){
  vec2 p = vWorld.xz;
  float e = 0.25;
  float er = 0.1;
  vec3 n = normalize(vec3(wv(p+vec2(e,0.0))-wv(p-vec2(e,0.0)) + (rip(p+vec2(er,0.0))-rip(p-vec2(er,0.0))) * 0.55, 3.2, wv(p+vec2(0.0,e))-wv(p-vec2(0.0,e)) + (rip(p+vec2(0.0,er))-rip(p-vec2(0.0,er))) * 0.55));
  vec2 uv = (p - uBounds.xy) / (uBounds.zw - uBounds.xy);
  vec4 dm = texture2D(uDepth, clamp(uv, 0.001, 0.999));
  if (dm.g < 0.5) discard;
  float depth = dm.r;
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 0.55, depth));
  col = mix(col, uSky, fres * 0.55 + 0.05);
  vec3 R = reflect(-V, n);
  float sd = max(dot(R, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 220.0) * 2.2 + pow(sd, 36.0) * 0.12);   // sharp glints plus a faint glitter path
  // shore: a wavy foam line that laps in and out, and a thin wet band behind it
  float lap = 0.03 + 0.018 * sin(uTime * 1.2 + p.x * 0.9 + p.y * 0.7) + 0.022 * (wNoise(p * 1.6 + uTime * 0.2) - 0.5);
  float line = 1.0 - smoothstep(lap - 0.012, lap + 0.012, depth);
  float band = (1.0 - smoothstep(0.0, 0.13, depth)) * smoothstep(0.35, 0.8, wNoise(p * 4.5 + vec2(uTime * 0.3, 0.0)));
  float foam = clamp(line + band * 0.55, 0.0, 1.0);
  col = mix(col, vec3(1.0), foam * min(uFoam * 1.6, 0.9));
  float alpha = mix(0.55, 0.93, smoothstep(0.0, 0.35, depth));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// Bunkers are drawn per pixel from the same ellipses the physics uses, so the edge is a crisp, slightly wobbly lip
// (not a blur of vertex colours) and the sand gets grain, mottling and rake lines instead of a flat cream fill.
const BUNKER_GLSL = `
uniform int uBkN; uniform vec4 uBk[6]; uniform vec2 uBkR[6]; uniform vec3 uSand;
float bkHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float bkNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bkHash(i), bkHash(i + vec2(1, 0)), f.x), mix(bkHash(i + vec2(0, 1)), bkHash(i + vec2(1, 1)), f.x), f.y); }
vec3 bunkerSand(vec3 grass, vec2 p) {
  if (uBkN == 0) return grass;
  float ev = 1e3;
  for (int i = 0; i < 6; i++) {
    if (i >= uBkN) break;
    vec2 d = p - uBk[i].xy; vec2 r = uBkR[i];
    float lx = d.x * r.x - d.y * r.y, lz = d.x * r.y + d.y * r.x;
    ev = min(ev, lx * lx / (uBk[i].z * uBk[i].z) + lz * lz / (uBk[i].w * uBk[i].w));
  }
  if (ev > 2.0) return grass;
  ev *= 1.0 + 0.16 * (bkNoise(p * 0.55) - 0.5) + 0.08 * (bkNoise(p * 1.7 + 9.0) - 0.5); // organic outline
  float w = fwidth(ev) * 0.8 + 0.012;
  float m = 1.0 - smoothstep(1.0 - w, 1.0 + w, ev);
  float aa = 1.0 - smoothstep(0.35, 1.0, fwidth(p.x) * 40.0);
  float g1 = bkHash(floor(p * 40.0)), g2 = bkNoise(p * 3.2), g3 = bkNoise(p * 0.5 + 3.0);
  float shade = 1.0 + (g3 - 0.5) * 0.16 + (g2 - 0.5) * 0.09 + (g1 - 0.5) * 0.12 * aa;
  float ph = (p.x * 0.82 + p.y * 0.57) * 9.0 + 1.8 * sin(p.y * 0.33 + p.x * 0.19);
  float rake = sin(ph) * 0.045 * (1.0 - smoothstep(0.6, 1.6, fwidth(ph))) * smoothstep(0.7, 0.3, ev);
  shade += rake;
  vec3 sand = uSand * shade;
  float lip = smoothstep(0.55, 1.0, ev) * 0.16;                       // shadowed under the lip, on the sand side
  sand *= 1.0 - lip;
  float rim = (1.0 - smoothstep(0.0, 0.22, ev - 1.0)) * smoothstep(0.0, 0.03, ev - 1.0) * 0.12;
  vec3 g = grass * (1.0 - rim);                                        // and a thin dark edge in the grass
  return mix(g, sand, m);
}
`;

// Terrain: pick between the two mowing-stripe colours per pixel (anti-aliased), so fairway/green
// stripes are clean straight bands. Also a little ambient darkening in hollows is baked into vertex colours.
// Ground variation painted per pixel, at three scales, so big fairways and roughs aren't flat green:
// broad lush/dry patches, medium mottling and fine grain close up. Fades out with distance (no shimmer) and is
// toned down on greens, which should stay smooth.
const GROUND_GLSL = `
uniform vec3 uDry; uniform float uGround;
float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1.0, 0.0)), f.x), mix(gh(i + vec2(0.0, 1.0)), gh(i + vec2(1.0, 1.0)), f.x), f.y); }
vec3 groundDetail(vec3 col, vec2 p, float dist, float green){
  float big = gn(p / 23.0) * 0.65 + gn(p / 9.0 + 5.0) * 0.35 - 0.5;
  float mid = gn(p / 3.6 + 9.0) - 0.5;
  float fine = gn(p / 0.42 + 31.0) - 0.5;
  float k = (1.0 - 0.8 * green) * uGround;
  float fadeMid = 1.0 - smoothstep(90.0, 280.0, dist);
  float fadeFine = 1.0 - smoothstep(14.0, 60.0, dist);
  col = mix(col, col * uDry, smoothstep(0.02, 0.26, big) * k);
  return col * (1.0 + k * (big * 0.18 + mid * 0.1 * fadeMid + fine * 0.13 * fadeFine));
}
`;
const GROUND = { country: { dry: [1.06, 1.0, 0.84], amount: 1 }, island: { dry: [1.07, 1.02, 0.88], amount: 0.9 }, desert: { dry: [1.14, 0.96, 0.74], amount: 1.3 }, mountain: { dry: [1.0, 1.0, 0.92], amount: 1.1 }, night: { dry: [0.95, 1.0, 1.1], amount: 0.8 } };
function mowStripes(mat, bunkers = [], sandCol = null, ground = {}) {
  const bk = bunkers.slice(0, 6);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDry = { value: new THREE.Vector3(...(ground.dry || [1.06, 1.0, 0.86])) };
    sh.uniforms.uGround = { value: ground.amount ?? 1 };
    sh.uniforms.uBkN = { value: bk.length };
    sh.uniforms.uBk = { value: Array.from({ length: 6 }, (_, i) => new THREE.Vector4(bk[i]?.[0] ?? 0, bk[i]?.[1] ?? 0, bk[i]?.[2] ?? 1, bk[i]?.[3] ?? 1)) };
    sh.uniforms.uBkR = { value: Array.from({ length: 6 }, (_, i) => { const r = (bk[i]?.[4] || 0) * Math.PI / 180; return new THREE.Vector2(Math.cos(r), Math.sin(r)); }) };
    sh.uniforms.uSand = { value: sandCol || new THREE.Color('#d8c690') };
    sh.vertexShader = 'attribute vec3 colorB;\nattribute vec2 mow;\nvarying vec3 vColorB;\nvarying vec2 vMow;\nvarying vec2 vWXZ;\n' + sh.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
  vColorB = colorB; vMow = mow; vWXZ = (modelMatrix * vec4(position, 1.0)).xz;`);
    sh.fragmentShader = BUNKER_GLSL + GROUND_GLSL + 'varying vec3 vColorB;\nvarying vec2 vMow;\nvarying vec2 vWXZ;\nfloat stripe(float u){ float q = abs(fract(u - 0.75) - 0.5); return clamp((q - 0.25) / max(fwidth(u), 1e-4) + 0.5, 0.0, 1.0); }\n' + sh.fragmentShader.replace('#include <color_fragment>', `
  float stF = stripe(vMow.x * 0.5);
  float stG = stripe((vWXZ.x * 0.7 + vWXZ.y * 0.7) / 4.4);
  diffuseColor.rgb *= mix(vColor, vColorB, mix(stF, stG, clamp(vMow.y, 0.0, 1.0)));
  diffuseColor.rgb = groundDetail(diffuseColor.rgb, vWXZ, length(vViewPosition), clamp(vMow.y, 0.0, 1.0));
  diffuseColor.rgb = bunkerSand(diffuseColor.rgb, vWXZ);`);
  };
}


// ------------------------------------------------------------------ mini-golf obstacle paint
function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
/** Windmill walls: red brick up to the knee, whitewashed plaster above (optionally with a pair of small windows). */
function windmillWallTexture({ brick = true, windows = false } = {}) {
  return canvasTex(256, 256, (g, W, H) => {
    let seed = brick ? 11 : 23;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    g.fillStyle = '#f2e8d2'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${150 + rnd() * 40},${130 + rnd() * 30},${100 + rnd() * 30},${0.04 + rnd() * 0.07})`; g.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 26, 2 + rnd() * 5); } // plaster mottling
    if (brick) {
      const top = H * 0.52, rows = 9, rh = (H - top) / rows;
      g.fillStyle = '#d9ccb0'; g.fillRect(0, top, W, H - top); // mortar
      for (let r = 0; r < rows; r++) {
        const bw = 36, off = r % 2 ? bw / 2 : 0;
        for (let x = -bw; x < W + bw; x += bw) {
          g.fillStyle = `hsl(${8 + rnd() * 8},${48 + rnd() * 12}%,${34 + rnd() * 10}%)`;
          g.fillRect(x + off + 1.5, top + r * rh + 1.5, bw - 3, rh - 3);
        }
      }
      g.fillStyle = '#7d3a28'; g.fillRect(0, top - 4, W, 5); // plinth line
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, top - 5, W, 1.5);
    }
    if (windows) {
      for (const cx of [0.2, 0.8]) {
        const x = W * cx - 17, y = H * 0.3, ww = 34, hh = 54;
        g.fillStyle = '#5a3d24'; g.fillRect(x - 5, y - 5, ww + 10, hh + 10);
        g.fillStyle = '#1b2a3a'; g.fillRect(x, y, ww, hh);
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 3, y + 3, ww / 2 - 4, hh - 6);
        g.fillStyle = '#5a3d24'; g.fillRect(x + ww / 2 - 1.5, y, 3, hh); g.fillRect(x, y + hh / 2 - 1.5, ww, 3);
      }
    }
  });
}
/** Diagonal warning stripes (spinner arm). */
function hazardTexture(a = '#ffd23f', b = '#23201c') {
  return canvasTex(128, 32, (g, W, H) => {
    g.fillStyle = a; g.fillRect(0, 0, W, H);
    g.fillStyle = b;
    for (let x = -H; x < W + H; x += 32) { g.beginPath(); g.moveTo(x, H); g.lineTo(x + 14, H); g.lineTo(x + 14 + H, 0); g.lineTo(x + H, 0); g.closePath(); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, 0, W, 3);
  }, true);
}
/** Sliding block: blue top with a double arrow showing which way it slides, striped sides with reflectors. */
function moverTextures() {
  const top = canvasTex(128, 64, (g, W, H) => {
    g.fillStyle = '#3a95ee'; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.moveTo(12, H / 2); g.lineTo(34, H / 2 - 16); g.lineTo(34, H / 2 - 5); g.lineTo(W - 34, H / 2 - 5); g.lineTo(W - 34, H / 2 - 16); g.lineTo(W - 12, H / 2); g.lineTo(W - 34, H / 2 + 16); g.lineTo(W - 34, H / 2 + 5); g.lineTo(34, H / 2 + 5); g.lineTo(34, H / 2 + 16); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(10,40,90,0.5)'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, W - 3, H - 3);
  });
  const side = canvasTex(128, 32, (g, W, H) => {
    g.fillStyle = '#2878d4'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#f4f7fb'; g.fillRect(0, H * 0.38, W, H * 0.24);
    g.fillStyle = '#ffb020';
    for (const x of [18, W / 2, W - 18]) { g.beginPath(); g.arc(x, H * 0.2, 3.2, 0, 6.3); g.fill(); g.beginPath(); g.arc(x, H * 0.82, 3.2, 0, 6.3); g.fill(); }
  });
  return { top, side };
}

// ------------------------------------------------------------------ World
export class World {
  constructor(quality = 'high') {
    this.quality = quality;
    this.scene = new THREE.Scene();
    this.time = 0;
    // sky
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: C('#3a7bd5') }, uHorizon: { value: C('#cfe8ff') }, uBottom: { value: C('#9fb8c8') }, uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3) }, uSun: { value: C('#fff6e0') }, uSunSize: { value: 900 }, uNight: { value: 0 }, uTime: { value: 0 } },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(4500, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    // lights
    this.hemi = new THREE.HemisphereLight('#ffffff', '#556b2f', 1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 3);
    this.sun.castShadow = quality !== 'low';
    const sm = quality === 'high' ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.focus = new THREE.Vector3();
    this.holeGroup = null;
    this.animated = [];
    this.bumperMeshes = [];
  }

  setQuality(q) {
    this.quality = q;
    this.sun.castShadow = q !== 'low';
  }

  applyTheme(course) {
    const s = course.sky;
    this.course = course;
    this.skyMat.uniforms.uTop.value = C(s.top);
    this.skyMat.uniforms.uHorizon.value = C(s.horizon);
    this.skyMat.uniforms.uBottom.value = C(s.fog);
    const sd = new THREE.Vector3(...s.sunDir).normalize();
    this.sunDir = sd;
    this.skyMat.uniforms.uSunDir.value = sd;
    this.skyMat.uniforms.uSun.value = C(s.sun);
    this.skyMat.uniforms.uNight.value = s.stars ? 1 : 0;
    this.skyMat.uniforms.uSunSize.value = s.stars ? 3000 : 900;
    this.scene.fog = new THREE.FogExp2(C(s.fog), s.fogD);
    this.hemi.color = C(s.hemiSky); this.hemi.groundColor = C(s.hemiGround); this.hemi.intensity = s.hemiI;
    setMetalEnvTheme(s, s.sunDir);
    this.sun.color = C(s.sun); this.sun.intensity = s.sunI;
  }

  clearHole() {
    if (!this.holeGroup) return;
    this.scene.remove(this.holeGroup);
    this.holeGroup.traverse((o) => {
      if (o.geometry && !Object.values(TREE_GEOS).includes(o.geometry)) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map && m.map !== GRASS_TEX && m.map !== LEAF_TEX) m.map.dispose(); m.dispose(); }
      }
    });
    this.holeGroup = null;
    this.horizon = null;
    this.animated = [];
    this.bumperMeshes = [];
    this.obstacleMeshes = [];
    this.waterMats = [];
  }

  build(field) {
    this.clearHole();
    this.field = field;
    const course = field.course;
    this.applyTheme(course);
    const g = (this.holeGroup = new THREE.Group());
    this.scene.add(g);
    if (!GRASS_TEX) GRASS_TEX = grassTexture();
    this.rng = mulberry32(field.seed ^ 0xabc);
    if (field.kind === 'mini') this._buildMini(field);
    else this._buildGolf(field);
    this._buildFlag(field);
    if (course.sky.stars) this._buildNightSky();
    else this._buildClouds();
    if (field.kind !== 'mini') this._buildHorizon(field);
    this.setFocus(field.tee.x, field.tee.y, field.tee.z);
  }

  // ---------------------------------------------------------------- golf terrain
  // `par` forces which mowing stripe (0/1) fairways & greens get; the shader blends the two per pixel so
  // stripes have crisp straight edges instead of following the 2 m terrain grid. Returns true on striped surfaces.
  _terrainColor(field, x, z, h, ny, surf, out, par, inBunker = false) {
    const c = field.course.colors;
    let striped = false;
    if (surf === 'ob') surf = h < field.waterLevel ? 'water' : field.style === 'desert' ? 'waste' : field.style === 'island' && h < field.waterLevel + 1.3 ? 'beach' : 'deep';
    const n = field.noise2.noise(x / 7, z / 7) * 0.5 + field.noise.noise(x / 31, z / 31) * 0.5;
    let col;
    switch (surf) {
      case 'green': {
        const st = par ?? (Math.floor((x * 0.7 + z * 0.7) / 2.2) & 1);
        col = C(st ? c.green : c.green2);
        striped = true;
        break;
      }
      case 'fringe': col = C(c.green).lerp(C(c.fairway), 0.6); break;
      case 'fairway': case 'tee': {
        col = C((par ?? (Math.floor(field.pathInfo(x, z).s / 9) & 1)) ? c.fairway : c.fairway2);
        striped = true;
        break;
      }
      case 'rough': {
        col = C(c.rough).lerp(C(c.fairway2), 0.15 + n * 0.15);
        // first cut: a mown shoulder just outside the fairway, so the playing corridor has a clear edge
        if (field.fwHalf > 0 && field.kind !== 'mini') {
          const pi = field.pathInfo(x, z);
          if (pi.s > 30) {
            const fwl = field.fwHalf * (1 + 0.14 * field.noise2.noise(pi.s / 40, 3.3));
            const cut = smoothstep(fwl + 4.2, fwl + 1.0, pi.d);
            if (cut > 0) col.lerp(C(c.fairway2).multiplyScalar(0.9), cut * 0.62);
          }
        }
        break;
      }
      case 'sand': col = C(c.sand); break;
      case 'beach': col = C(c.beach); break;
      case 'water': col = C(c.beach).lerp(C(field.course.water.deep), clamp((field.waterLevelAt(x, z) - h) / 4, 0, 0.8)); break;
      case 'waste': col = C(c.deep).lerp(C(c.rough), clamp(n * 0.6 + 0.1, 0, 0.5)); break;
      default: col = C(c.deep).lerp(C(c.rough), 0.3 + n * 0.3);
    }
    if (surf !== 'green' && surf !== 'water' && surf !== 'sand' && !inBunker) {
      const steep = smoothstep(0.85, 0.62, ny);
      // on a sandy island a steep bank is packed, darker sand, not grey rock
      if (steep > 0) col.lerp(field.style === 'island' ? C(c.beach).multiplyScalar(0.78).lerp(C('#b98f5a'), 0.25) : C(c.rock), steep);
      if (field.style === 'mountain') {
        const snow = smoothstep(105, 140, h + n * 25);
        if (snow > 0) col.lerp(C(c.snow), snow * (1 - steep * 0.4));
      }
      if (field.style === 'desert' && h > 14) {
        const band = 0.5 + 0.5 * Math.sin(h * 0.55 + n);
        col.lerp(C(c.rock).lerp(C('#d48a52'), band), smoothstep(14, 22, h));
      }
    }
    if (field.style === 'island' && (surf === 'deep' || surf === 'rough') && h < field.waterLevel + 2.2 && h > field.waterLevel - 3) col.lerp(C(c.beach), smoothstep(field.waterLevel + 2.2, field.waterLevel + 1.0, h));
    // natural patchiness: slightly drier/yellower and darker/lusher patches in the grass
    if (surf === 'rough' || surf === 'deep' || surf === 'fairway') {
      const p = field.noise.noise(x / 13 + 40, z / 13 - 7);
      if (p > 0) col.lerp(C('#a8a04a'), p * (surf === 'fairway' ? 0.1 : 0.22));
      else col.multiplyScalar(1 + p * 0.18);
    }
    const lum = col.r * 0.3 + col.g * 0.59 + col.b * 0.11;
    col.lerp(new THREE.Color(lum, lum, lum), 0.1); // a touch less candy-saturated
    const v = 1 + n * 0.07;
    out.setRGB(col.r * v, col.g * v, col.b * v);
    return striped;
  }

  /** Soft dark patch on the ground under every tree (reads as shade/ambient occlusion even far from the sun's shadow map). */
  _darkenUnderTrees(geo, trees) {
    if (!trees?.length) return;
    const pos = geo.attributes.position.array, A = geo.attributes.color.array, B = geo.attributes.colorB.array;
    // bucket vertices on a coarse hash so each tree only touches its neighbours
    const cell = 6, grid = new Map();
    const key = (i, j) => i * 100003 + j;
    for (let k = 0; k < pos.length / 3; k++) {
      const kk = key(Math.floor(pos[k * 3] / cell), Math.floor(pos[k * 3 + 2] / cell));
      let l = grid.get(kk); if (!l) grid.set(kk, (l = [])); l.push(k);
    }
    for (const t of trees) {
      if (t.type === 'lamp') continue;
      const r = (t.type === 'bush' || t.type === 'shrub' ? 1.8 : t.type === 'cactus' ? 1.4 : 4.2) * (t.s || 1);
      const i0 = Math.floor((t.x - r) / cell), i1 = Math.floor((t.x + r) / cell), j0 = Math.floor((t.z - r) / cell), j1 = Math.floor((t.z + r) / cell);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const l = grid.get(key(i, j)); if (!l) continue;
        for (const k of l) {
          const dx = pos[k * 3] - t.x, dz = pos[k * 3 + 2] - t.z, d = Math.sqrt(dx * dx + dz * dz) / r;
          if (d >= 1) continue;
          const f = 1 - 0.5 * (1 - d * d);
          for (let c = 0; c < 3; c++) { A[k * 3 + c] *= f; B[k * 3 + c] *= f; }
        }
      }
    }
  }

  _gridMesh(field, minX, maxX, minZ, maxZ, res, colorFn) {
    const lin = (a, b) => { const n = Math.ceil((b - a) / res); return Array.from({ length: n + 1 }, (_, i) => a + (i / n) * (b - a)); };
    return this._gridMeshXZ(field, lin(minX, maxX), lin(minZ, maxZ), colorFn);
  }

  /** Rectilinear grid with arbitrary (non-uniform) x and z coordinates. */
  _gridMeshXZ(field, xs, zs, colorFn) {
    const vx = xs.length, vz = zs.length;
    const pos = new Float32Array(vx * vz * 3), col = new Float32Array(vx * vz * 3), uv = new Float32Array(vx * vz * 2);
    for (let j = 0; j < vz; j++) for (let i = 0; i < vx; i++) {
      const x = xs[i], z = zs[j];
      const k = j * vx + i;
      pos[k * 3] = x; pos[k * 3 + 1] = field.height(x, z); pos[k * 3 + 2] = z;
      uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
    }
    const idx = new Uint32Array((vx - 1) * (vz - 1) * 6);
    let o = 0;
    for (let j = 0; j < vz - 1; j++) for (let i = 0; i < vx - 1; i++) {
      const a = j * vx + i, b = a + 1, c = a + vx, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal.array;
    const tmp = new THREE.Color();
    for (let k = 0; k < vx * vz; k++) {
      colorFn(pos[k * 3], pos[k * 3 + 2], pos[k * 3 + 1], nrm[k * 3 + 1], tmp);
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  }

  _buildGolf(field) {
    const g = this.holeGroup;
    const b = field.bounds;
    const res = this.quality === 'high' ? 2 : this.quality === 'medium' ? 2.6 : 3.4;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, map: GRASS_TEX });
    // One seamless grid: fine spacing over the playable area, geometrically growing cells out to the horizon.
    const axis = (a, b) => {
      const inner = [];
      const n = Math.ceil((b - a) / res);
      for (let i = 0; i <= n; i++) inner.push(a + (i / n) * (b - a));
      const lo = [], hi = [];
      let st = res, x0 = a, x1 = b;
      while (x0 > a - 2600) { st *= 1.22; x0 -= st; lo.unshift(x0); x1 += st; hi.push(x1); }
      return [...lo, ...inner, ...hi];
    };
    // per vertex: colour for stripe 0 (the normal colour attribute), colour for stripe 1, and the
    // along-the-hole distance + "is green" that the shader turns into mowing stripes
    const colB = [], mow = [], tmpB = new THREE.Color();
    const geo = this._gridMeshXZ(field, axis(b.minX, b.maxX), axis(b.minZ, b.maxZ), (x, z, h, ny, out) => {
      let surf = field.surface(x, z);
      const inBunker = surf === 'sand';
      if (inBunker) surf = 'rough'; // bunkers are painted per pixel by the terrain shader
      const striped = this._terrainColor(field, x, z, h, ny, surf, out, 0, inBunker);
      if (striped) this._terrainColor(field, x, z, h, ny, surf, tmpB, 1, inBunker); else tmpB.copy(out);
      colB.push(tmpB.r, tmpB.g, tmpB.b);
      mow.push(field.pathInfo(x, z).s / 9, surf === 'green' ? 1 : 0);
    });
    geo.setAttribute('colorB', new THREE.Float32BufferAttribute(colB, 3));
    geo.setAttribute('mow', new THREE.Float32BufferAttribute(mow, 2));
    this._darkenUnderTrees(geo, field.trees);
    const sandC = C(field.course.colors.sand);
    const sl = sandC.r * 0.3 + sandC.g * 0.59 + sandC.b * 0.11;
    sandC.lerp(new THREE.Color(sl, sl, sl), 0.1).lerp(new THREE.Color("#d2ad66"), 0.22).multiplyScalar(0.72); // pale cream washes out under the sun
    mowStripes(mat, field.bunkers, sandC, GROUND[field.style]);
    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    g.add(terrain);
    this.terrain = terrain;

    // Water
    this.waterMats = [];
    if (field.style === 'island') this._buildWater(field, (b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, b.maxX - b.minX, b.maxZ - b.minZ, 9000, field.waterLevel);
    for (const p of field.ponds) {
      if (field.style === 'island' && p.level <= field.waterLevel + 0.05) continue;
      const r = Math.max(p.e[2], p.e[3]) * 2.0;
      this._buildWater(field, p.e[0], p.e[1], r * 2, r * 2, r * 2, p.level, true);
    }

    // Trees (instanced per type)
    this._buildTrees(field.trees);
    this._buildDecor(field);
    // Tee markers
    const pi = field.pointAt(1);
    // (real tee markers are small painted posts/blocks, not big white balls)
    const night = field.course.style === 'night';
    const post = new THREE.CylinderGeometry(0.07, 0.095, 0.3, 10), cap = new THREE.SphereGeometry(0.085, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), band = new THREE.CylinderGeometry(0.081, 0.081, 0.05, 10);
    const postMat = new THREE.MeshStandardMaterial({ color: night ? '#2a3040' : '#e9e4d6', roughness: 0.7 });
    for (const s of [-1, 1]) {
      const tint = s < 0 ? '#2f6fe0' : '#d63a35'; // blue / red, like the tee blocks
      const capMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.45, emissive: night ? tint : '#000000', emissiveIntensity: night ? 0.9 : 0 });
      const m = new THREE.Group();
      const p1 = new THREE.Mesh(post, postMat), p2 = new THREE.Mesh(band, capMat), p3 = new THREE.Mesh(cap, capMat);
      p1.position.y = 0.15; p2.position.y = 0.2; p3.position.y = 0.3;
      p1.castShadow = true;
      m.add(p1, p2, p3);
      const x = field.tee.x + pi.nx * s * 3, z = field.tee.z + pi.nz * s * 3;
      m.position.set(x, field.height(x, z) - 0.02, z);
      g.add(m);
    }
    // the wooden tee the first ball sits on (the ball hovers 5cm above the grass for the tee shot: now there's something under it)
    const teeProfile = [[0, -0.014], [0.0035, 0], [0.0055, 0.02], [0.0072, 0.04], [0.011, 0.0455], [0.0215, 0.0525], [0.019, 0.0527], [0.011, 0.0508], [0, 0.0488]].map(([r, y]) => new THREE.Vector2(r, y));
    const peg = new THREE.Mesh(new THREE.LatheGeometry(teeProfile, 14), new THREE.MeshStandardMaterial({ color: night ? '#e9e2c8' : '#e3cf9c', roughness: 0.55 }));
    peg.position.set(field.tee.x, field.tee.y, field.tee.z);
    peg.castShadow = true;
    g.add(peg);
    if (field.style === 'island') this._buildBoats(field);
  }

  _buildWater(field, cx, cz, sx, sz, size, level, masked = false) {
    const b = { minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2 };
    const N = size > sx * 1.5 ? 128 : 64;
    const data = new Uint8Array(N * N * 4);
    const wet = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = b.minX + (i / (N - 1)) * (b.maxX - b.minX), z = b.minZ + (j / (N - 1)) * (b.maxZ - b.minZ);
      const d = clamp((level - field.height(x, z)) / 6, 0, 1);
      const k = (j * N + i) * 4;
      data[k] = d * 255; data[k + 3] = 255;
      wet[j * N + i] = !masked || field.surface(x, z) === 'water' ? 1 : 0;
    }
    // mask (green channel): only draw water over the pond itself, grown by a couple of texels
    // so the shoreline is still hidden by the terrain; stops the surface floating over downhill ground
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let m = 0;
      for (let dj = -2; dj <= 2 && !m; dj++) for (let di = -2; di <= 2; di++) {
        const ii = i + di, jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < N && jj < N && wet[jj * N + ii]) { m = 1; break; }
      }
      data[(j * N + i) * 4 + 1] = m * 255;
    }
    const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const w = field.course.water;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uShallow: { value: C(w.shallow) }, uDeep: { value: C(w.deep) }, uSky: { value: C(field.course.sky.horizon) },
      uSunDir: { value: this.sunDir }, uSunColor: { value: C(field.course.sky.sun) }, uDepth: { value: tex }, uBounds: { value: new THREE.Vector4(b.minX, b.minZ, b.maxX, b.maxZ) }, uFoam: { value: field.style === 'island' ? 0.7 : 0.35 },
    }]);
    uniforms.uDepth.value = tex;
    const mat = new THREE.ShaderMaterial({ vertexShader: waterVert, fragmentShader: waterFrag, uniforms, transparent: true, fog: true, depthWrite: false });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
    water.position.set(cx, level, cz);
    water.renderOrder = 1;
    this.holeGroup.add(water);
    this.waterMats.push(mat);
  }

  _buildTrees(trees) {
    const TREE_CHUNK = 90;
    TREE_DETAIL = this.quality === 'high' ? 1 : this.quality === 'medium' ? 0.6 : 0.42;
    const byType = {};
    for (const t of trees) (byType[t.type] ||= []).push(t);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const col = new THREE.Color();
    const rnd = this.rng;
    for (const [type, list] of Object.entries(byType)) {
      const leafy = type === 'oak' || type === 'birch' || type === 'pine' || type === 'bush';
      const mat = leafy
        ? new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas(), alphaTest: 0.45, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: type !== 'palm', side: type === 'palm' ? THREE.DoubleSide : THREE.FrontSide });
      if (type !== 'cactus' && type !== 'lamp') addSway(mat, type === 'palm' ? 0.035 : type === 'bush' || type === 'shrub' ? 0.02 : 0.015, type === 'bush' || type === 'shrub' ? 0.2 : 2.0);
      if (leafy) {
        // foliage cards are seen from both sides: light the back side like the front (otherwise it renders black)
        const prev = mat.onBeforeCompile;
        mat.onBeforeCompile = (sh, r) => {
          if (prev) prev(sh, r);
          sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(vNormal);');
        };
      }
      // Split into map chunks: each chunk is culled on its own, so trees behind the camera (and outside the
      // shadow area around the action) aren't drawn at all. One big batch drew every tree twice, every frame.
      const geo = treeGeometry(type);
      const mats = list.map((t) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot);
        s.setScalar(t.s);
        p.set(t.x, t.y - 0.15, t.z);
        return new THREE.Matrix4().compose(p, q, s);
      });
      const cols = list.map(() => { const v = 0.85 + rnd() * 0.3; return new THREE.Color().setRGB(v, v * (0.95 + rnd() * 0.1), v); });
      const chunks = new Map();
      list.forEach((t, i) => { const key = `${Math.floor(t.x / TREE_CHUNK)},${Math.floor(t.z / TREE_CHUNK)}`; (chunks.get(key) || chunks.set(key, []).get(key)).push(i); });
      for (const idx of chunks.values()) {
        const mesh = new THREE.InstancedMesh(geo, mat, idx.length);
        idx.forEach((i, j) => { mesh.setMatrixAt(j, mats[i]); mesh.setColorAt(j, cols[i]); });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        this.holeGroup.add(mesh);
      }
      if (type === 'lamp') {
        const head = new THREE.InstancedMesh(treeGeometry('lampHead'), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4cf').multiplyScalar(3) }), list.length);
        list.forEach((t, i) => head.setMatrixAt(i, mats[i]));
        head.computeBoundingSphere();
        this.holeGroup.add(head);
        // a few real lights near the action + glow sprites everywhere
        const glowTex = radialTexture('#ffdf9a');
        for (const t of list) {
          const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffd58a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
          const hx = t.x + Math.cos(-t.rot) * 0.85 * t.s, hz = t.z + Math.sin(-t.rot) * 0.85 * t.s;
          gl.position.set(hx, t.y + 5.0 * t.s, hz);
          gl.scale.setScalar(5);
          this.holeGroup.add(gl);
          t._head = gl.position;
        }
        const f = this.field;
        const keyPts = [f.tee, f.pin, f.pointAt(f.length * 0.33), f.pointAt(f.length * 0.66)];
        const used = new Set();
        for (const kp of keyPts) {
          let best = null, bd = Infinity;
          for (const t of list) { if (used.has(t)) continue; const d = Math.hypot(t.x - kp.x, t.z - kp.z); if (d < bd) { bd = d; best = t; } }
          if (!best) continue;
          used.add(best);
          const L = new THREE.PointLight('#ffd9a0', 220, 70, 1.6);
          L.position.copy(best._head).y -= 0.4;
          this.holeGroup.add(L);
        }
      }
    }
  }

  _buildDecor(field) {
    const rnd = this.rng;
    const g = this.holeGroup;
    const b = field.bounds;
    const q = this.quality;
    // grass tufts
    const tuftN = Math.round((q === 'high' ? 9000 : q === 'medium' ? 3000 : 0) * (field.style === 'desert' ? 0.25 : 1));
    if (tuftN) {
      const mat = addSway(new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide }), 0.25, 0.0);
      const swayCompile = mat.onBeforeCompile;
      mat.onBeforeCompile = (sh) => { // keep the up-facing normal on back faces so blades aren't black from behind
        swayCompile(sh);
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);');
      };
      const tuftGeo = grassTuftGeo(), cells = new Map(); // (chunked like the trees so off-screen tufts get culled)
      const m4 = new THREE.Matrix4(), col = new THREE.Color(), base = C(field.style === 'desert' ? '#8a9a48' : field.course.colors.rough);
      let n = 0;
      for (let tries = 0; tries < tuftN * 4 && n < tuftN; tries++) {
        const pt = field.pointAt(rnd() * field.length);
        const side = rnd() < 0.5 ? -1 : 1;
        const off = field.fwHalf + 1 + Math.pow(rnd(), 1.5) * (field.edge + 30 - field.fwHalf);
        const x = pt.x + pt.nx * side * off + (rnd() - 0.5) * 10, z = pt.z + pt.nz * side * off + (rnd() - 0.5) * 10;
        const s = field.surface(x, z);
        if (s !== 'rough' && s !== 'deep') continue;
        const h = field.height(x, z);
        const sc = 0.8 + rnd() * 0.8;
        m4.makeRotationY(rnd() * 6.28).scale(new THREE.Vector3(sc, sc * (0.8 + rnd() * 0.6), sc)).setPosition(x, h - 0.02, z);
        const key = `${Math.floor(x / 70)},${Math.floor(z / 70)}`;
        (cells.get(key) || cells.set(key, []).get(key)).push([m4.clone(), col.copy(base).multiplyScalar(0.95 + rnd() * 0.35).clone()]);
        n++;
      }
      for (const list of cells.values()) {
        const mesh = new THREE.InstancedMesh(tuftGeo, mat, list.length);
        list.forEach(([m, c], i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, c); });
        mesh.computeBoundingSphere();
        g.add(mesh);
      }
    }
    // flowers: painted blossoms (crossed cards) grown in clumps, the way wildflowers actually sit in a rough
    const decor = field.course.decor;
    const flowerCols = [];
    if (decor.includes('flowerRed')) flowerCols.push('#ff4d6d', '#ff8fa3', '#ffffff');
    if (decor.includes('flowerYellow')) flowerCols.push('#ffd23f', '#ffe985', '#ffffff');
    if (decor.includes('flowerPurple')) flowerCols.push('#a86bff', '#7fb2ff', '#d9b8ff');
    if (flowerCols.length) {
      const N = q === 'low' ? 160 : 900;
      const mesh = new THREE.InstancedMesh(crossedCardGeo(0.34), new THREE.MeshLambertMaterial({ map: flowerTexture(), alphaTest: 0.5 }), N);
      const m4 = new THREE.Matrix4(), col = new THREE.Color(), pos = new THREE.Vector3(), q4 = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
      let n = 0;
      const clumps = q === 'low' ? 14 : 70;
      for (let c = 0; c < clumps * 8 && n < N; c++) {
        const cx = b.minX + rnd() * (b.maxX - b.minX), cz = b.minZ + rnd() * (b.maxZ - b.minZ);
        const s0 = field.surface(cx, cz);
        if (s0 !== 'rough' && s0 !== 'deep') continue;
        if (field.pathInfo(cx, cz).d > field.edge + 60) continue;
        const base = flowerCols[Math.floor(rnd() * flowerCols.length)], alt = flowerCols[Math.floor(rnd() * flowerCols.length)];
        const cnt = 6 + Math.floor(rnd() * 9), rad = 0.8 + rnd() * 1.6;
        for (let k = 0; k < cnt && n < N; k++) {
          const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * rad;
          const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          const s1 = field.surface(x, z);
          if (s1 !== 'rough' && s1 !== 'deep') continue;
          const sz = 0.7 + rnd() * 0.7;
          pos.set(x, field.height(x, z) - 0.02, z);
          q4.setFromEuler(e.set(0, rnd() * 3.14, 0));
          sc.set(sz, sz * (0.9 + rnd() * 0.5), sz);
          m4.compose(pos, q4, sc);
          mesh.setMatrixAt(n, m4);
          mesh.setColorAt(n, col.set(rnd() < 0.8 ? base : alt));
          n++;
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      g.add(mesh);
    }
    // rocks
    if (decor.includes('rock')) {
      const N = field.style === 'mountain' ? 260 : field.style === 'desert' ? 200 : 90;
      // weathered boulder: lumpy, smooth-shaded, darker in the crevices and at the base
      const geo = mergeVerticesSimple(new THREE.IcosahedronGeometry(1, 2));
      const pa = geo.attributes.position;
      const rn = new Noise2D(5);
      const rc = new Float32Array(pa.count * 3);
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        const d = 1 + rn.noise(x * 1.7 + z, y * 1.7) * 0.22 + rn.noise(x * 4 + 9, z * 4 - y * 3) * 0.07;
        // flatten into a slab with a flatter top, like a real rock
        const yy = y * 0.62 * d;
        pa.setXYZ(i, x * d, yy > 0.38 ? 0.38 + (yy - 0.38) * 0.4 : yy, z * d);
        const k = 0.55 + 0.45 * Math.max(0, Math.min(1, (y + 0.7) / 1.4)) - (d < 1 ? (1 - d) * 1.2 : 0);
        rc[i * 3] = rc[i * 3 + 1] = rc[i * 3 + 2] = Math.max(0.6, k); // (never pitch black, even in the crevices)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(rc, 3));
      geo.computeVertexNormals();
      // (grey in full sun blows out to near-white under ACES, so the base is kept dark and each rock gets its own tint)
      const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: C(field.course.colors.rock).multiplyScalar(0.88), vertexColors: true, roughness: 0.95, flatShading: true }), N);
      const mossy = field.style !== 'desert' && field.style !== 'mountain';
      const m4 = new THREE.Matrix4(), col = new THREE.Color();
      let n = 0;
      for (let tries = 0; tries < N * 6 && n < N; tries++) {
        const x = b.minX + rnd() * (b.maxX - b.minX), z = b.minZ + rnd() * (b.maxZ - b.minZ);
        const s = field.surface(x, z);
        if (s !== 'deep' && s !== 'waste' && s !== 'ob' && s !== 'beach') continue;
        const sc = 0.4 + Math.pow(rnd(), 3) * (field.style === 'mountain' ? 5 : 2.5);
        m4.compose(new THREE.Vector3(x, field.height(x, z) - sc * 0.2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(), rnd() * 6, rnd())), new THREE.Vector3(sc * (0.8 + rnd() * 0.5), sc, sc * (0.8 + rnd() * 0.5)));
        mesh.setMatrixAt(n, m4);
        // warm sandstone, cool slate, or (on grassy courses) a few mossy ones
        const k = rnd();
        if (mossy && k < 0.3) col.setRGB(0.78, 0.95, 0.7);
        else if (k < 0.65) col.setRGB(1, 0.93, 0.84);
        else col.setRGB(0.88, 0.93, 1);
        mesh.setColorAt(n, col.multiplyScalar(0.85 + rnd() * 0.25));
        n++;
      }
      mesh.count = n;
      mesh.castShadow = true; mesh.receiveShadow = true;
      g.add(mesh);
    }
  }

  _buildBoats(field) {
    const b = field.bounds;
    for (let i = 0; i < 4; i++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2, 0.8, 6), new THREE.MeshStandardMaterial({ color: '#ffffff' }));
      hull.position.y = 0.3;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 8), new THREE.MeshStandardMaterial({ color: '#8a6a45' }));
      mast.position.y = 4;
      const sailGeo = new THREE.BufferGeometry();
      sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 0.2, 0, 7.8, 0.2, 0, 1, 3.5], 3));
      sailGeo.computeVertexNormals();
      const sail = new THREE.Mesh(sailGeo, new THREE.MeshStandardMaterial({ color: ['#ff6b6b', '#ffffff', '#ffd23f', '#4fc3f7'][i], side: THREE.DoubleSide }));
      boat.add(hull, mast, sail);
      const a = this.rng() * Math.PI * 2;
      const r = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.6 + 120 + this.rng() * 200;
      boat.position.set((b.minX + b.maxX) / 2 + Math.cos(a) * r, 0, (b.minZ + b.maxZ) / 2 + Math.sin(a) * r);
      boat.rotation.y = this.rng() * 6;
      this.holeGroup.add(boat);
      const ph = this.rng() * 10;
      this.animated.push((t) => { boat.position.y = Math.sin(t * 0.9 + ph) * 0.2; boat.rotation.z = Math.sin(t * 0.7 + ph) * 0.05; });
    }
  }

  // ---------------------------------------------------------------- flag & cup
  _buildFlag(field) {
    const g = this.holeGroup;
    const mini = field.kind === 'mini';
    const night = field.course.sky.stars;
    const pin = field.pin;
    const cupR = mini ? 0.2 : 0.24;
    const cup = new THREE.Mesh(new THREE.CircleGeometry(cupR, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#07090a', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    cup.position.set(pin.x, pin.y + 0.025, pin.z);
    const rim = new THREE.Mesh(new THREE.RingGeometry(cupR, cupR + 0.035, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#f4f4f4', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    rim.position.copy(cup.position);
    g.add(cup, rim);
    const poleH = mini ? 1.3 : 2.6;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, poleH, 8), new THREE.MeshStandardMaterial({ color: night ? '#dff1ff' : '#f2f2f2', emissive: night ? '#88ccff' : '#000', emissiveIntensity: 0.6 }));
    pole.position.set(pin.x, pin.y + poleH / 2, pin.z);
    pole.castShadow = true;
    const flagW = mini ? 0.5 : 0.95, flagH = mini ? 0.32 : 0.6;
    const flagGeo = new THREE.PlaneGeometry(flagW, flagH, 12, 6).translate(flagW / 2, 0, 0);
    const flagCol = mini ? '#ffd23f' : night ? '#ff3df2' : '#e8323c';
    // cloth: woven grain, a stitched hem down the pole side and a white number disc, like a real pin flag
    const flagMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: flagClothTexture(flagCol, mini), side: THREE.DoubleSide, roughness: 0.85, emissive: flagCol, emissiveIntensity: night ? 0.8 : 0.22 });
    const flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(pin.x, pin.y + poleH - flagH / 2 - 0.02, pin.z);
    flag.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color: night ? '#dff1ff' : '#e9e9e9', roughness: 0.4, metalness: 0.3 }));
    finial.position.set(pin.x, pin.y + poleH + 0.03, pin.z);
    g.add(pole, flag, finial);
    const base = flagGeo.attributes.position.array.slice();
    this.flag = flag;
    this.animated.push((t) => {
      const p = flagGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = base[i * 3];
        p.setZ(i, Math.sin(x * 5 - t * 6) * 0.08 * (x / flagW));
        p.setY(i, base[i * 3 + 1] - (x / flagW) * 0.04 * Math.sin(t * 2));
      }
      p.needsUpdate = true;
      flagGeo.computeVertexNormals();
    });
    // wind direction of flag
    this.flagRotate = (wind) => { flag.rotation.y = wind && (wind.x || wind.z) ? Math.atan2(-wind.z, wind.x) : 0.6; };
    // always-visible pin marker
    const marker = iconSprite((c) => {
      c.fillStyle = 'rgba(10,16,30,0.75)'; c.beginPath(); c.arc(64, 64, 54, 0, 7); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 6; c.stroke();
      c.fillStyle = '#fff'; c.fillRect(48, 30, 6, 66);
      c.fillStyle = flagCol; c.beginPath(); c.moveTo(54, 30); c.lineTo(92, 44); c.lineTo(54, 58); c.fill();
    }, 0.05);
    marker.position.set(pin.x, pin.y + poleH + (mini ? 0.6 : 2), pin.z);
    g.add(marker);
    this.pinMarker = marker;
    if (night) {
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('#ffffff'), color: flagCol, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.set(pin.x, pin.y + poleH - 0.3, pin.z);
      glow.scale.setScalar(4);
      g.add(glow);
      const L = new THREE.PointLight(flagCol, 25, 25, 1.5);
      L.position.set(pin.x, pin.y + 2, pin.z);
      g.add(L);
    }
  }

  // ---------------------------------------------------------------- distant horizon
  _buildHorizon(field) {
    const layers = HORIZON[field.style];
    if (!layers) return;
    const sk = field.course.sky, rnd = mulberry32(field.seed ^ 0x51c3);
    const sd = this.sunDir, sunH = new THREE.Vector2(sd.x, sd.z).normalize();
    const g = new THREE.Group();
    const N = 360;
    layers.forEach((L, li) => {
      const tabs = [0, 1, 2].map((o) => Array.from({ length: Math.round(L.freq * 2 ** o) }, rnd));
      const noise = (u) => { // smooth, wraps seamlessly all the way round
        let v = 0, a = 0.55, tot = 0;
        for (const t of tabs) { const n = t.length, x = u * n, i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f); v += a * (t[i % n] * (1 - k) + t[(i + 1) % n] * k); tot += a; a *= 0.5; }
        return v / tot;
      };
      const deg = Array.from({ length: N }, (_, i) => L.h(noise(i / N)));
      const top = Math.max(...deg, 0.01);
      const pos = [], T = [], A = [], LIT = [], idx = [];
      for (let i = 0; i <= N; i++) {
        const th = (i / N) * Math.PI * 2, c = Math.cos(th), s2 = Math.sin(th);
        const h = deg[i % N], hp = deg[(i + 1) % N], hm = deg[(i + N - 1) % N];
        // lighting: the face turned toward the sun is bright (slope tilts the face sideways; the sun behind the ridge leaves it dark)
        const slope = Math.max(-1, Math.min(1, (hp - hm) / (0.5 * (top + 0.4))));
        const lit = Math.max(0, Math.min(1, 0.5 + 0.32 * (-c * sunH.x - s2 * sunH.y) + 0.9 * slope * (s2 * sunH.x - c * sunH.y)));
        const y = Math.tan(h * Math.PI / 180) * L.R;
        pos.push(c * L.R, y, s2 * L.R, c * L.R, -L.R * 0.2, s2 * L.R);
        T.push(1, 0); A.push(h / top, 0); LIT.push(lit, lit);
        if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1));
      geo.setAttribute('aA', new THREE.Float32BufferAttribute(A, 1));
      geo.setAttribute('aLit', new THREE.Float32BufferAttribute(LIT, 1));
      geo.setIndex(idx);
      const haze = C(sk.horizon).lerp(C(sk.fog), 0.5);
      const mat = new THREE.ShaderMaterial({
        vertexShader: horizonVert, fragmentShader: horizonFrag, side: THREE.DoubleSide, depthWrite: false, fog: false,
        uniforms: { uBase: { value: C(L.base) }, uHaze: { value: haze }, uLit: { value: C(sk.sun) }, uHazeAmt: { value: L.haze }, uSnow: { value: L.snow || 0 }, uBand: { value: L.band || 0 }, uRim: { value: L.rim || 0 } },
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = -9 + li; // far first, nearest last
      mesh.frustumCulled = false;
      g.add(mesh);
    });
    this.holeGroup.add(g);
    this.horizon = g;
  }

  // ---------------------------------------------------------------- sky extras
  _buildClouds() {
    // soft cumulus: each cloud is a cluster of camera-facing puffs drawn from a hand-painted (noise-built) puff texture,
    // flat-bottomed and shaded blue-grey underneath, bright on top. (The old faceted blobs looked like placeholder art.)
    const rnd = this.rng;
    const tex = cloudPuffTexture();
    const light = new THREE.SpriteMaterial({ map: tex, color: '#ffffff', transparent: true, depthWrite: false, fog: false, opacity: 0.95 });
    const shade = new THREE.SpriteMaterial({ map: tex, color: '#b9c6d8', transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
    const f = this.field.bounds;
    const cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2;
    const N = 14, clouds = [];
    for (let i = 0; i < N; i++) {
      const g = new THREE.Group();
      const a = rnd() * Math.PI * 2, r = 800 + rnd() * 2200, big = 0.8 + rnd() * 1.1;
      const n = 6 + Math.floor(rnd() * 5), w = 120 * big;
      for (let k = 0; k < n; k++) {
        const u = k / (n - 1) - 0.5, h = 1 - Math.abs(u) * 1.5; // taller in the middle
        const size = w * (0.9 + rnd() * 0.7) * (0.6 + h * 0.6);
        const top = new THREE.Sprite(light);
        top.scale.set(size, size * 0.7, 1);
        top.position.set(u * w * 3.2 + (rnd() - 0.5) * 30, size * 0.18 + h * w * 0.35, (rnd() - 0.5) * 40);
        const base = new THREE.Sprite(shade);
        base.scale.set(size * 1.05, size * 0.5, 1);
        base.position.set(top.position.x, size * 0.02, top.position.z - 0.5);
        g.add(base, top);
      }
      g.position.set(cx + Math.cos(a) * r, 360 + rnd() * 260, cz + Math.sin(a) * r);
      this.holeGroup.add(g);
      clouds.push({ g, x: g.position.x, s: 0.7 + rnd() * 0.5 });
    }
    this.animated.push((t) => { for (const c of clouds) c.g.position.x = c.x + ((t * 2.2 * c.s) % 900) - 450; });
  }

  _buildNightSky() {
    const rnd = this.rng;
    const N = 2500;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2;
      const y = Math.abs(u) * 0.95 + 0.03;
      const r = Math.sqrt(1 - y * y);
      pos[i * 3] = Math.cos(a) * r * 4000; pos[i * 3 + 1] = y * 4000; pos[i * 3 + 2] = Math.sin(a) * r * 4000;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.9 }));
    stars.frustumCulled = false;
    this.holeGroup.add(stars);
    this.stars = stars;
    const moon = new THREE.Mesh(new THREE.SphereGeometry(90, 24, 16), new THREE.MeshBasicMaterial({ color: '#f4f1e0', fog: false }));
    moon.position.copy(this.sunDir).multiplyScalar(3800);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('#ffffff'), color: '#9fb8ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.setScalar(900);
    glow.position.copy(moon.position);
    this.holeGroup.add(moon, glow);
    this.moon = [moon, glow];
    // fireflies
    const F = 400;
    const fp = new Float32Array(F * 3);
    const seeds = [];
    const f = this.field;
    for (let i = 0; i < F; i++) {
      const pt = f.pointAt(rnd() * f.length);
      const side = rnd() < 0.5 ? -1 : 1;
      const off = f.fwHalf + 5 + rnd() * 50;
      const x = pt.x + pt.nx * side * off, z = pt.z + pt.nz * side * off;
      seeds.push([x, f.height(x, z) + 0.5 + rnd() * 2.5, z, rnd() * 10]);
    }
    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    const flies = new THREE.Points(fgeo, new THREE.PointsMaterial({ color: '#d7ff6a', size: 0.35, map: radialTexture('#ffffff'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flies.frustumCulled = false;
    this.holeGroup.add(flies);
    this.animated.push((t) => {
      for (let i = 0; i < F; i++) {
        const s = seeds[i];
        fp[i * 3] = s[0] + Math.sin(t * 0.5 + s[3]) * 2;
        fp[i * 3 + 1] = s[1] + Math.sin(t * 0.8 + s[3] * 2) * 0.6;
        fp[i * 3 + 2] = s[2] + Math.cos(t * 0.4 + s[3]) * 2;
      }
      fgeo.attributes.position.needsUpdate = true;
      flies.material.opacity = 0.6 + 0.4 * Math.sin(t * 3);
    });
  }

  // ---------------------------------------------------------------- mini golf
  _buildMini(field) {
    const g = this.holeGroup;
    const b = field.bounds;
    const c = field.course.colors;
    const wallCol = field.course.wallColors[field.holeIndex % field.course.wallColors.length];
    // park ground
    const gGeo = new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2);
    const guv = gGeo.attributes.uv;
    for (let i = 0; i < guv.count; i++) guv.setXY(i, guv.getX(i) * 100, guv.getY(i) * 100);
    const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ color: c.ground, map: GRASS_TEX, roughness: 1 }));
    ground.position.set((b.minX + b.maxX) / 2, -0.06, (b.minZ + b.maxZ) / 2);
    ground.receiveShadow = true;
    g.add(ground);
    // carpet
    const res = this.quality === 'low' ? 0.2 : 0.12;
    const carpet = C(c.carpet), carpet2 = C(c.carpet2), gnd = C('#d9d2c0');
    const geo = this._gridMesh(field, b.minX, b.maxX, b.minZ, b.maxZ, res, (x, z, h, ny, out) => {
      if (field.regionSD(x, z) > 0.02) { out.copy(gnd); return; }
      const st = (Math.floor((z + 100) / 0.8) & 1) ? carpet : carpet2;
      out.copy(st);
      const gd = Math.hypot(x - field.greenC.x, z - field.greenC.z);
      if (gd < field.greenR) out.lerp(C(c.green), 0.6);
    });
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    mesh.receiveShadow = true;
    g.add(mesh);
    // tee mat
    const tee = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.02, 0.9), new THREE.MeshStandardMaterial({ color: '#1d5f34' }));
    tee.position.set(field.tee.x, field.tee.y + 0.01, field.tee.z);
    g.add(tee);
    // walls via marching squares
    const segs = marchingSquares((x, z) => field.regionSD(x, z), b, 0.07);
    const N = segs.length;
    const wallMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: wallCol, roughness: 0.5 }), N);
    const capMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }), N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    segs.forEach(([x0, z0, x1, z1], i) => {
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const e = 0.02;
      let gx = field.regionSD(mx + e, mz) - field.regionSD(mx - e, mz), gz = field.regionSD(mx, mz + e) - field.regionSD(mx, mz - e);
      const gl = Math.hypot(gx, gz) || 1; gx /= gl; gz /= gl;
      const len = Math.hypot(x1 - x0, z1 - z0) + 0.04;
      const ang = Math.atan2(-(z1 - z0), x1 - x0);
      q.setFromAxisAngle(up, ang);
      const h = field.height(mx, mz);
      m4.compose(new THREE.Vector3(mx + gx * 0.08, h + 0.12, mz + gz * 0.08), q, new THREE.Vector3(len, 0.3, 0.16));
      wallMesh.setMatrixAt(i, m4);
      m4.compose(new THREE.Vector3(mx + gx * 0.08, h + 0.285, mz + gz * 0.08), q, new THREE.Vector3(len, 0.04, 0.2));
      capMesh.setMatrixAt(i, m4);
    });
    wallMesh.castShadow = true; wallMesh.receiveShadow = true; capMesh.castShadow = true;
    g.add(wallMesh, capMesh);
    this._buildObstacles(field, wallCol);
    // surrounding park decoration
    const rnd = this.rng;
    const trees = [];
    const types = ['oak', 'birch', 'bush', 'bush', 'pine'];
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 8 + rnd() * 50;
      const cx = (b.minX + b.maxX) / 2 + Math.cos(a) * (r + (b.maxX - b.minX) / 2);
      const cz = (b.minZ + b.maxZ) / 2 + Math.sin(a) * (r + (b.maxZ - b.minZ) / 2);
      trees.push({ x: cx, z: cz, y: 0, type: types[Math.floor(rnd() * types.length)], s: 0.6 + rnd() * 0.5, rot: rnd() * 6 });
    }
    this._buildTrees(trees);
    // flower beds: painted blossoms in clumps around the course (not single dots scattered at random)
    const FN = 520;
    const fl = new THREE.InstancedMesh(crossedCardGeo(0.42), new THREE.MeshLambertMaterial({ map: flowerTexture(), alphaTest: 0.5 }), FN);
    const col = new THREE.Color(), pos = new THREE.Vector3(), q4 = new THREE.Quaternion(), sc = new THREE.Vector3(), eu = new THREE.Euler();
    const palette = ['#ff4d6d', '#ffd23f', '#ffffff', '#a86bff', '#ff8a3d'];
    const inside = (x, z) => x > b.minX - 0.5 && x < b.maxX + 0.5 && z > b.minZ - 0.5 && z < b.maxZ + 0.5;
    let n = 0;
    for (let c = 0; c < 600 && n < FN; c++) {
      const cx = b.minX - 14 + rnd() * (b.maxX - b.minX + 28), cz = b.minZ - 14 + rnd() * (b.maxZ - b.minZ + 28);
      if (inside(cx, cz)) continue;
      const base = palette[Math.floor(rnd() * palette.length)], alt = palette[Math.floor(rnd() * palette.length)];
      const cnt = 6 + Math.floor(rnd() * 6), rad = 0.6 + rnd() * 1.1;
      for (let k = 0; k < cnt && n < FN; k++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * rad, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (inside(x, z)) continue;
        const sz = 0.75 + rnd() * 0.6;
        pos.set(x, 0, z); q4.setFromEuler(eu.set(0, rnd() * 3.14, 0)); sc.set(sz, sz * (0.9 + rnd() * 0.4), sz);
        fl.setMatrixAt(n, m4.compose(pos, q4, sc));
        fl.setColorAt(n, col.set(rnd() < 0.8 ? base : alt));
        n++;
      }
    }
    fl.count = n;
    fl.frustumCulled = false;
    g.add(fl);
  }

  _buildObstacles(field, wallCol) {
    const g = this.holeGroup;
    this.obstacleMeshes = [];
    for (const o of field.obstacles) {
      let obj;
      switch (o.type) {
        case 'bumper': {
          obj = new THREE.Group();
          const body = new THREE.Mesh(new THREE.CylinderGeometry(o.r, o.r * 1.05, 0.32, 24), new THREE.MeshStandardMaterial({ color: '#ff3d6e', roughness: 0.3 }));
          body.position.y = 0.16;
          const ring = new THREE.Mesh(new THREE.TorusGeometry(o.r * 0.8, 0.05, 8, 24), new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#ffd23f', emissiveIntensity: 1 }));
          ring.rotation.x = Math.PI / 2; ring.position.y = 0.33;
          const skirt = new THREE.Mesh(new THREE.CylinderGeometry(o.r * 1.12, o.r * 1.14, 0.07, 24), new THREE.MeshStandardMaterial({ color: '#8c1a3c', roughness: 0.5 }));
          skirt.position.y = 0.035;
          const dome = new THREE.Mesh(new THREE.SphereGeometry(o.r * 0.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f2f3f8', roughness: 0.25, metalness: 0.15 }));
          dome.position.y = 0.32;
          obj.add(body, ring, skirt, dome);
          obj.position.set(o.x, field.height(o.x, o.z), o.z);
          obj.userData = { o, pulse: 0, ring };
          this.bumperMeshes.push(obj);
          break;
        }
        case 'spinner': {
          obj = new THREE.Group();
          const hz = hazardTexture(); hz.repeat.set(Math.max(1, o.len / 0.9), 1);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(o.len, 0.22, 0.18), new THREE.MeshStandardMaterial({ map: hz, roughness: 0.4 }));
          bar.position.y = 0.15;
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.45, 16), new THREE.MeshStandardMaterial({ color: '#333a4a', metalness: 0.5 }));
          hub.position.y = 0.22;
          for (const s of [-1, 1]) {
            const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 0.2), new THREE.MeshStandardMaterial({ color: '#ff3d6e' }));
            cap.position.set(s * o.len / 2, 0.15, 0); obj.add(cap);
          }
          obj.add(bar, hub);
          obj.position.set(o.x, field.height(o.x, o.z), o.z);
          obj.userData = { o, update: (t) => { obj.rotation.y = -o.speed * t; } };
          break;
        }
        case 'mover': {
          const mt = moverTextures();
          const rubber = new THREE.MeshStandardMaterial({ color: '#23262d', roughness: 0.9 });
          const sideM = new THREE.MeshStandardMaterial({ map: mt.side, roughness: 0.35 }), topM = new THREE.MeshStandardMaterial({ map: mt.top, roughness: 0.35 });
          // (the long axis is x, so the x faces are the rubber bumper ends)
          obj = new THREE.Mesh(new THREE.BoxGeometry(o.w, 0.35, o.d), [rubber, rubber, topM, rubber, sideM, sideM]);
          const by = field.height(o.x, o.z) + 0.175;
          obj.userData = { o, update: (t) => { const off = Math.sin(o.speed * t + (o.phase || 0)) * o.amp; obj.position.set(o.x + o.axis[0] * off, by, o.z + o.axis[1] * off); } };
          break;
        }
        case 'windmill': {
          obj = new THREE.Group();
          const wall = new THREE.MeshStandardMaterial({ map: windmillWallTexture({ brick: true }), roughness: 0.88 });
          const plaster = new THREE.MeshStandardMaterial({ map: windmillWallTexture({ brick: false, windows: true }), roughness: 0.88 });
          const plain = new THREE.MeshStandardMaterial({ map: windmillWallTexture({ brick: false }), roughness: 0.88 });
          const roofM = new THREE.MeshStandardMaterial({ color: wallCol, roughness: 0.55 });
          const red = new THREE.MeshStandardMaterial({ color: '#b8332b', roughness: 0.6 });
          const wood = new THREE.MeshStandardMaterial({ color: '#6b4a2c', roughness: 0.8 });
          for (const s of [-1, 1]) {
            const blk = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.4, 1.6), wall);
            blk.position.set(s * 1.3, 0.7, 0); obj.add(blk);
          }
          const lintel = new THREE.Mesh(new THREE.BoxGeometry(4.3, 1.4, 1.6), plaster); lintel.position.y = 2.1; obj.add(lintel);
          // painted trim round the tunnel mouth, front and back
          for (const zz of [-0.83, 0.83]) {
            for (const sx of [-0.49, 0.49]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.4, 0.07), red); p.position.set(sx, 0.7, zz); obj.add(p); }
            const lt = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.09, 0.07), red); lt.position.set(0, 1.38, zz); obj.add(lt);
          }
          const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.08, 16), wood); gallery.position.y = 2.84; obj.add(gallery);
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 1.2, 16), plain); tower.position.y = 3.46; obj.add(tower);
          const eave = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.08, 16), roofM); eave.position.y = 4.1; obj.add(eave);
          const roof = new THREE.Mesh(new THREE.ConeGeometry(1.45, 1.25, 16), roofM); roof.position.y = 4.78; obj.add(roof);
          const fin = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), red); fin.position.y = 5.45; obj.add(fin);
          // sails: a wooden spar and lattice, with cloth between the rails (the arm that's down is the gate)
          const hub = new THREE.Group(); hub.position.set(0, 2.0, -0.92);
          hub.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.22, 14).rotateX(Math.PI / 2), wood));
          const nose = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.3, 12).rotateX(-Math.PI / 2), red); nose.position.z = -0.22; hub.add(nose);
          for (let i = 0; i < 4; i++) {
            const arm = new THREE.Group(); arm.rotation.z = (i * Math.PI) / 2;
            const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.62, 0.02), new THREE.MeshStandardMaterial({ color: i % 2 ? '#fbfbf6' : '#e94b4b', roughness: 0.9 }));
            cloth.position.set(0, -1.02, 0.015);
            const spar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.9, 0.05), wood); spar.position.y = -1.0;
            arm.add(cloth, spar);
            for (const sx of [-0.2, 0.2]) { const rl = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.8, 0.045), wood); rl.position.set(sx, -1.0, 0); arm.add(rl); }
            for (let k = 0; k < 7; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.045), wood); sl.position.set(0, -0.25 - k * 0.25, 0.01); arm.add(sl); }
            hub.add(arm);
          }
          obj.add(hub);
          obj.position.set(o.x, field.height(o.x, o.z), o.z);
          obj.userData = { o, update: (t) => { hub.rotation.z = o.speed * t; } };
          break;
        }
        case 'portal': {
          obj = new THREE.Group();
          for (const [p, col] of [[o.a, '#ff8a1f'], [o.b, '#3fa9ff']]) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(o.r, 0.07, 10, 32), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.5 }));
            ring.rotation.x = Math.PI / 2; ring.position.set(p[0], field.height(p[0], p[1]) + 0.05, p[1]);
            const disc = new THREE.Mesh(new THREE.CircleGeometry(o.r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: swirlTexture(col), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
            disc.position.set(p[0], field.height(p[0], p[1]) + 0.02, p[1]);
            obj.add(ring, disc);
            this.animated.push((t) => { disc.rotation.y = t * 3; });
          }
          break;
        }
        default: continue;
      }
      obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      g.add(obj);
      this.obstacleMeshes.push(obj);
    }
  }

  pulseBumperNear(x, z) {
    for (const b of this.bumperMeshes) {
      const o = b.userData.o;
      if (Math.hypot(x - o.x, z - o.z) < o.r + 0.5) b.userData.pulse = 1;
    }
  }

  setFocus(x, y, z) {
    this.focus.set(x, y, z);
  }

  update(dt, camera, obsTime) {
    this.time += dt;
    swayUniforms.uTime.value = this.time;
    this.skyMat.uniforms.uTime.value = this.time;
    this.sky.position.copy(camera.position);
    if (this.horizon) this.horizon.position.copy(camera.position);
    if (this.stars) this.stars.position.copy(camera.position);
    if (this.moon) { for (const m of this.moon) m.position.copy(this.sunDir).multiplyScalar(3800).add(camera.position); }
    // shadow camera follows focus
    const f = this.focus;
    const sd = this.sunDir || new THREE.Vector3(0.4, 0.6, 0.3);
    const snap = 2;
    const fx = Math.round(f.x / snap) * snap, fz = Math.round(f.z / snap) * snap;
    this.sun.position.set(fx + sd.x * 250, f.y + sd.y * 250, fz + sd.z * 250);
    this.sun.target.position.set(fx, f.y, fz);
    if (this.waterMats) for (const m of this.waterMats) m.uniforms.uTime.value = this.time;
    for (const a of this.animated) a(this.time);
    if (this.obstacleMeshes) for (const o of this.obstacleMeshes) o.userData.update?.(obsTime);
    for (const b of this.bumperMeshes) {
      const u = b.userData;
      if (u.pulse > 0) { u.pulse = Math.max(0, u.pulse - dt * 4); const s = 1 + u.pulse * 0.25; b.scale.set(s, 1, s); u.ring.material.emissiveIntensity = 1 + u.pulse * 4; }
    }
    if (this.field && this.field.kind === 'mini') {
      // windmill gate sanity (visual matches physics via shared formula)
      void windmillGateClosed;
    }
  }
}

// ------------------------------------------------------------------ misc helpers
const radCache = {};
export function radialTexture(color) {
  if (radCache[color]) return radCache[color];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, color); gr.addColorStop(0.25, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  radCache[color] = t;
  return t;
}

function swirlTexture(color) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, color); gr.addColorStop(1, '#10061f');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 4;
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let i = 0; i < 60; i++) {
      const a = k * Math.PI / 2 + i * 0.08, r = i;
      g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function marchingSquares(f, b, res) {
  const nx = Math.ceil((b.maxX - b.minX) / res), nz = Math.ceil((b.maxZ - b.minZ) / res);
  const vals = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) vals[j * (nx + 1) + i] = f(b.minX + i * res, b.minZ + j * res);
  const segs = [];
  const interp = (x0, z0, v0, x1, z1, v1) => { const t = v0 / (v0 - v1); return [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x0 = b.minX + i * res, z0 = b.minZ + j * res, x1 = x0 + res, z1 = z0 + res;
    const a = vals[j * (nx + 1) + i], bb = vals[j * (nx + 1) + i + 1], c = vals[(j + 1) * (nx + 1) + i + 1], d = vals[(j + 1) * (nx + 1) + i];
    const pts = [];
    if ((a < 0) !== (bb < 0)) pts.push(interp(x0, z0, a, x1, z0, bb));
    if ((bb < 0) !== (c < 0)) pts.push(interp(x1, z0, bb, x1, z1, c));
    if ((c < 0) !== (d < 0)) pts.push(interp(x1, z1, c, x0, z1, d));
    if ((d < 0) !== (a < 0)) pts.push(interp(x0, z1, d, x0, z0, a));
    if (pts.length >= 2) segs.push([...pts[0], ...pts[1]]);
    if (pts.length === 4) segs.push([...pts[2], ...pts[3]]);
  }
  return segs;
}

export { CUP_R };

let _puff = null;
/** A soft cumulus puff: lots of overlapping radial blobs, brighter on top, falling off to nothing at the edge. */
function cloudPuffTexture() {
  if (_puff) return _puff;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  let seed = 7;
  const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 38; i++) {
    const a = R() * Math.PI * 2, d = Math.pow(R(), 0.8) * 58;
    const px = 128 + Math.cos(a) * d, py = 132 + Math.sin(a) * d * 0.7, r = 26 + R() * 36;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    const lit = 0.55 + 0.45 * (1 - py / 256);
    g.addColorStop(0, `rgba(255,255,255,${0.5 * lit})`);
    g.addColorStop(0.55, `rgba(250,252,255,${0.22 * lit})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
  }
  // fade the rim so the sprite edge is never visible
  x.globalCompositeOperation = 'destination-in';
  const m = x.createRadialGradient(128, 128, 20, 128, 128, 126);
  m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.8, 'rgba(0,0,0,0.6)'); m.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = m; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return (_puff = t);
}

/** Two vertical cards crossed at 90 degrees (so a blossom reads from any side), base at y=0. */
function crossedCardGeo(w) {
  const h = w, x = w / 2;
  const pos = [-x, 0, 0, x, 0, 0, x, h, 0, -x, h, 0, 0, 0, -x, 0, 0, x, 0, h, x, 0, h, -x];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); // light from above, like grass
  g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 4, 6, 5, 4, 7, 6]); // each card drawn from both sides with the same (upward) normals, so the back isn't lit like a back-face
  return g;
}

let _flower = null;
/** A little wildflower: green stem + leaves, then a many-petalled head. The head is painted white/grey so instance colour tints it. */
function flowerTexture() {
  if (_flower) return _flower;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  // near-invisible white fill so transparent texels carry white (not black) colour: no dark halo when the texture is mip-mapped
  x.fillStyle = 'rgba(255,255,255,0.012)'; x.fillRect(0, 0, 64, 64);
  // stem and leaves (green is kept dim so a pink/purple tint turns it into a shadowy stalk, which is fine)
  x.strokeStyle = '#ffffff'; x.lineWidth = 3; x.lineCap = 'round';
  x.beginPath(); x.moveTo(32, 64); x.quadraticCurveTo(30, 48, 32, 30); x.stroke();
  x.fillStyle = '#9aa88a';
  x.beginPath(); x.ellipse(24, 52, 7, 3, -0.6, 0, 7); x.fill();
  x.beginPath(); x.ellipse(40, 46, 7, 3, 0.6, 0, 7); x.fill();
  // petals
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    x.fillStyle = i % 2 ? '#ffffff' : '#f1f1f1';
    x.beginPath(); x.ellipse(32 + Math.cos(a) * 9, 22 + Math.sin(a) * 9, 7.5, 4.5, a, 0, 7); x.fill();
  }
  x.fillStyle = '#f0dc8a'; x.beginPath(); x.arc(32, 22, 4.6, 0, 7); x.fill();
  x.fillStyle = '#d9b84a'; x.beginPath(); x.arc(32.5, 22.5, 2.2, 0, 7); x.fill();
  _flower = new THREE.CanvasTexture(c);
  _flower.colorSpace = THREE.SRGBColorSpace;
  _flower.anisotropy = 4;
  return _flower;
}

const _cloth = {};
function flagClothTexture(col, mini) {
  const key = col + mini;
  if (_cloth[key]) return _cloth[key];
  const w = 256, h = 160;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = col; x.fillRect(0, 0, w, h);
  // woven grain
  x.globalAlpha = 0.07;
  for (let i = 0; i < h; i += 2) { x.fillStyle = i % 4 ? '#000' : '#fff'; x.fillRect(0, i, w, 1); }
  for (let i = 0; i < w; i += 3) { x.fillStyle = i % 6 ? '#000' : '#fff'; x.fillRect(i, 0, 1, h); }
  x.globalAlpha = 1;
  // soft shading toward the free edge
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.16)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  // hem + stitching along the pole edge, and a thin one on the outer edge
  x.fillStyle = 'rgba(0,0,0,0.16)'; x.fillRect(0, 0, 16, h);
  x.strokeStyle = 'rgba(255,255,255,0.75)'; x.lineWidth = 2; x.setLineDash([7, 5]);
  x.beginPath(); x.moveTo(15, 4); x.lineTo(15, h - 4); x.stroke();
  x.beginPath(); x.moveTo(w - 6, 4); x.lineTo(w - 6, h - 4); x.stroke();
  x.setLineDash([]);
  if (!mini) { // number disc
    x.fillStyle = 'rgba(255,255,255,0.92)'; x.beginPath(); x.arc(w * 0.52, h / 2, 40, 0, 7); x.fill();
    x.fillStyle = col; x.strokeStyle = col; x.lineWidth = 4; x.lineCap = 'round';
    const fx = w * 0.52 - 11, fy = h / 2;
    x.beginPath(); x.moveTo(fx, fy - 22); x.lineTo(fx, fy + 22); x.stroke();      // tiny pin-flag emblem
    x.beginPath(); x.moveTo(fx + 2, fy - 22); x.lineTo(fx + 28, fy - 11); x.lineTo(fx + 2, fy); x.closePath(); x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (_cloth[key] = t);
}
