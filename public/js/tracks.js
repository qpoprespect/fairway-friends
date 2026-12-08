// Tyre tracks: every wheel of a moving cart presses a tread-patterned ribbon into the ground.
// They show up strongest on the green (crushed, dark bent-grass ruts), medium on fairway/fringe, faint in the rough,
// as deep tan ruts in sand and dirt, and not at all on water. One shared ring-buffer mesh holds them all, so even a whole
// round of carts is a single draw call; the oldest marks are simply overwritten once the buffer is full.
import * as THREE from 'three';

const MAX_QUADS = 7000;
const STEP = 0.38;      // metres between stamps
const HALF_W = 0.092;   // half the tyre width
const LIFT = 0.035;     // sits just above the turf so it never z-fights
const TEX_LEN = 0.3;    // metres of ground per repeat of the tread pattern

// what a tyre leaves on each surface: colour (hex) and how dark/opaque it is
const SURF = {
  green: ['#10300f', 0.62],
  fringe: ['#183a14', 0.46],
  tee: ['#1b3d16', 0.4],
  fairway: ['#1c4216', 0.36],
  rough: ['#1e3d16', 0.24],
  deep: ['#1e3a15', 0.18],
  ob: ['#1e3a15', 0.16],
  waste: ['#5a4426', 0.4],
  sand: ['#7a5f35', 0.55],
  beach: ['#8a6f45', 0.5],
};

let TREAD = null;
function treadTexture() {
  if (TREAD) return TREAD;
  const W = 32, H = 64, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  // a flattened band across the whole tyre, softer at the very edges...
  const edge = g.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, 'rgba(255,255,255,0)'); edge.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  edge.addColorStop(0.88, 'rgba(255,255,255,0.55)'); edge.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = edge; g.fillRect(0, 0, W, H);
  // ...with the tread blocks pressed in harder: a herringbone of chevrons
  g.strokeStyle = 'rgba(255,255,255,1)'; g.lineWidth = 3.4; g.lineCap = 'butt';
  for (let y = -8; y < H + 8; y += 16) {
    g.beginPath(); g.moveTo(4, y + 10); g.lineTo(W / 2, y + 2); g.lineTo(W - 4, y + 10); g.stroke();
  }
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke(); // centre rib
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
  return (TREAD = t);
}

