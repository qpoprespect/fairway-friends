// HoleField: the analytic description of a hole's world — height, surface type, trees, mini-golf walls.
// Used both for rendering (terrain mesh) and physics (ball simulation), so they always agree.
import { Noise2D, mulberry32, hashString, clamp, lerp, smoothstep } from './noise.js';
import { COURSE_MAP } from './courses.js';

const DEG = Math.PI / 180;

function ellipseVal(x, z, e) {
  // e = [cx, cz, rx, rz, rotDeg]
  const dx = x - e[0], dz = z - e[1];
  const r = (e[4] || 0) * DEG;
  const c = Math.cos(r), s = Math.sin(r);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return (lx * lx) / (e[2] * e[2]) + (lz * lz) / (e[3] * e[3]);
}

function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const wx = px - ax, wz = pz - az;
  const L2 = vx * vx + vz * vz;
  let t = L2 > 0 ? (wx * vx + wz * vz) / L2 : 0;
  t = clamp(t, 0, 1);
  const dx = px - (ax + vx * t), dz = pz - (az + vz * t);
  return { d: Math.sqrt(dx * dx + dz * dz), t };
}

function boxSD(px, pz, cx, cz, hw, hd, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const dx = px - cx, dz = pz - cz;
  const lx = Math.abs(dx * c + dz * s) - hw;
  const lz = Math.abs(-dx * s + dz * c) - hd;
  const ox = Math.max(lx, 0), oz = Math.max(lz, 0);
  return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(lx, lz), 0);
}

export const TREE_SHAPES = {
  palm: { trunkR: 0.28, trunkH: 7.5, canopyY: 7.6, canopyR: 3.0, damp: 2.5 },
  pine: { trunkR: 0.32, trunkH: 2.5, canopyY: 5.0, canopyR: 2.6, damp: 5 },
  oak: { trunkR: 0.45, trunkH: 3.2, canopyY: 6.0, canopyR: 4.2, damp: 4.5 },
  birch: { trunkR: 0.22, trunkH: 3.5, canopyY: 5.8, canopyR: 2.4, damp: 3.5 },
  cactus: { trunkR: 0.4, trunkH: 4.2, canopyY: 0, canopyR: 0, damp: 0 },
  bush: { trunkR: 0, trunkH: 0, canopyY: 0.5, canopyR: 1.1, damp: 7 },
  shrub: { trunkR: 0, trunkH: 0, canopyY: 0.35, canopyR: 0.8, damp: 6 },
  lamp: { trunkR: 0.14, trunkH: 5.5, canopyY: 0, canopyR: 0, damp: 0 },
};

export class HoleField {
  constructor(courseId, holeIndex) {
    const course = COURSE_MAP[courseId];
    if (!course) throw new Error('Unknown course ' + courseId);
    this.course = course;
    this.courseId = courseId;
    this.holeIndex = holeIndex;
    this.hole = course.holes[holeIndex];
    this.kind = course.kind;
    this.style = course.style;
    this.seed = (course.seed * 131 + holeIndex * 7919) >>> 0;
    this.noise = new Noise2D(course.seed);
    this.noise2 = new Noise2D(this.seed ^ 0x5bd1e995);
    this.waterLevel = course.waterLevel;
    const h = this.hole;
    this.path = h.path;
    this.par = h.par;

    // Path segments
    this.segs = [];
    let acc = 0;
    for (let i = 0; i < h.path.length - 1; i++) {
      const [ax, az] = h.path[i], [bx, bz] = h.path[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      this.segs.push({ ax, az, bx, bz, len, s0: acc });
      acc += len;
    }
    this.length = acc;
    this.tee = { x: h.path[0][0], z: h.path[0][1] };

    if (this.kind === 'mini') this._initMini();
    else this._initGolf();

    this.pin.y = this.height(this.pin.x, this.pin.z);
    this.tee.y = this.height(this.tee.x, this.tee.z);
  }

  // ------------------------------------------------------------------ golf
  _initGolf() {
    const h = this.hole;
    const last = h.path[h.path.length - 1];
    this.greenC = { x: last[0], z: last[1] };
    this.greenE = [last[0], last[1], h.green[0], h.green[1], h.greenRot || 0];
    this.pin = { x: last[0] + (h.pin ? h.pin[0] : 0), z: last[1] + (h.pin ? h.pin[1] : 0) };
    this.fwHalf = (h.fw || 0) / 2;
    this.edge = h.fw ? this.fwHalf + 24 : 30;
    this.obMargin = 80;
    this.teeElev = 4 + (h.teeH || 0);
    this.greenElev = 4 + (h.greenH || 0);
    const r = mulberry32(this.seed);
    this.tilt = h.tilt || [(r() - 0.5) * 0.05, (r() - 0.5) * 0.05];
    // green contours (own random stream so the rest of the hole is unchanged):
    // a steeper overall tilt, a ridge/tier across the green and rolling swales
    {
      const gr = mulberry32(this.seed ^ 0x6e3e51);
      const a = gr() * Math.PI * 2, m = 0.012 + gr() * 0.014;
      this.tilt = [this.tilt[0] * 0.4 + Math.cos(a) * m, this.tilt[1] * 0.4 + Math.sin(a) * m];
      const ta = gr() * Math.PI * 2;
      const size = Math.max(h.green[0], h.green[1]);
      this.tier = gr() < 0.65 ? { dx: Math.cos(ta), dz: Math.sin(ta), off: (gr() - 0.5) * size * 0.8, amp: (gr() < 0.5 ? -1 : 1) * (0.14 + gr() * 0.14), w: 3.2 + gr() * 1.5 } : null;
      this.swale = 0.1 + gr() * 0.12;
    }
    this.bunkers = h.bunkers || [];
    this.waters = h.water || [];
    this.hills = h.hills || [];
    // Each pond gets its own water level, just below the surrounding terrain (so elevated holes get ponds, not craters).
    this.ponds = [];
    const levels = this.waters.map((w) => {
      let mn = Infinity;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, r = (w[4] || 0) * DEG;
        const lx = Math.cos(a) * w[2] * 1.05, lz = Math.sin(a) * w[3] * 1.05;
        const x = w[0] + lx * Math.cos(r) + lz * Math.sin(r), z = w[1] - lx * Math.sin(r) + lz * Math.cos(r);
        mn = Math.min(mn, this.height(x, z));
      }
      return mn - 0.45;
    });
    this.ponds = this.waters.map((w, i) => ({ e: w, level: this.style === 'island' ? Math.max(this.waterLevel, Math.min(levels[i], this.waterLevel + 0.01)) : levels[i] }));
    // world bounds
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of h.path) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const m = this.edge + this.obMargin + 50;
    this.bounds = { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m };
    this.playBounds = { minX: minX - this.edge - this.obMargin, maxX: maxX + this.edge + this.obMargin, minZ: minZ - 60, maxZ: maxZ + this.edge + this.obMargin };
    this._genTrees();
  }

  pathInfo(x, z) {
    let best = Infinity, bs = 0;
    for (const sg of this.segs) {
      const { d, t } = segDist(x, z, sg.ax, sg.az, sg.bx, sg.bz);
      if (d < best) { best = d; bs = sg.s0 + t * sg.len; }
    }
    return { d: best, s: bs };
  }

  height(x, z) {
    if (this.kind === 'mini') return this._miniHeight(x, z);
    const n = this.noise;
    const pi = this.pathInfo(x, z);
    const t = clamp(pi.s / this.length, 0, 1);
    let h = lerp(this.teeElev, this.greenElev, smoothstep(0.03, 0.97, t));
    h += n.fbm(x / 120, z / 120, 3) * 2.4 + n.noise(x / 38 + 7.3, z / 38 - 2.1) * 0.45;
    for (const hl of this.hills) {
      const dx = x - hl[0], dz = z - hl[1];
      h += hl[3] * Math.exp(-(dx * dx + dz * dz) / (hl[2] * hl[2]));
    }
    // Outer terrain per style
    const e = this.edge;
    const w = smoothstep(e + 4, e + 110, pi.d);
    if (w > 0) {
      switch (this.style) {
        case 'island': {
          const target = -7 + n.fbm(x / 90, z / 90, 2) * 2.5;
          h = lerp(h, target, w);
          break;
        }
        case 'mountain': {
          const w2 = smoothstep(e + 20, e + 320, pi.d);
          h += w * (n.fbm(x / 70, z / 70, 3) * 6 + 4) + w2 * w2 * (n.ridged(x / 340, z / 340, 5) * 260 + 20);
          break;
        }
        case 'desert': {
          h += w * (n.fbm(x / 55, z / 55, 3) * 4.5 + 2.5);
          const w2 = smoothstep(e + 40, e + 220, pi.d);
          const m = n.fbm(x / 420 + 3.1, z / 420 - 1.7, 2);
          h += w2 * (smoothstep(0.08, 0.16, m) * (70 + n.noise(x / 50, z / 50) * 6) + smoothstep(-0.35, 0.5, m) * 10);
          break;
        }
        default: {
          const w2 = smoothstep(e + 30, e + 400, pi.d);
          h += w * (n.fbm(x / 150, z / 150, 3) * 14 + 6) + w2 * (n.fbm(x / 500, z / 500, 3) * 60 + 25);
        }
      }
    }
    for (const p of this.ponds) {
      const ev = ellipseVal(x, z, p.e);
      if (ev < 1.9) h = lerp(h, p.level - 2.0, 1 - smoothstep(0.55, 1.55, ev));
    }
    // Green
    const ge = ellipseVal(x, z, this.greenE);
    if (ge < 2.2) {
      const gp = this.greenSurface(x, z);
      h = lerp(h, gp, 1 - smoothstep(1.05, 2.0, ge));
    }
    for (const b of this.bunkers) {
      const ev = ellipseVal(x, z, b);
      if (ev < 1.2) h -= 0.85 * (1 - smoothstep(0.5, 1.05, ev));
    }
    // Tee box
    const dtx = x - this.tee.x, dtz = z - this.tee.z;
    const dt = Math.sqrt(dtx * dtx + dtz * dtz);
    if (dt < 12) h = lerp(h, this.teeElev + 0.45, 1 - smoothstep(5, 11, dt));
    return h;
  }

  // Putting surface: tilt + tier + swales. Within ~1.5 m of the cup the contours fade into the
  // plain tilt so the hole sits on a fair, puttable slope.
  greenSurface(x, z) {
    const plane = this.greenElev + this.tilt[0] * (x - this.greenC.x) + this.tilt[1] * (z - this.greenC.z);
    const contour = (px, pz) => {
      let c = this.noise2.noise(px / 13, pz / 13) * 0.28 + this.noise2.noise(px / 10 + 40, pz / 10 - 17) * this.swale;
      const t = this.tier;
      if (t) c += t.amp * smoothstep(-t.w, t.w, (px - this.greenC.x) * t.dx + (pz - this.greenC.z) * t.dz - t.off);
      return c;
    };
    const dp = Math.hypot(x - this.pin.x, z - this.pin.z);
    const near = 1 - smoothstep(1.2, 3.2, dp);
    return plane + contour(x, z) * (1 - near) + contour(this.pin.x, this.pin.z) * near;
  }

  surface(x, z) {
    if (this.kind === 'mini') return this.regionSD(x, z) < 0 ? 'carpet' : 'wall';
    const b = this.playBounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return 'ob';
    const h = this.height(x, z);
    if (h < this.waterLevelAt(x, z) && (this.style === 'island' || this.ponds.length)) return 'water';
    const ge = ellipseVal(x, z, this.greenE);
    if (ge <= 1) return 'green';
    for (const bk of this.bunkers) if (ellipseVal(x, z, bk) <= 1) return 'sand';
    if (ge <= 1.35) return 'fringe';
    if (Math.hypot(x - this.tee.x, z - this.tee.z) < 5) return 'tee';
    const pi = this.pathInfo(x, z);
    if (this.fwHalf > 0 && pi.s > 30) {
      const fwl = this.fwHalf * (1 + 0.14 * this.noise2.noise(pi.s / 40, 3.3));
      if (pi.d < fwl) return 'fairway';
    }
    if (pi.d < this.edge) return 'rough';
    if (pi.d > this.edge + this.obMargin) return 'ob';
    if (this.style === 'island' && h < this.waterLevel + 1.3) return 'beach';
    if (this.style === 'desert') return 'waste';
    return 'deep';
  }

  waterLevelAt(x, z) {
    if (this.ponds) for (const p of this.ponds) if (ellipseVal(x, z, p.e) < 1.9) return p.level;
    return this.style === 'island' ? this.waterLevel : -1000;
  }

  normal(x, z, out = { x: 0, y: 1, z: 0 }) {
    const e = this.kind === 'mini' ? 0.04 : 0.3;
    const hx = this.height(x + e, z) - this.height(x - e, z);
    const hz = this.height(x, z + e) - this.height(x, z - e);
    const nx = -hx / (2 * e), nz = -hz / (2 * e);
    const l = Math.sqrt(nx * nx + 1 + nz * nz);
    out.x = nx / l; out.y = 1 / l; out.z = nz / l;
    return out;
  }

  // ------------------------------------------------------------------ trees
  _genTrees() {
    const course = this.course;
    const rnd = mulberry32(this.seed ^ 0x9e3779b9);
    const trees = [];
    const types = course.trees;
    const add = (x, z, type, s) => {
      const shape = TREE_SHAPES[type];
      trees.push({ x, z, y: this.height(x, z), type, s, ...shape, trunkR: shape.trunkR * s, trunkH: shape.trunkH * s, canopyY: shape.canopyY * s, canopyR: shape.canopyR * s, rot: rnd() * Math.PI * 2 });
    };
    for (const t of this.hole.trees || []) add(t[0], t[1], types[0] === 'lamp' ? 'oak' : types[0], t[2] || 1);
    const b = this.bounds;
    const area = (b.maxX - b.minX) * (b.maxZ - b.minZ);
    const n = Math.floor((area / 260) * course.treeDensity);
    for (let i = 0; i < n && trees.length < 900; i++) {
      const x = lerp(b.minX, b.maxX, rnd());
      const z = lerp(b.minZ, b.maxZ, rnd());
      const pi = this.pathInfo(x, z);
      if (pi.d > this.edge + this.obMargin + 40) continue;
      if (Math.hypot(x - this.greenC.x, z - this.greenC.z) < Math.max(this.hole.green[0], this.hole.green[1]) + 12) continue;
      if (Math.hypot(x - this.tee.x, z - this.tee.z) < 18) continue;
      const surf = this.surface(x, z);
      let p = 0;
      if (surf === 'rough') p = pi.d > this.fwHalf + 8 ? 0.22 : 0;
      else if (surf === 'deep' || surf === 'waste' || surf === 'ob') p = 0.85;
      if (rnd() > p) continue;
      let type = types[Math.floor(rnd() * types.length)];
      if (type === 'lamp') {
        if (pi.d > this.edge + 25 || pi.d < this.fwHalf + 6) continue;
      }
      if (this.style === 'mountain' && this.height(x, z) > 120) continue;
      add(x, z, type, 0.75 + rnd() * 0.6);
    }
    // Night course: line the fairway with lamps
    if (types.includes('lamp')) {
      for (let s = 30; s < this.length - 10; s += 45) {
        const p = this.pointAt(s);
        for (const side of [-1, 1]) {
          const x = p.x + p.nx * side * (this.edge - 2), z = p.z + p.nz * side * (this.edge - 2);
          if (this.surface(x, z) !== 'water') add(x, z, 'lamp', 1);
        }
      }
    }
    this.trees = trees;
    this.treeGrid = new Map();
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i];
      const r = Math.max(t.trunkR, t.canopyR);
      const x0 = Math.floor((t.x - r) / 10), x1 = Math.floor((t.x + r) / 10);
      const z0 = Math.floor((t.z - r) / 10), z1 = Math.floor((t.z + r) / 10);
      for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
        const k = gx * 73856093 ^ gz * 19349663;
        let arr = this.treeGrid.get(k);
        if (!arr) this.treeGrid.set(k, (arr = []));
        arr.push(t);
      }
    }
  }

  treesNear(x, z) {
    if (!this.treeGrid) return EMPTY;
    return this.treeGrid.get(Math.floor(x / 10) * 73856093 ^ Math.floor(z / 10) * 19349663) || EMPTY;
  }

  pointAt(s) {
    for (const sg of this.segs) {
      if (s <= sg.s0 + sg.len || sg === this.segs[this.segs.length - 1]) {
        const t = clamp((s - sg.s0) / sg.len, 0, 1);
        const dx = (sg.bx - sg.ax) / sg.len, dz = (sg.bz - sg.az) / sg.len;
        return { x: sg.ax + (sg.bx - sg.ax) * t, z: sg.az + (sg.bz - sg.az) * t, dx, dz, nx: dz, nz: -dx };
      }
    }
    return { x: this.pin.x, z: this.pin.z, dx: 0, dz: 1, nx: 1, nz: 0 };
  }

  /** Suggested aim target for a ball at (x,z): a point along the hole's path, or the pin. */
  aimTarget(x, z, maxDist) {
    const dp = Math.hypot(this.pin.x - x, this.pin.z - z);
    if (dp <= maxDist * 1.05 || this.kind === 'mini' && this.segs.length < 2) return { x: this.pin.x, z: this.pin.z };
    const pi = this.pathInfo(x, z);
    // walk along the path to the furthest point within reach
    let best = null;
    for (let s = pi.s + 5; s < this.length; s += 5) {
      const p = this.pointAt(s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > maxDist) break;
      best = p;
    }
    if (this.kind === 'mini') {
      // next path vertex ahead
      for (let i = 0; i < this.segs.length; i++) {
        const sg = this.segs[i];
        if (sg.s0 + sg.len > pi.s + 0.6) return { x: sg.bx, z: sg.bz };
      }
      return { x: this.pin.x, z: this.pin.z };
    }
    return best ? { x: best.x, z: best.z } : { x: this.pin.x, z: this.pin.z };
  }

  // ------------------------------------------------------------------ mini golf
  _initMini() {
    const h = this.hole;
    this.laneHalf = (h.width || 3) / 2;
    this.circles = (h.circles || []).slice();
    const g = h.greenAt || h.path[h.path.length - 1];
    this.greenC = { x: g[0], z: g[1] };
    this.greenR = h.greenR || 2.0;
    this.circles.push([g[0], g[1], this.greenR]);
    this.pin = { x: g[0] + (h.pin ? h.pin[0] : 0), z: g[1] + (h.pin ? h.pin[1] : 0) };
    this.ramps = h.ramps || [];
    this.obstacles = (h.obstacles || []).map((o) => ({ ...o }));
    this.portals = this.obstacles.filter((o) => o.type === 'portal');
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const pts = [...h.path, ...this.circles.map((c) => [c[0], c[1]])];
    for (const [x, z] of pts) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    const m = 4;
    this.bounds = { minX: minX - m, maxX: maxX + m, minZ: minZ - m, maxZ: maxZ + m };
    this.playBounds = this.bounds;
    this.trees = [];
    this.ponds = [];
    this.fwHalf = this.laneHalf;
    this.edge = this.laneHalf;
  }

  _miniHeight(x, z) {
    let h = 0;
    for (const r of this.ramps) {
      const dx = x - r[0], dz = z - r[1];
      h += r[3] * Math.exp(-(dx * dx + dz * dz) / (r[2] * r[2]));
    }
    return h;
  }

  regionSD(x, z) {
    let d = Infinity;
    for (const sg of this.segs) {
      const r = segDist(x, z, sg.ax, sg.az, sg.bx, sg.bz);
      d = Math.min(d, r.d - this.laneHalf);
    }
    for (const c of this.circles) d = Math.min(d, Math.hypot(x - c[0], z - c[1]) - c[2]);
    return d;
  }

  /** Signed distance of moving/static obstacles at time t (negative = inside obstacle). */
  obstacleSD(x, z, t) {
    let d = Infinity;
    for (const o of this.obstacles) {
      let od = Infinity;
      switch (o.type) {
        case 'bumper': od = Math.hypot(x - o.x, z - o.z) - o.r; break;
        case 'spinner': {
          const a = o.speed * t;
          od = boxSD(x, z, o.x, o.z, o.len / 2, 0.09, a);
          od = Math.min(od, Math.hypot(x - o.x, z - o.z) - 0.18);
          break;
        }
        case 'mover': {
          const off = Math.sin(o.speed * t + (o.phase || 0)) * o.amp;
          od = boxSD(x, z, o.x + o.axis[0] * off, o.z + o.axis[1] * off, o.w / 2, o.d / 2, 0);
          break;
        }
        case 'windmill': {
          // body with a tunnel in the middle
          od = Math.min(boxSD(x, z, o.x - 1.3, o.z, 0.85, 0.8, 0), boxSD(x, z, o.x + 1.3, o.z, 0.85, 0.8, 0));
          if (windmillGateClosed(o, t)) od = Math.min(od, boxSD(x, z, o.x, o.z - 0.95, 0.5, 0.08, 0));
          break;
        }
        default: break;
      }
      if (od < d) d = od;
    }
    return d;
  }

  /** Mini golf: > 0 means solid (wall/obstacle). */
  solid(x, z, t) {
    return Math.max(this.regionSD(x, z), -this.obstacleSD(x, z, t));
  }
}

export function windmillGateClosed(o, t) {
  const a = (((o.speed * t) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
  return a < 0.36 || a > Math.PI / 2 - 0.36;
}

const EMPTY = [];

const fieldCache = new Map();
export function getField(courseId, holeIndex) {
  const k = courseId + ':' + holeIndex;
  let f = fieldCache.get(k);
  if (!f) {
    f = new HoleField(courseId, holeIndex);
    fieldCache.set(k, f);
    if (fieldCache.size > 8) fieldCache.delete(fieldCache.keys().next().value);
  }
  return f;
}

export { hashString };