export class Tracks {
  constructor(scene, field) {
    this.field = field;
    const N = MAX_QUADS;
    this.pos = new Float32Array(N * 4 * 3);
    this.nor = new Float32Array(N * 4 * 3);
    this.col = new Float32Array(N * 4 * 4);
    this.uv = new Float32Array(N * 4 * 2);
    const idx = new Uint32Array(N * 6);
    for (let q = 0; q < N; q++) { const v = q * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], q * 6); }
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aNor = new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aUv = new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos); geo.setAttribute('normal', this.aNor);
    geo.setAttribute('color', this.aCol); geo.setAttribute('uv', this.aUv);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, map: treadTexture(), transparent: true, depthWrite: false, roughness: 1, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.head = 0;       // next quad to write
    this.count = 0;      // quads in use
    this.trail = new Map(); // wheel key -> { x, z, ax, az, ay, bx, bz, by, v }
    this._dirty = [];
  }

  /** Put one wheel's ground contact at (x, z) this frame. `key` identifies the wheel; `on` false breaks the trail (airborne, tipped...). */
  stamp(key, x, z, on = true) {
    const tr = this.trail.get(key);
    if (!on) { if (tr) this.trail.delete(key); return; }
    const f = this.field;
    if (!tr) { this.trail.set(key, { x, z, edge: null, v: 0 }); return; }
    const dx = x - tr.x, dz = z - tr.z, d = Math.hypot(dx, dz);
    if (d < STEP) return;
    if (d > 3) { this.trail.set(key, { x, z, edge: null, v: 0 }); return; } // teleported: start a new trail
    const surf = f.surface(x, z);
    const spec = SURF[surf];
    const nx = -dz / d, nz = dx / d; // sideways, in the ground plane
    const L = { x: x + nx * HALF_W, z: z + nz * HALF_W }, R = { x: x - nx * HALF_W, z: z - nz * HALF_W };
    L.y = f.height(L.x, L.z) + LIFT; R.y = f.height(R.x, R.z) + LIFT;
    const edge = { Lx: L.x, Ly: L.y, Lz: L.z, Rx: R.x, Ry: R.y, Rz: R.z };
    if (spec && tr.edge) this._quad(tr.edge, edge, tr.v, tr.v + d / TEX_LEN, spec, x, z);
    else if (spec && !tr.edge) {
      // first segment: start the strip at the previous point
      const px = tr.x, pz = tr.z;
      const A = { Lx: px + nx * HALF_W, Lz: pz + nz * HALF_W, Rx: px - nx * HALF_W, Rz: pz - nz * HALF_W };
      A.Ly = f.height(A.Lx, A.Lz) + LIFT; A.Ry = f.height(A.Rx, A.Rz) + LIFT;
      this._quad(A, edge, 0, d / TEX_LEN, spec, x, z);
    }
    tr.v = (tr.v + d / TEX_LEN) % 1000;
    tr.x = x; tr.z = z; tr.edge = spec ? edge : null;
  }

  _quad(a, b, v0, v1, spec, cx, cz) {
    const q = this.head, p = q * 12, c = q * 16, u = q * 8;
    const P = this.pos, N = this.nor, C = this.col, U = this.uv;
    // vertex order: a.L, a.R, b.L, b.R
    const pts = [[a.Lx, a.Ly, a.Lz], [a.Rx, a.Ry, a.Rz], [b.Lx, b.Ly, b.Lz], [b.Rx, b.Ry, b.Rz]];
    const nrm = this.field.normal(cx, cz);
    const col = new THREE.Color(spec[0]);
    for (let i = 0; i < 4; i++) {
      P[p + i * 3] = pts[i][0]; P[p + i * 3 + 1] = pts[i][1]; P[p + i * 3 + 2] = pts[i][2];
      N[p + i * 3] = nrm.x; N[p + i * 3 + 1] = nrm.y; N[p + i * 3 + 2] = nrm.z;
      C[c + i * 4] = col.r; C[c + i * 4 + 1] = col.g; C[c + i * 4 + 2] = col.b; C[c + i * 4 + 3] = spec[1];
    }
    const uvs = [0, v0, 1, v0, 0, v1, 1, v1];
    for (let i = 0; i < 8; i++) U[u + i] = uvs[i];
    this.head = (this.head + 1) % MAX_QUADS;
    this.count = Math.min(MAX_QUADS, this.count + 1);
    this._dirty.push(q);
  }

  /** Upload what changed this frame. Call once per frame after all the stamps. */
  flush() {
    if (!this._dirty.length) return;
    // group the dirty quads into contiguous runs so each upload is small
    const ds = this._dirty.sort((m, n) => m - n);
    let s = ds[0], e = ds[0];
    const push = () => {
      this.aPos.addUpdateRange(s * 12, (e - s + 1) * 12); this.aNor.addUpdateRange(s * 12, (e - s + 1) * 12);
      this.aCol.addUpdateRange(s * 16, (e - s + 1) * 16); this.aUv.addUpdateRange(s * 8, (e - s + 1) * 8);
    };
    for (let i = 1; i < ds.length; i++) { if (ds[i] === e + 1) e = ds[i]; else { push(); s = e = ds[i]; } }
    push();
    this.aPos.needsUpdate = this.aNor.needsUpdate = this.aCol.needsUpdate = this.aUv.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    this._dirty.length = 0;
  }

  clear() {
    this.head = 0; this.count = 0; this.trail.clear(); this._dirty.length = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose(); this.mesh.material.dispose();
  }
}
