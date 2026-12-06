// After the round: race your buddies home in the golf carts, at night, through the neighbourhood.
// The round's winner leaves first (head start by finishing place). Everyone's had a few, so the
// steering wanders. Clip a tree, a house, a parked car or another car on the road at speed and you're dead.
import * as THREE from 'three';
import { buildCart } from './roam.js';
import { radialTexture } from './world.js';
import { COURSE_MAP } from '/shared/courses.js';
import { progress } from './progress.js';

const $ = (id) => document.getElementById(id);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const LEN = 720; // metres to home
export const HALF = 5; // road half width; +lat (left of the road direction) is the oncoming lane
export const LANE = 2.5;
const MAX_ROAD = 20, MAX_GRASS = 9, ACC = 7, BRAKE = 14;
const CRASH_SPEED = 6.5;
const SEAT_Y = 0.62;
const LOOP = LEN + 260; // oncoming traffic loops over this stretch
const BUMP = 1.9; // two racers' carts closer than this bump each other
const MAX_DIRT = 19; // on a shortcut: nearly road speed, but bumpy and loose
const COP_CHANCE = 0.4, COP_RANGE = 60, COP_BUST_M = 4.5, COP_BUST_S = 3;
// a stable little number per player (crash tumbles look the same on every screen)
const hashId = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const roadX = (z) => 35 * Math.sin(z / 95) + 14 * Math.sin(z / 41 + 1.3);
export const roadYaw = (z) => Math.atan2(roadX(z + 1) - roadX(z - 1), 2);
// a point beside the road: lat > 0 is the left side (the oncoming lane side)
export const side = (z, lat) => { const a = roadYaw(z); return { x: roadX(z) + Math.cos(a) * lat, z: z - Math.sin(a) * lat, yaw: a }; };

// Shortcuts: straight dirt paths through the yards that cut the inside of the bigger bends (from / to road z).
// Shorter than the road, but bumpy, with a fence to smash, a mailbox, a kiddie pool and a trampoline in the way.
const SC_HALF = 2.2;
export const SHORTCUTS = [[195, 325], [340, 475], [480, 635]].map(([za, zb]) => {
  const ax = roadX(za), bx = roadX(zb), len = Math.hypot(bx - ax, zb - za);
  const s = { ax, az: za, bx, bz: zb, len, ux: (bx - ax) / len, uz: (zb - za) / len };
  s.cs = Math.sign((ax + bx) / 2 - roadX((za + zb) / 2)); // which side of the road it runs (+1: the +x / oncoming side)
  // where it leaves the road (past the kerb and sidewalk) and where it comes back on
  const off = (t) => Math.abs(ax + (bx - ax) * t - roadX(za + (zb - za) * t)) > HALF + 2.6;
  s.t0 = 0; while (s.t0 < 0.5 && !off(s.t0)) s.t0 += 0.005;
  s.t1 = 1; while (s.t1 > 0.5 && !off(s.t1)) s.t1 -= 0.005;
  return s;
});
const scPoint = (s, t, o = 0) => ({ x: s.ax + s.ux * s.len * t + s.uz * o, z: s.az + s.uz * s.len * t - s.ux * o });
/** Distance from (x, z) to a shortcut's centre line (Infinity past its ends). */
function scDist(s, x, z) {
  const t = ((x - s.ax) * s.ux + (z - s.az) * s.uz) / s.len;
  if (t < 0 || t > 1) return Infinity;
  return Math.abs((x - s.ax) * s.uz - (z - s.az) * s.ux);
}
export const onShortcut = (x, z, w = SC_HALF + 0.4) => SHORTCUTS.find((s) => scDist(s, x, z) < w) || null;
const nearShortcut = (x, z, r) => SHORTCUTS.some((s) => scDist(s, x, z) < r);

export const NIGHT_SKY = Object.values(COURSE_MAP).find((c) => c.sky?.stars)?.sky || { top: '#050a1f', horizon: '#1b2a52', sunDir: [-0.35, 0.6, -0.55], sun: '#a9c2ff', sunI: 1.4, hemiSky: '#4a62a8', hemiGround: '#121a24', hemiI: 0.6, fog: '#101a33', fogD: 0.0016, stars: true };

const GLOW = {};
const glowTex = (color) => (GLOW[color] ||= radialTexture(color));
export function glowSprite(color, size, opacity = 0.8) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(color), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
}
export function beamMesh(w, l, z, opacity) {
  const beam = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshBasicMaterial({ map: glowTex('#fff2c4'), color: '#fff2c4', transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  beam.rotation.x = -Math.PI / 2; beam.scale.set(w, l, 1); beam.position.set(0, 0.07, z);
  return beam;
}

function buildCar(color, lights = true) {
  const car = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.8, 4.3), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.4 }));
  body.position.y = 0.7; body.castShadow = true;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.65, 2.2), new THREE.MeshStandardMaterial({ color: '#141b22', roughness: 0.15, metalness: 0.3 }));
  top.position.set(0, 1.4, -0.2);
  car.add(body, top);
  const tyre = new THREE.CylinderGeometry(0.36, 0.36, 0.25, 12); tyre.rotateZ(Math.PI / 2);
  const tyreMat = new THREE.MeshLambertMaterial({ color: '#111' });
  for (const [wx, wz] of [[0.95, 1.4], [-0.95, 1.4], [0.95, -1.4], [-0.95, -1.4]]) { const w = new THREE.Mesh(tyre, tyreMat); w.position.set(wx, 0.36, wz); car.add(w); }
  // lit lamps are brighter than white so they glow on high graphics
  const head = new THREE.MeshBasicMaterial({ color: lights ? new THREE.Color('#fff6d8').multiplyScalar(3) : '#9aa3a8' }), tail = new THREE.MeshBasicMaterial({ color: lights ? new THREE.Color('#ff2a2a').multiplyScalar(4) : '#6a1a1a' });
  for (const x of [-0.65, 0.65]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 0.05), head); h.position.set(x, 0.78, 2.16); car.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.05), tail); t.position.set(x, 0.8, -2.16); car.add(t);
    if (lights) {
      const hg = glowSprite('#fff2c4', 1.6, 0.9); hg.position.set(x, 0.8, 2.3); car.add(hg);
      const tg = glowSprite('#ff3030', 0.9, 0.8); tg.position.set(x, 0.8, -2.25); car.add(tg);
    }
  }
  if (lights) car.add(beamMesh(3.2, 7, 7.5, 0.35));
  mergeScenery(car, new Set()); // ~13 meshes -> ~5 draw calls per car
  return car;
}

function buildHouse(R) {
  const g = new THREE.Group();
  const walls = ['#e9dcc3', '#c9d6df', '#e6c9b0', '#d9e4c8', '#f0e2e2', '#cbbfa8', '#b7c4d6'];
  const roofs = ['#6e2a20', '#3b3f46', '#4b3527', '#2f4a5a', '#5a2d3c'];
  const w = 9 + R() * 4, d = 7 + R() * 3, h = 3.2 + (R() < 0.35 ? 2.8 : 0);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: walls[Math.floor(R() * walls.length)] }));
  body.position.y = h / 2; body.castShadow = true; body.receiveShadow = true;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 3, 4), new THREE.MeshLambertMaterial({ color: roofs[Math.floor(R() * roofs.length)] }));
  roof.position.y = h + 1.5; roof.rotation.y = Math.PI / 4; roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  g.add(body, roof);
  // the front (+z) faces the road: door, lit windows, porch light
  const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(2) }), dark = new THREE.MeshBasicMaterial({ color: '#27324a' });
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 2.1), new THREE.MeshLambertMaterial({ color: '#4a2f1a' }));
  door.position.set(0, 1.05, d / 2 + 0.02); g.add(door);
  for (let fl = 0; fl < (h > 4 ? 2 : 1); fl++) for (const x of [-w * 0.3, w * 0.3]) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), R() < 0.7 ? lit : dark);
    win.position.set(x, 1.7 + fl * 2.8, d / 2 + 0.02); g.add(win);
  }
  const pl = glowSprite('#ffcf7a', 2.2, 0.9); pl.position.set(0.9, 2.4, d / 2 + 0.3); g.add(pl);
  return { group: g, r: Math.max(w, d) * 0.55 };
}

/** The drive home: road, houses, parked cars, street lights, trees, roadworks and traffic, added to `grp`.
 * Fills o.obstacles / o.works / o.traffic / o.buckets / o.stars / o.moon. Shared by the race and the menu backdrop. */
/** Merge every static mesh under `grp` that shares a look (material type, colours, texture) into one mesh,
 * so the neighbourhood is ~30 draw calls instead of ~700. Objects in `skip` (and their children) are left alone. */
function mergeScenery(grp, skip) {
  grp.updateMatrixWorld(true);
  const groups = new Map(), drop = [];
  const visit = (obj) => {
    if (skip.has(obj)) return;
    for (const ch of [...obj.children]) visit(ch);
    if (!obj.isMesh || obj.isInstancedMesh) return;
    const m = obj.material;
    if (Array.isArray(m) || (m.transparent && m.blending !== THREE.AdditiveBlending)) return;
    const key = [m.type, m.color?.getHexString(), m.emissive?.getHexString(), m.side, m.map?.uuid, m.opacity, m.blending, m.fog].join('|');
    let e = groups.get(key);
    if (!e) groups.set(key, (e = { mat: m, geos: [], cast: false, recv: false }));
    const geo = (obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone()).applyMatrix4(obj.matrixWorld);
    for (const a of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(a)) geo.deleteAttribute(a);
    e.geos.push(geo); e.cast ||= obj.castShadow; e.recv ||= obj.receiveShadow;
    drop.push(obj);
  };
  visit(grp);
  for (const obj of drop) obj.parent?.remove(obj);
  for (const { mat, geos, cast, recv } of groups.values()) {
    const uv = !!mat.map && geos.every((g) => g.attributes.uv);
    const n = geos.reduce((t, g) => t + g.attributes.position.count, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uvs = uv ? new Float32Array(n * 2) : null;
    let k = 0;
    for (const g of geos) {
      const c = g.attributes.position.count;
      pos.set(g.attributes.position.array, k * 3);
      if (g.attributes.normal) nor.set(g.attributes.normal.array, k * 3);
      if (uv) uvs.set(g.attributes.uv.array, k * 2);
      k += c;
      g.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = cast; mesh.receiveShadow = recv;
    grp.add(mesh);
  }
}

export function buildScenery(o, grp, R, seed, { trees = 300 } = {}) {
  o.obstacles ||= []; o.works ||= []; o.traffic ||= []; o.seed = seed;
  buildStars(o, grp, R);
  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, LEN + 700), new THREE.MeshLambertMaterial({ color: '#263f22' }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, LEN / 2); ground.receiveShadow = true;
  grp.add(ground);
  // road, kerbs and sidewalks: ribbons between two lateral offsets
  const ribbon = (w0, w1, y, color, from = -80, to = LEN + 120) => {
    const pos = [], idx = [];
    let n = 0;
    for (let z = from; z <= to; z += 2) {
      const a = side(z, w0), b = side(z, w1);
      pos.push(a.x, y, a.z, b.x, y, b.z);
      if (n) idx.push((n - 1) * 2, (n - 1) * 2 + 1, n * 2, (n - 1) * 2 + 1, n * 2 + 1, n * 2);
      n++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    grp.add(m);
  };
  for (const sgn of [-1, 1]) { ribbon(sgn * (HALF + 0.5), sgn * (HALF + 2.3), 0.06, '#8d8f8a'); ribbon(sgn * HALF, sgn * (HALF + 0.5), 0.05, '#bdbdb4'); }
  ribbon(-HALF, HALF, 0.03, '#26272b');
  for (const sgn of [-1, 1]) ribbon(sgn * (HALF - 0.35), sgn * (HALF - 0.2), 0.045, '#d8d8d0');
  // centre dashes
  const nd = Math.ceil((LEN + 200) / 7);
  const dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.02, 2.4), new THREE.MeshBasicMaterial({ color: '#e0b830' }), nd);
  for (let i = 0; i < nd; i++) {
    const z = -80 + i * 7;
    dash.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(roadX(z), 0.05, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roadYaw(z)), new THREE.Vector3(1, 1, 1)));
  }
  grp.add(dash);
  // the neighbourhood: houses on both sides, cars in some driveways
  const houses = [];
  const carCols = ['#c0392b', '#2471a3', '#f1c40f', '#7d3c98', '#d0d3d4', '#1e8449', '#1b1b1b', '#e67e22'];
  for (const sgn of [-1, 1]) {
    for (let z = 25 + R() * 15; z < LEN - 20; z += 30 + R() * 16) {
      if (R() < 0.15) continue;
      const p = side(z, sgn * (HALF + 13 + R() * 5));
      const dwp = side(z + 7, sgn * (HALF + 8));
      if (nearShortcut(p.x, p.z, 10) || nearShortcut(dwp.x, dwp.z, 6)) continue; // (a shortcut runs through this yard)
      const { group, r } = buildHouse(R);
      group.position.set(p.x, 0, p.z);
      group.rotation.y = p.yaw + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2); // front door toward the road
      grp.add(group);
      houses.push({ x: p.x, z: p.z });
      o.obstacles.push({ x: p.x, z: p.z, r, kind: 'house' });
      const dw = side(z + 7, sgn * (HALF + 7.5));
      const drive = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 9), new THREE.MeshLambertMaterial({ color: '#4d4d4b' }));
      drive.rotation.order = 'YXZ'; drive.rotation.set(-Math.PI / 2, p.yaw + Math.PI / 2, 0);
      drive.position.set(dw.x, 0.04, dw.z); grp.add(drive);
      if (R() < 0.55) {
        const pc = side(z + 7, sgn * (HALF + 8.5));
        const car = buildCar(carCols[Math.floor(R() * carCols.length)], false);
        car.position.set(pc.x, 0, pc.z); car.rotation.y = p.yaw + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
        grp.add(car);
        const fx = Math.sin(car.rotation.y), fz = Math.cos(car.rotation.y);
        for (const k of [-1.3, 0, 1.3]) o.obstacles.push({ x: pc.x + fx * k, z: pc.z + fz * k, r: 1.05, kind: 'parked car' });
      }
    }
  }
  // street lights
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 5.5, 6), poleMat = new THREE.MeshLambertMaterial({ color: '#3d4247' });
  const pool = new THREE.MeshBasicMaterial({ map: glowTex('#ffdca0'), color: '#ffdca0', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  let li = 0;
  for (let z = 10; z < LEN + 40; z += 38, li++) {
    const sgn = li % 2 ? 1 : -1;
    const p = side(z, sgn * (HALF + 1.2));
    if (nearShortcut(p.x, p.z, 3.5)) continue;
    const pole = new THREE.Mesh(poleGeo, poleMat); pole.position.set(p.x, 2.75, p.z); grp.add(pole);
    const lamp = side(z, sgn * (HALF - 0.4));
    const bulb = glowSprite('#ffe2a8', 2.6, 0.95); bulb.position.set(lamp.x, 5.4, lamp.z); grp.add(bulb);
    const gp = new THREE.Mesh(new THREE.CircleGeometry(6, 24), pool); gp.rotation.x = -Math.PI / 2; gp.position.set(lamp.x, 0.07, lamp.z); grp.add(gp);
    o.obstacles.push({ x: p.x, z: p.z, r: 0.25, kind: 'street light' });
  }
  // trees in the yards and beyond (not inside houses)
  const NT = trees;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 2.4, 6), new THREE.MeshLambertMaterial({ color: '#4a3420' }), NT);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1.8, 4.6, 7), new THREE.MeshLambertMaterial({ color: '#173a1e' }), NT);
  trunk.castShadow = crown.castShadow = true;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  let nt = 0;
  for (let tries = 0; nt < NT && tries < NT * 5; tries++) {
    const z = -60 + R() * (LEN + 140);
    const lat = (R() < 0.5 ? -1 : 1) * (HALF + 4 + Math.pow(R(), 1.4) * 140);
    const p = side(z, lat);
    if (houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 9) || nearShortcut(p.x, p.z, SC_HALF + 2.5)) continue;
    if (Math.abs(lat) < HALF + 11 && R() < 0.6) continue; // keep front yards fairly open
    const s = 0.8 + R() * 0.7;
    trunk.setMatrixAt(nt, M.compose(new THREE.Vector3(p.x, 1.2 * s, p.z), Q, S.set(s, s, s)));
    crown.setMatrixAt(nt, M.compose(new THREE.Vector3(p.x, 4.4 * s, p.z), Q, S.set(s, s, s)));
    o.obstacles.push({ x: p.x, z: p.z, r: 0.45 * s + 0.4, kind: 'tree' });
    nt++;
  }
  trunk.count = crown.count = nt;
  grp.add(trunk, crown);
  // roadworks: cones and hay bales
  const coneGeo = new THREE.ConeGeometry(0.28, 0.75, 10), coneMat = new THREE.MeshLambertMaterial({ color: '#ff6a13', emissive: '#4a1500' });
  for (let z = 90; z < LEN - 40; z += 60 + R() * 50) {
    const lane = R() < 0.5 ? -LANE : LANE;
    const cones = R() < 0.7;
    o.works.push({ z0: z - 1, z1: z + (cones ? 8.5 : 1), lane });
    if (cones) {
      for (let k = 0; k < 4; k++) {
        const p = side(z + k * 2.5, lane + (k - 1.5) * 0.4);
        const c = new THREE.Mesh(coneGeo, coneMat); c.position.set(p.x, 0.38, p.z); c.castShadow = true; grp.add(c);
        o.obstacles.push({ x: p.x, z: p.z, r: 0.45, kind: 'cone', mesh: c, soft: true, fly: true, slow: 0.92 });
      }
    } else {
      const p = side(z, lane);
      const hay = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.3, 14), new THREE.MeshLambertMaterial({ color: '#b89a48' }));
      hay.rotation.z = Math.PI / 2; hay.rotation.y = p.yaw; hay.position.set(p.x, 0.75, p.z); hay.castShadow = true; grp.add(hay);
      o.obstacles.push({ x: p.x, z: p.z, r: 0.95, kind: 'hay bale' });
    }
  }
  buildShortcuts(o, grp);
  // traffic (same on every screen: driven by race time). Each lane moves at one speed so cars never
  // drive through each other, and they ease over toward the centre line to get round the roadworks.
  // Your lane: a convoy of slow cars that all start up the road ahead of the grid, so nothing ever comes up
  // from behind the start line while people are still waiting to go.
  const vSame = 8 + R() * 2, vOn = -(12 + R() * 3);
  for (let i = 0; i < 5; i++) {
    const mesh = buildCar(carCols[Math.floor(R() * carCols.length)]); grp.add(mesh);
    o.traffic.push({ v: vSame, z0: 95 + i * 75 + R() * 20, lat: -LANE, mesh, x: 0, z: 0, yaw: 0 });
  }
  for (let i = 0; i < 5; i++) {
    const mesh = buildCar(carCols[Math.floor(R() * carCols.length)]); grp.add(mesh);
    o.traffic.push({ v: vOn, s0: (i / 5) * LOOP + R() * 30, lat: LANE, mesh, x: 0, z: 0, yaw: 0 });
  }
  // finish line and home
  const fin = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, 1.6), new THREE.MeshBasicMaterial({ map: checker() }));
  fin.rotation.order = 'YXZ'; fin.rotation.set(-Math.PI / 2, roadYaw(LEN), 0); fin.position.set(roadX(LEN), 0.06, LEN); grp.add(fin);
  const hp = side(LEN + 40, 0);
  const home = buildHouse(rng(o.seed ^ 77));
  home.group.scale.setScalar(1.3);
  home.group.position.set(hp.x, 0, hp.z); home.group.rotation.y = hp.yaw + Math.PI;
  grp.add(home.group);
  o.obstacles.push({ x: hp.x, z: hp.z, r: home.r * 1.3, kind: 'your own house' });
  // hundreds of little static meshes (walls, roofs, windows, poles, parked cars...) -> a few big ones
  mergeScenery(grp, new Set([...o.traffic.map((c) => c.mesh), ...o.obstacles.filter((ob) => ob.mesh).map((ob) => ob.mesh), o.moon]));
  // spatial buckets by z
  o.buckets = new Map();
  for (const ob of o.obstacles) {
    const b = Math.floor(ob.z / 10);
    for (const k of [b - 1, b, b + 1]) { if (!o.buckets.has(k)) o.buckets.set(k, []); o.buckets.get(k).push(ob); }
  }
}

/** The shortcuts: a dirt path through the yards, a hedge with a gap, a hand-painted sign, and junk on the way. */
function buildShortcuts(o, grp) {
  const dirt = new THREE.MeshLambertMaterial({ color: '#5e4426' }), hedgeMat = new THREE.MeshLambertMaterial({ color: '#1f4a22' });
  const hedgeGeo = new THREE.BoxGeometry(1.1, 1.3, 3.05);
  const at = (obj, p, yaw, y = 0) => { obj.position.set(p.x, y, p.z); obj.rotation.y = yaw; return obj; };
  for (const s of SHORTCUTS) {
    const yaw = Math.atan2(s.ux, s.uz);
    // the path (under the road and sidewalks, so it shows only out in the yards)
    const pa = Math.max(0, s.t0 - 0.03), pb = Math.min(1, s.t1 + 0.03);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(SC_HALF * 2, s.len * (pb - pa)), dirt);
    const mid = scPoint(s, (pa + pb) / 2);
    path.rotation.order = 'YXZ'; path.rotation.set(-Math.PI / 2, yaw, 0); path.position.set(mid.x, 0.02, mid.z); path.receiveShadow = true;
    grp.add(path);
    for (const [t, end] of [[s.t0, 0], [s.t1, 1]]) {
      const e = scPoint(s, t), ry = roadYaw(e.z);
      // a hedge along the yard with a gap where the path goes through (the path crosses it at a slant: wider gap)
      const gap = SC_HALF / Math.max(0.2, Math.abs(Math.sin(yaw - ry))) + 1;
      for (const dz of [-1, 1]) {
        // in 3 m pieces, leaving out any piece that would sit on a shortcut path (it used to cover the trampoline)
        for (const k of [-3, 0, 3]) {
          const q = side(e.z + dz * (gap + 4.5) + k, s.cs * (HALF + 3.2));
          if (nearShortcut(q.x, q.z, SC_HALF + 1.6)) continue;
          grp.add(at(new THREE.Mesh(hedgeGeo, hedgeMat), q, roadYaw(e.z + dz * (gap + 4.5) + k), 0.65));
          o.obstacles.push({ x: q.x, z: q.z, r: 0.85, kind: 'hedge', bush: true });
        }
      }
      if (end) continue;
      // the sign, before the gap, facing the drivers coming up the road
      const sp = side(e.z - gap - 1.5, s.cs * (HALF + 2.4));
      const sign = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.6, 0.14), new THREE.MeshLambertMaterial({ color: '#5a3d22' })); post.position.y = 0.8;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.75), new THREE.MeshBasicMaterial({ map: shortcutSign(s.cs < 0), side: THREE.DoubleSide }));
      board.position.y = 1.75; board.rotation.y = Math.PI; board.rotation.z = (s.cs < 0 ? -1 : 1) * 0.06;
      sign.add(post, board);
      grp.add(at(sign, sp, ry));
      o.obstacles.push({ x: sp.x, z: sp.z, r: 0.25, kind: 'sign post' });
      // a picket fence across the gap: smash right through it
      const fence = new THREE.Group();
      const wood = new THREE.MeshLambertMaterial({ color: '#efe9dc' });
      for (let k = -4; k <= 4; k++) { const pk = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1, 0.06), wood); pk.position.set(k * 0.48, 0.5, 0); fence.add(pk); }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.1, 0.05), wood); rail.position.set(0, 0.65, 0); fence.add(rail);
      mergeScenery(fence, new Set());
      const fp = scPoint(s, t + 3 / s.len);
      grp.add(at(fence, fp, yaw));
      o.obstacles.push({ x: fp.x, z: fp.z, r: 1.6, kind: 'fence', mesh: fence, soft: true, fly: true, slow: 0.85 });
    }
    // junk in the yards: dodge it or plough through it
    const span = s.t1 - s.t0;
    const mailbox = new THREE.Group();
    const mpost = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.1), new THREE.MeshLambertMaterial({ color: '#4a3420' })); mpost.position.y = 0.5;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 0.55), new THREE.MeshLambertMaterial({ color: '#2b3a8c' })); box.position.y = 1.1;
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.08), new THREE.MeshLambertMaterial({ color: '#d8262c' })); flag.position.set(0.19, 1.25, 0.1);
    mailbox.add(mpost, box, flag); mergeScenery(mailbox, new Set());
    const mp = scPoint(s, s.t0 + span * 0.3, 0.9);
    grp.add(at(mailbox, mp, yaw));
    o.obstacles.push({ x: mp.x, z: mp.z, r: 0.45, kind: 'mailbox', mesh: mailbox, soft: true, fly: true, slow: 0.8 });
    const pool = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 16, 1, true), new THREE.MeshLambertMaterial({ color: '#3fa7e0', side: THREE.DoubleSide })); rim.position.y = 0.15;
    const water = new THREE.Mesh(new THREE.CircleGeometry(1.22, 16), new THREE.MeshLambertMaterial({ color: '#7fd8f2', emissive: '#0d3a4a' })); water.rotation.x = -Math.PI / 2; water.position.y = 0.24;
    pool.add(rim, water); mergeScenery(pool, new Set());
    const pp = scPoint(s, s.t0 + span * 0.55, -0.7);
    grp.add(at(pool, pp, 0));
    o.obstacles.push({ x: pp.x, z: pp.z, r: 1.1, kind: 'kiddie pool', mesh: pool, soft: true, slow: 0.6 });
    const tramp = new THREE.Group();
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.06, 18), new THREE.MeshLambertMaterial({ color: '#16181c' })); mat.position.y = 0.55;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.07, 6, 18), new THREE.MeshLambertMaterial({ color: '#2f6fd6' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.57;
    tramp.add(mat, ring);
    for (let k = 0; k < 4; k++) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.06), new THREE.MeshLambertMaterial({ color: '#888' })); leg.position.set(Math.cos(k * 1.57) * 1.2, 0.27, Math.sin(k * 1.57) * 1.2); tramp.add(leg); }
    mergeScenery(tramp, new Set());
    const tp = scPoint(s, s.t0 + span * 0.78, 0.6);
    grp.add(at(tramp, tp, 0));
    o.obstacles.push({ x: tp.x, z: tp.z, r: 1.2, kind: 'trampoline', mesh: tramp, soft: true, slow: 1 });
  }
}

function shortcutSign(right) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 100;
  const x = c.getContext('2d');
  x.fillStyle = '#c9a46a'; x.fillRect(0, 0, 320, 100);
  x.strokeStyle = '#7a5a30'; x.lineWidth = 3;
  for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(0, 13 + i * 24 + (i % 2) * 3); x.lineTo(320, 11 + i * 24); x.stroke(); }
  x.fillStyle = '#1b1b1b';
  x.font = 'bold 38px "Comic Sans MS", "Marker Felt", "Chalkboard SE", cursive';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.save(); x.translate(160, 52); x.rotate(-0.04);
  x.fillText(right ? 'SHORTCUT →' : '← SHORTCUT', 0, 0);
  x.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildStars(o, grp, R) {
  const N = 1500, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = R() * Math.PI * 2, v = 0.08 + R() * 0.92, r = 3000, h = Math.sqrt(1 - v * v);
    pos[i * 3] = Math.cos(u) * h * r; pos[i * 3 + 1] = v * r; pos[i * 3 + 2] = Math.sin(u) * h * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  o.stars = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
  o.stars.frustumCulled = false;
  o.moon = new THREE.Mesh(new THREE.SphereGeometry(70, 20, 12), new THREE.MeshBasicMaterial({ color: '#f4f1e0', fog: false }));
  grp.add(o.stars, o.moon);
}


// a traffic car's lateral spot: its lane, nudged toward the centre line past roadworks in that lane
function trafficLat(o, z, lane) {
  let k = 0;
  for (const w of o.works) {
    if (w.lane !== lane) continue;
    const d = z < w.z0 ? w.z0 - z : z > w.z1 ? z - w.z1 : 0;
    if (d < 16) k = Math.max(k, d < 3 ? 1 : 1 - (d - 3) / 13);
  }
  return lane * (1 - 0.95 * k * k * (3 - 2 * k));
}


/** Put the traffic where it is `t` seconds in. loop: the convoy in your lane wraps round too (menu backdrop). */
export function placeTraffic(o, t, loop = false) {
  for (const c of o.traffic) {
    const z = c.v < 0 ? ((((c.s0 + c.v * t) % LOOP) + LOOP) % LOOP) - 120 : loop ? ((c.z0 + c.v * t) % (LEN + 60)) - 30 : c.z0 + c.v * t;
    const gone = z > LEN + 90; // the convoy turns off after your house
    c.off = gone;
    c.mesh.visible = !gone;
    if (gone) { c.z = 1e6; continue; }
    const lat = trafficLat(o, z, c.lat), dz = c.v < 0 ? -1 : 1;
    const p = side(z, lat), q = side(z + dz, trafficLat(o, z + dz, c.lat));
    c.x = p.x; c.z = p.z; c.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    c.mesh.position.set(p.x, 0, p.z);
    c.mesh.rotation.y = c.yaw;
  }
}


export class Race {
  constructor(game) {
    this.game = game;
    this.myId = game.myId;
    const r = game.snap.race;
    this.at = r.at;
    this.seed = r.seed;
    this.hold = r.hold || {};
    this.racers = r.racers.filter((pid) => game.chars.has(pid));
    this.cars = new Map();
    this.obstacles = [];
    this.traffic = [];
    this.lastSend = 0;
    this.camPos = null;
    this.maxS = (r.maxMs || 80000) / 1000;
    this.works = [];
    this._build();
    this._restore(r);
    $('hud').classList.add('racing');
    $('hole-summary').classList.add('hidden');
    $('hud-race').classList.remove('hidden');
  }

  // ---------------------------------------------------------------- scenery
  _build() {
    const g = this.game, R = rng(this.seed);
    const grp = (this.group = new THREE.Group());
    g.scene.add(grp);
    if (g.world.holeGroup) g.world.holeGroup.visible = false;
    g.roam?.dispose();
    if (g.roam) g.roam.pos = {};
    for (const [, b] of g.balls) { b.mesh.visible = false; b.trail.visible = false; }
    g.arc.visible = false; g.landRing.visible = false;
    // it's dark by the time you head home
    this.prevCourse = g.world.course;
    g.world.applyTheme({ ...(this.prevCourse || {}), sky: { ...NIGHT_SKY, sunI: 0.9, hemiI: 0.45, fogD: 0.004 } });
    buildScenery(this, grp, R, this.seed);
    placeTraffic(this, (g.net.serverNow() - this.at) / 1000);
    // the grid: the round's winner on pole, then by finishing place, single file in your lane
    this.racers.forEach((pid, i) => {
      const z = -i * 6.5;
      const p = side(z, -LANE);
      const mesh = buildCart('#f4f4ee', g.playerColor(pid));
      const hl = glowSprite('#fff2c4', 1.2, 0.9); hl.position.set(0, 0.7, 1.2); mesh.add(hl);
      mesh.add(beamMesh(2.6, 6, 6.5, 0.3));
      grp.add(mesh);
      const car = { pid, x: p.x, z: p.z, yaw: roadYaw(z), sp: 0, rx: p.x, rz: p.z, ryaw: roadYaw(z), mesh, crash: null, home: false, grid: i };
      this.cars.set(pid, car);
      const ch = g.chars.get(pid);
      if (ch) { ch.driving = true; ch.setState('sit'); }
    });
    this.me = this.cars.get(this.myId) || null;
    if (this.me) {
      // real headlights on your own cart
      const spot = new THREE.SpotLight('#fff1d0', 60, 45, 0.55, 0.5, 1.4);
      spot.position.set(0, 1.0, 1.0);
      spot.target.position.set(0, 0, 14);
      this.me.mesh.add(spot, spot.target);
    }
  }

  // joining (or re-joining) mid-race: put everyone where the server last saw them
  _restore(r) {
    for (const c of this.cars.values()) {
      const p = r.pos?.[c.pid], res = r.results?.[c.pid];
      if (p) { c.x = c.rx = p.x; c.z = c.rz = p.z; c.yaw = c.ryaw = p.yaw; }
      if (res?.busted) { c.busted = true; c.sp = 0; }
      else if (res?.crash) { this._crashState(c); c.crash.t = 9; c.crash.vy = 0; c.crash.roll = Math.PI / 2; }
      else if (res && res.time != null) { c.home = true; c.time = res.time; }
    }
  }

  // ---------------------------------------------------------------- network
  onMove(m) {
    const c = this.cars.get(m.playerId);
    if (!c || m.playerId === this.myId) return;
    c.x = m.x; c.z = m.z; c.yaw = m.yaw; c.sp = m.sp; c.seen = performance.now();
    if (m.crash && !c.crash) this._crash(c, false);
  }

  // ---------------------------------------------------------------- per frame
  level() {
    const g = this.game;
    // Driving mode: you skipped the golf and went straight to the bar
    const base = g.snap?.mode === 'race' ? 0.6 : 0.2;
    return Math.min(1, Math.max(g.beerLevel(), base + (g.beer?.total || 0) * 0.04));
  }

  update(dt) {
    const g = this.game;
    const t = (g.net.serverNow() - this.at) / 1000;
    const keys = g.keys;
    const me = this.me;
    const L = this.level();
    placeTraffic(this, t);
    const cp = g.camera.position;
    this.stars.position.copy(cp);
    this.moon.position.set(cp.x - 900, cp.y + 1400, cp.z + 2200);
    // the server called time (everyone else is done, or the clock ran out): you're stuck where you are
    if (me && !me.crash && !me.home && g.snap?.state !== 'race' && !me.dnf && !me.busted) { me.dnf = true; g.flash?.("🚧 Time's up, you didn't make it home", 'bad'); }
    if (me && !me.crash && !me.home && !me.dnf && !me.busted) {
      const go = t >= (this.hold[this.myId] || 0);
      const fwd = go ? (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) : 0;
      const turn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
      const lat = me.x - roadX(me.z);
      const onRoad = Math.abs(lat) < HALF + 2.3;
      const dirt = !onRoad && onShortcut(me.x, me.z);
      me.dirt = !!dirt;
      const max = onRoad ? MAX_ROAD : dirt ? MAX_DIRT : MAX_GRASS;
      if (fwd > 0) me.sp = Math.min(max, me.sp + ACC * dt * (me.sp > max ? 0 : 1));
      else if (fwd < 0) me.sp = Math.max(-4, me.sp - BRAKE * dt);
      else me.sp -= Math.sign(me.sp) * Math.min(Math.abs(me.sp), 3 * dt);
      if (me.sp > max) me.sp = Math.max(max, me.sp - 10 * dt);
      const tt = performance.now() / 1000;
      const wobble = L * 0.55 * (0.75 * Math.sin(tt * 1.15) + 0.45 * Math.sin(tt * 2.9 + 1)) * Math.min(1, Math.abs(me.sp) / 5);
      me.yaw += (turn * (dirt ? 0.8 : 1) + wobble * (dirt ? 1.4 : 1)) * 1.15 * Math.min(1, Math.abs(me.sp) / 6) * Math.sign(me.sp || 1) * dt;
      // the dirt path is bumpy: little hops that scrub off a bit of speed
      if (dirt && Math.abs(me.sp) > 4 && performance.now() > (this.bumpAt || 0)) {
        this.bumpAt = performance.now() + 220 + Math.random() * 380;
        me.sp *= 0.985; me.vy = Math.max(me.vy || 0, 0.6 + Math.random() * 0.8); g.shake = Math.max(g.shake || 0, 0.12);
      }
      // airborne (trampoline, bumps)
      if (me.hy > 0 || me.vy > 0) { me.vy -= 18 * dt; me.hy = Math.max(0, (me.hy || 0) + me.vy * dt); if (!me.hy && me.vy < 0) { me.vy = 0; if (this.bigAir) { this.bigAir = false; g.shake = Math.max(g.shake || 0, 0.45); g.app.audio.wall?.(0.8); } } }
      me.x += Math.sin(me.yaw) * me.sp * dt;
      me.z += Math.cos(me.yaw) * me.sp * dt;
      me.x = Math.max(roadX(me.z) - 150, Math.min(roadX(me.z) + 150, me.x));
      me.z = Math.max(-60, me.z);
      // hit something?
      for (const o of this.buckets.get(Math.floor(me.z / 10)) || []) {
        const dx = me.x - o.x, dz = me.z - o.z, d = Math.hypot(dx, dz), rr = o.r + 0.8;
        if (d >= rr) continue;
        if (Math.abs(me.sp) > CRASH_SPEED && !o.soft && !o.bush) { this._crash(me, true, (o.kind.startsWith('your') ? '' : 'a ') + o.kind); break; }
        if (o.soft) {
          // cones, fences, mailboxes...: you plough through them (once), never something you bounce off
          if (!o.hit) this._smash(me, o, dx);
          continue;
        }
        me.x = o.x + (dx / (d || 1)) * rr; me.z = o.z + (dz / (d || 1)) * rr;
        if (o.bush && Math.abs(me.sp) > 3) { g.shake = Math.max(g.shake || 0, 0.3); g.app.audio.leaves?.(); }
        me.sp *= -0.3;
      }
      // your buddies' carts: you bump and rub (it's a race), nobody dies from that
      for (const c of this.cars.values()) {
        if (c === me || c.crash || c.home) continue;
        const dx = me.x - c.rx, dz = me.z - c.rz, d = Math.hypot(dx, dz);
        if (d >= BUMP || d < 1e-3) continue;
        me.x = c.rx + (dx / d) * BUMP; me.z = c.rz + (dz / d) * BUMP;
        if (performance.now() - (this.lastBump || 0) > 400) {
          this.lastBump = performance.now();
          me.sp *= 0.8; g.shake = Math.max(g.shake || 0, 0.25);
          g.app.audio.wall?.(0.6);
        }
      }
      // other cars on the road are moving: any contact wrecks you
      if (!me.crash) {
        for (const c of this.traffic) {
          if (c.off || Math.abs(c.z - me.z) > 8) continue;
          const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          const hit = [-1.4, 0, 1.4].some((k) => Math.hypot(me.x - (c.x + fx * k), me.z - (c.z + fz * k)) < 1.9);
          if (hit) {
            // which end of that car did you meet?
            const ahead = (me.x - c.x) * fx + (me.z - c.z) * fz > 0;
            this._crash(me, true, c.v < 0 ? 'an oncoming car' : ahead ? 'a car that rear-ended you (keep moving!)' : 'the back of a slow car');
            break;
          }
          // a near miss with an oncoming car at speed: a little reward for living dangerously
          if (c.v < 0 && !c.missed && Math.abs(c.z - me.z) < 2.5 && Math.abs(me.sp) > 10 && Math.hypot(me.x - c.x, me.z - c.z) < 3.4) {
            c.missed = true;
            setTimeout(() => { c.missed = false; }, 3000);
            g.flash?.('😅 Close one!', 'good');
          }
        }
      }
      if (!me.crash) this._cops(dt, t);
      if (me.z >= LEN && !me.crash && !me.busted) {
        me.home = true;
        this.homeAt = performance.now();
        const time = (me.time = Math.max(0, t));
        g.net.send({ t: 'race', time });
        const place = 1 + Object.values(g.snap.race.results || {}).filter((r) => !r.crash).length;
        g.bigText(`HOME! 🏠 ${['1st', '2nd', '3rd'][place - 1] || place + 'th'}`, 'good', `${time.toFixed(1)} s`);
        g.app.audio.cheer?.(0.5);
      }
      me.rx = me.x; me.rz = me.z; me.ryaw = me.yaw;
      if (performance.now() - this.lastSend > 100) {
        this.lastSend = performance.now();
        g.net.send({ t: 'raceMove', x: r2(me.x), z: r2(me.z), yaw: r2(me.yaw), sp: r2(me.sp), crash: !!me.crash });
      }
    } else if (me && (me.home || me.dnf || me.busted)) {
      if (this.cop?.state === 'chase') { this.cop.state = 'lost'; if (me.home) g.flash?.("😎 Made it home, the cops can't touch you now", 'good'); }
      const rolling = me.sp > 0.05;
      me.sp = Math.max(0, me.sp - 8 * dt);
      me.x += Math.sin(me.yaw) * me.sp * dt; me.z += Math.cos(me.yaw) * me.sp * dt;
      me.rx = me.x; me.rz = me.z;
      // keep the others posted until you've rolled to a stop (they'd see you frozen where you finished / got pulled over)
      if (rolling && performance.now() - this.lastSend > 100) {
        this.lastSend = performance.now();
        g.net.send({ t: 'raceMove', x: r2(me.x), z: r2(me.z), yaw: r2(me.yaw), sp: r2(me.sp), crash: false });
      }
    }
    // everyone's carts
    const results = g.snap?.race?.results || {};
    for (const c of this.cars.values()) {
      if (c !== me && !c.crash) {
        const res = results[c.pid];
        if (res?.busted) c.busted = true;
        else if (res && res.time != null) c.home = true;
        // a friend driving through a fence / pool / cones: smash it here too (looks only, no effect on you)
        if (Math.abs(c.sp || 0) > 2) for (const o of this.buckets.get(Math.floor(c.rz / 10)) || []) {
          if (o.soft && !o.hit && Math.hypot(c.rx - o.x, c.rz - o.z) < o.r + 0.8) this._smash({ sp: c.sp, yaw: c.ryaw, remote: true }, o, c.rx - o.x);
        }
        // updates come ~10 times a second: lead them along their heading so they don't trail behind
        const ahead = c.seen ? Math.min(0.25, (performance.now() - c.seen) / 1000) * (c.sp || 0) : 0;
        const tx = c.x + Math.sin(c.yaw) * ahead, tz = c.z + Math.cos(c.yaw) * ahead;
        const k = damp(10, dt);
        c.rx += (tx - c.rx) * k; c.rz += (tz - c.rz) * k; c.ryaw += wrap(c.yaw - c.ryaw) * k;
      }
      const ch = g.chars.get(c.pid);
      if (c.crash) this._crashAnim(c, ch, dt);
      else {
        c.mesh.position.set(c.rx, c.hy || 0, c.rz);
        c.mesh.rotation.set(0, c.ryaw, Math.sin(performance.now() / 90) * 0.01 * Math.min(1, Math.abs(c.sp) / 10));
        for (const w of c.mesh.userData.wheels) w.rotation.x += (c.sp || 0) * dt * 4.3;
        if (ch) {
          const cy = Math.cos(c.ryaw), sy = Math.sin(c.ryaw);
          ch.root.position.set(c.rx - 0.12 * sy + 0.3 * cy, SEAT_Y + 0.05 - 0.97 + (c.hy || 0), c.rz - 0.12 * cy - 0.3 * sy);
          ch.root.rotation.set(0, c.ryaw, 0);
          if (ch.state !== 'sit') ch.setState('sit');
          ch.driving = true;
        }
      }
      if (ch) ch.update(dt);
    }
    // cones knocked flying
    for (const o of this.obstacles) {
      if (!o.hit || !o.mesh || o.gone) continue;
      if (o.settled) {
        // lie there a moment, then vanish
        o.fade = (o.fade || 0) + dt;
        if (o.fade > 1.5) { o.mesh.visible = false; o.gone = true; }
        continue;
      }
      o.vy -= 9.8 * dt;
      o.mesh.position.x += o.vx * dt; o.mesh.position.z += o.vz * dt; o.mesh.position.y += o.vy * dt;
      o.mesh.rotation.x += 8 * dt; o.mesh.rotation.z += 5 * dt;
      if (o.mesh.position.y < 0.3) { o.mesh.position.y = 0.3; o.settled = true; o.mesh.rotation.x = Math.PI / 2; }
    }
    if (this.cop) this._copAnim(dt);
    this._camera(dt, L);
    this._hud(t);
  }

  /** Ran into something soft: knock it flying / squash it, lose a little speed. */
  _smash(me, o, dx) {
    const g = this.game, mine = !me.remote; // (remote: a friend's cart on my screen, just the looks)
    if (o.kind === 'trampoline') {
      // the trampoline stays put: everyone gets a bounce (a short cooldown so it fires once per pass)
      if (performance.now() < (o.cool || 0)) return;
      o.cool = performance.now() + 1200;
      if (mine) g.hl(45, `🤸 ${g.playerName(g.myId)} hit the trampoline`, { frames: 8, every: 180 });
      o.mesh.scale.set(1, 0.6, 1);
      setTimeout(() => o.mesh.scale.set(1, 1, 1), 250);
      g.app.audio.boing?.();
      if (!mine) return;
      me.vy = 7; me.sp = Math.min(MAX_ROAD, me.sp * 1.1); this.bigAir = true;
      g.flash?.('🤸 BOING! Big air!', 'good');
      return;
    }
    o.hit = true;
    me.sp *= o.slow ?? 0.92;
    const p = new THREE.Vector3(o.x, 0.6, o.z);
    if (o.fly) { o.vx = Math.sin(me.yaw) * me.sp * 0.8 + (dx > 0 ? -2 : 2); o.vz = Math.cos(me.yaw) * me.sp * 0.8; o.vy = 4; }
    else o.gone = true; // stays where it is
    if (o.kind === 'fence' || o.kind === 'mailbox') {
      g.particles.emit(p, 24, { speed: 4, up: 3, colors: o.kind === 'fence' ? ['#efe9dc', '#d8d0bd', '#bfb59e'] : ['#2b3a8c', '#ffffff', '#f4f1e0'], life: 1, gravity: 9, drag: 1, spread: 0.8 });
      if (mine) g.shake = Math.max(g.shake || 0, 0.3);
      g.app.audio.wood?.(mine ? 0.9 : 0.4);
      if (mine && o.kind === 'fence') g.flash?.('🪵 Right through the fence!', '');
    } else if (o.kind === 'kiddie pool') {
      g.particles.emit(p, 60, { speed: 4, up: 4, colors: ['#9fe3ff', '#d9f6ff', '#5cc4ee'], life: 1, gravity: 10, drag: 0.8, spread: 1.2 });
      o.mesh.scale.set(1.15, 0.35, 1.15);
      if (mine) g.app.audio.splash?.();
      if (mine) g.flash?.('💦 Straight through the kiddie pool', '');
    }
  }

  // ---------------------------------------------------------------- cops (each player's own, seeded)
  _cops(dt, t) {
    const g = this.game, me = this.me;
    if (this.copDone) return;
    if (this.copAt === undefined) {
      const R = rng((this.seed ^ Math.floor(hashId(this.myId) * 4294967296)) >>> 0);
      const chance = g.snap?.mode === 'race' ? 1 : COP_CHANCE;
      this.copAt = R() < chance ? (this.hold[this.myId] || 0) + 10 + R() * 14 : null;
      if (this.copAt != null && t > this.copAt) this.copAt = null; // (rejoined mid-race, after it would have come: don't conjure a new one)
    }
    if (this.copAt == null) { this.copDone = true; return; }
    if (!this.cop) {
      if (t < this.copAt || me.z < 50) return;
      if (me.z > LEN - 170) { this.copDone = true; return; } // too close to home to bother
      const z = Math.max(-40, me.z - 32), p = side(z, -LANE);
      const mesh = buildCop();
      this.group.add(mesh);
      this.cop = { x: p.x, z: p.z, yaw: roadYaw(z), sp: Math.max(14, me.sp), mesh, bust: 0, state: 'chase' };
      g.flash?.('🚨 Uh oh… COPS! Lose them!', 'bad');
    }
    const c = this.cop;
    if (c.state !== 'chase') return;
    const dx = me.x - c.x, dz = me.z - c.z, dist = Math.hypot(dx, dz);
    // where it's headed: along the road toward you while you're on it, straight at you when you're not
    const copOnRoad = Math.abs(c.x - roadX(c.z)) < HALF + 2.3;
    const meOnRoad = Math.abs(me.x - roadX(me.z)) < HALF + 2.3;
    let tx = me.x, tz = me.z;
    if (meOnRoad && dist > 10) { const ahead = Math.min(me.z, c.z + 12), lat = Math.max(-HALF + 1, Math.min(HALF - 1, me.x - roadX(me.z))); const q = side(ahead, lat); tx = q.x; tz = q.z; }
    const want = Math.atan2(tx - c.x, tz - c.z);
    c.yaw += Math.max(-2.4 * dt, Math.min(2.4 * dt, wrap(want - c.yaw)));
    // quick on the straights, slow through the bends and on the grass
    const bend = Math.abs(roadX(c.z + 1) - 2 * roadX(c.z) + roadX(c.z - 1));
    let top = copOnRoad ? Math.max(15, 28 - bend * 1100) + (dist > 35 ? 2 : 0) : onShortcut(c.x, c.z) ? 11 : 7.5;
    if (dist < 8) top = Math.min(top, Math.max(0, Math.abs(me.sp) + (dist - 3) * 0.8)); // tail you, don't ram you
    c.sp += Math.max(-12 * dt, Math.min(8 * dt, top - c.sp));
    c.x += Math.sin(c.yaw) * c.sp * dt; c.z += Math.cos(c.yaw) * c.sp * dt;
    // right on your bumper for long enough: pulled over
    c.bust = dist < COP_BUST_M ? c.bust + dt : Math.max(0, c.bust - dt * 0.5);
    c.dist = dist;
    if (c.bust >= COP_BUST_S) { this._busted(); return; }
    // lose them: get far enough ahead, or duck down a shortcut they didn't see you take
    const ducked = me.dirt && !onShortcut(c.x, c.z) && dist > 14;
    if (dist > COP_RANGE || ducked) {
      c.state = 'lost';
      g.flash?.(ducked ? '😎 Ducked down a shortcut — lost the cops!' : '😎 Lost the cops!', 'good');
      g.app.audio.cheer?.(0.2);
    }
  }

  _busted() {
    const g = this.game, me = this.me;
    me.busted = true;
    this.bustAt = performance.now();
    g.hl(70, `🚔 ${g.playerName(g.myId)} got busted by the cops`, { frames: 10 });
    this.cop.state = 'busted';
    g.net.send({ t: 'raceMove', x: r2(me.x), z: r2(me.z), yaw: r2(me.yaw), sp: 0, crash: false });
    g.net.send({ t: 'race', busted: true });
    g.bigText('BUSTED 🚔', 'bad', 'Pulled over. Your night ends in the back of a squad car.');
  }

  /** The cop car: drive (or roll to a stop), flash the lights, wail the siren by distance. */
  _copAnim(dt) {
    const c = this.cop, me = this.me, g = this.game;
    if (c.state !== 'chase') {
      // lost you: coast to a stop. Busted you: park right behind you
      if (c.state === 'busted' && me) {
        const back = { x: me.x - Math.sin(me.yaw) * 6, z: me.z - Math.cos(me.yaw) * 6 };
        c.sp = Math.max(0, Math.min(c.sp, Math.hypot(back.x - c.x, back.z - c.z) * 1.5));
        c.yaw += wrap(Math.atan2(back.x - c.x, back.z - c.z) - c.yaw) * Math.min(1, dt * 2) * (c.sp > 0.5 ? 1 : 0);
      } else c.sp = Math.max(0, c.sp - 9 * dt);
      c.x += Math.sin(c.yaw) * c.sp * dt; c.z += Math.cos(c.yaw) * c.sp * dt;
    }
    c.mesh.position.set(c.x, 0, c.z);
    c.mesh.rotation.y = c.yaw;
    const on = Math.floor(performance.now() / 160) % 2 === 0;
    const { red, blue } = c.mesh.userData;
    red.material.opacity = on ? 1 : 0.12; blue.material.opacity = on ? 0.12 : 1;
    const d = me ? Math.hypot(me.x - c.x, me.z - c.z) : 99;
    // (once it's over, lost or busted, the siren winds down instead of wailing till the race ends)
    const loud = c.state === 'chase' ? Math.max(0.15, 1 - d / 70) : (c.state === 'busted' ? 0.5 : Math.max(0, 1 - d / 50)) * Math.max(0, 1 - (c.quiet = (c.quiet || 0) + dt) / (c.state === 'busted' ? 5 : 3));
    if (loud > 0.01 && !this.disposed) g.app.audio.siren?.(loud);
    else g.app.audio.sirenStop?.();
  }

  /** Unstuck button: put my cart back on the road (wrecked / home / busted stays that way). */
  unstuck() {
    const me = this.me;
    if (!me || me.crash || me.home || me.dnf || me.busted) return false;
    const p = side(Math.max(-40, me.z), -LANE);
    me.x = p.x; me.z = p.z; me.yaw = p.yaw; me.sp = 0; me.vy = 0; me.hy = 0;
    return true;
  }

  _crashState(c) {
    const h = hashId(c.pid + ':' + this.seed);
    c.crash = { t: 0, vy: 6, spin: (h < 0.5 ? -1 : 1) * (5 + (h * 8 % 4)), y: 0, vx: Math.sin(c.yaw) * c.sp * 0.35, vz: Math.cos(c.yaw) * c.sp * 0.35 };
  }

  _crash(c, mine, what) {
    this._crashState(c);
    this.game.hl(mine ? 65 : 50, `💥 ${this.game.playerName(c.pid)} crashed${what ? ' into ' + what : ''} on the way home`, { frames: 10 });
    if (mine) { this.crashAt = performance.now(); progress.bump('crashes'); if (this.cop?.state === 'chase') this.cop.state = 'lost'; }
    const g = this.game;
    const p = new THREE.Vector3(c.rx, 1, c.rz);
    g.particles.emit(p, 60, { speed: 6, up: 5, colors: ['#ffb02e', '#ff5a1f', '#ffe08a'], life: 0.9, gravity: 4, drag: 1.5, spread: 2 });
    g.particles.emit(p, 50, { speed: 2, up: 2.5, colors: ['#555555', '#777777', '#3a3a3a'], life: 2.5, gravity: -0.6, drag: 0.8, spread: 2 });
    g.shake = 0.8;
    g.app.audio.splash?.();
    const ch = g.chars.get(c.pid);
    if (ch) ch.blackout();
    if (mine) {
      g.net.send({ t: 'raceMove', x: r2(c.x), z: r2(c.z), yaw: r2(c.yaw), sp: 0, crash: true });
      g.net.send({ t: 'race', crash: true });
      g.bigText('WRECKED 💀', 'bad', `You hit ${what || 'something'}. Don't drink and drive.`);
      $('blackout')?.classList.add('on');
      setTimeout(() => $('blackout')?.classList.remove('on'), 3500);
    }
  }

  _crashAnim(c, ch, dt) {
    const k = c.crash;
    k.t += dt;
    if (k.y > 0 || k.vy > 0) {
      k.vy -= 14 * dt; k.y = Math.max(0, k.y + k.vy * dt);
      c.rx += k.vx * dt; c.rz += k.vz * dt;
      k.roll = (k.roll || 0) + k.spin * dt;
    } else {
      const target = Math.round((k.roll || 0) / (Math.PI / 2)) * (Math.PI / 2);
      k.roll += (target - k.roll) * Math.min(1, dt * 6);
    }
    c.mesh.position.set(c.rx, k.y + Math.abs(Math.sin(k.roll || 0)) * 0.55, c.rz);
    c.mesh.rotation.set(0, c.ryaw, k.roll || 0);
    if (ch) {
      // the driver is thrown clear
      const d = Math.min(1, k.t / 0.8);
      const sd = k.spin > 0 ? -1 : 1;
      const cy = Math.cos(c.ryaw), sy = Math.sin(c.ryaw);
      ch.root.position.set(c.rx + sd * cy * (0.3 + d * 3) + sy * d * 2, Math.max(0, Math.sin(d * Math.PI) * 2.2), c.rz - sd * sy * (0.3 + d * 3) + cy * d * 2);
      ch.root.rotation.set(0, c.ryaw + d * 2, 0);
      if (ch.state !== 'dead') ch.blackout();
    }
  }

  // who the camera follows: you, until you're done; then the leader still on the road
  _focus() {
    const me = this.me, now = performance.now();
    const done = !me || (me.crash && now - (this.crashAt || 0) > 3000) || (me.home && now - (this.homeAt || 0) > 3000) || (me.busted && now - (this.bustAt || 0) > 4500) || (me.busted && !this.bustAt) || (me.crash && !this.crashAt);
    if (!done) return me;
    let best = null;
    for (const c of this.cars.values()) if (c !== me && !c.crash && !c.home && !c.busted && (!best || c.rz > best.rz)) best = c;
    return best || me || [...this.cars.values()][0];
  }

  _camera(dt, L) {
    const g = this.game, cam = g.camera;
    const c = this._focus();
    if (!c) return;
    if (c !== this.camOn) { this.camOn = c; if (this.camPos && c !== this.me) this.camPos.lerp(new THREE.Vector3(c.rx, 4, c.rz - 10), 0.7); }
    const yaw = c.crash ? c.ryaw + c.crash.t * 0.4 : c.ryaw;
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const base = new THREE.Vector3(c.rx, 0, c.rz);
    const sp = Math.abs(c.sp || 0);
    // a cop right on your tail: lift the camera so you can see over the squad car
    const cop = this.cop, near = c === this.me && cop && cop.state !== 'lost' ? Math.max(0, Math.min(1, 1.4 - Math.hypot(cop.x - c.rx, cop.z - c.rz) / 14)) : 0;
    this.camLift = (this.camLift || 0) + (near - (this.camLift || 0)) * damp(3, dt);
    const desired = base.clone().addScaledVector(dir, c.crash ? -9 : -(6.5 + sp * 0.12 + this.camLift * 1)).add(new THREE.Vector3(0, c.crash ? 5 : 2.8 + sp * 0.03 + this.camLift * 6.5, 0));
    const look = base.clone().addScaledVector(dir, c.crash ? 0 : 8).add(new THREE.Vector3(0, 1.1, 0));
    if (!this.camPos) { this.camPos = desired.clone(); this.camLook = look.clone(); }
    this.camPos.lerp(desired, damp(5, dt));
    this.camLook.lerp(look, damp(7, dt));
    cam.position.copy(this.camPos);
    if (g.shake > 0) { g.shake = Math.max(0, g.shake - dt); cam.position.x += (Math.random() - 0.5) * g.shake; cam.position.y += (Math.random() - 0.5) * g.shake; }
    cam.lookAt(this.camLook);
    const tt = performance.now() / 1000;
    cam.rotateZ((Math.sin(tt * 0.7) * 0.6 + Math.sin(tt * 1.9) * 0.4) * 0.05 * L);
    g.world.setFocus(c.rx, 0, c.rz);
  }

  _hud(t) {
    const el = $('hud-race');
    const me = this.me;
    const g = this.game;
    const myHold = this.hold[this.myId] || 0;
    let html;
    if (me && t < myHold + 0.01 && !me.crash) {
      const place = me.grid + 1;
      const drunkMode = g.snap?.mode === 'race';
      const head = drunkMode
        ? (place === 1 ? '🥇 Pole position, you go first!' : `You're #${place} on the grid, you go ${myHold.toFixed(1)} s after the leader`)
        : place === 1 ? '🥇 You won the round, so you leave first!' : `You came #${place} in the round, so the leader gets a ${myHold.toFixed(1)} s head start on you`;
      html = `<div class="count">${t < 0 ? Math.ceil(-t) : '⏳ ' + Math.ceil(myHold - t)}</div><div class="sub">${t < 0 ? '🍺 Race your buddies home!' : 'Hold it…'} ${head}</div><div class="sub"><kbd>W</kbd> gas • <kbd>S</kbd> brake • <kbd>A</kbd>/<kbd>D</kbd> steer — watch the traffic. Crash and you die.</div>`;
    } else {
      const list = [...this.cars.values()].sort((a, b) => b.rz - a.rz);
      const place = me ? list.indexOf(me) + 1 : 0;
      const prog = me ? Math.max(0, Math.min(1, me.rz / LEN)) : 0;
      const watch = this.camOn && this.camOn !== me ? ` • 👀 ${escapeHtml(g.playerName(this.camOn.pid))}` : '';
      const left = this.maxS - t;
      const clock = me && !me.crash && !me.home && !me.dnf && left < 15 && left > 0 ? ` <span class="warn">⏰ ${Math.ceil(left)} s left</span>` : '';
      const status = (!me ? 'Spectating' : me.busted ? '🚔 Busted' : me.crash ? '💀 Wrecked' : me.home ? '🏠 Home safe' : me.dnf ? "🚧 Time's up" : `P${place}/${list.length} • ${Math.round(Math.abs(me.sp) * 3.6)} km/h`) + watch + clock;
      const dots = list.map((c) => `<i style="left:${Math.max(0, Math.min(100, (c.rz / LEN) * 100))}%;background:${g.playerColor(c.pid)}" class="${c.crash ? 'dead' : ''}"></i>`).join('');
      const cop = this.cop;
      const copRow = cop && cop.state === 'chase' && me && !me.home
        ? `<div class="row cops"><span class="warn">🚔 COPS! Lose them!</span> <span>${Math.round(cop.dist || 0)} m</span></div><div class="track copbar"><div class="fill" style="width:${Math.max(0, Math.min(100, ((cop.dist || 0) / COP_RANGE) * 100))}%;background:${cop.bust > 0.3 ? '#e8323c' : '#3d7bff'}"></div></div>`
        : '';
      html = copRow + `<div class="row"><b>${me && me.time != null ? me.time.toFixed(1) + ' s 🏁' : t < myHold + 1 ? 'GO!' : t.toFixed(1) + ' s'}</b> <span>${status}</span></div><div class="track"><div class="fill" style="width:${prog * 100}%"></div>${dots}<em>🏠</em></div>`;
    }
    if (html !== this._html) { this._html = html; el.innerHTML = html; }
  }

  showResults(results) {
    const g = this.game;
    const el = $('race-results');
    const medal = ['🥇', '🥈', '🥉'];
    let place = 0;
    el.innerHTML = '<div class="rr-title">🏁 Race Home Results</div>' + results.map((r) => {
      const ok = r.time != null;
      const m = ok ? medal[place++] || `${place}.` : '';
      return `<div class="rr-row"><span class="dot" style="background:${g.playerColor(r.playerId)}"></span><span class="nm">${m} ${escapeHtml(r.name)}</span><span>${ok ? r.time.toFixed(1) + ' s' : r.busted ? '🚔 Busted' : r.crash ? '💀 crashed' : '🚧 DNF'}</span></div>`;
    }).join('');
    el.classList.remove('hidden');
  }

  dispose() {
    const g = this.game;
    this.disposed = true;
    g.app.audio.sirenStop?.();
    this.group.traverse((o) => { if (o.isMesh || o.isPoints) o.geometry.dispose(); });
    this.group.parent?.remove(this.group);
    if (g.world.holeGroup) g.world.holeGroup.visible = true;
    if (this.prevCourse) g.world.applyTheme(this.prevCourse);
    $('hud').classList.remove('racing');
    $('hud-race').classList.add('hidden');
    $('race-results').classList.add('hidden');
  }
}

/** A black-and-white with a light bar (red / blue sprites, flashed in _copAnim). */
function buildCop() {
  const car = buildCar('#f4f4f4');
  const doors = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.42, 2.2), new THREE.MeshLambertMaterial({ color: '#111418' }));
  doors.position.set(0, 0.62, 0.1); car.add(doors);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.32), new THREE.MeshLambertMaterial({ color: '#222' }));
  bar.position.set(0, 1.8, -0.2); car.add(bar);
  const red = glowSprite('#ff2020', 2.4, 1), blue = glowSprite('#2a5cff', 2.4, 1);
  red.position.set(-0.4, 1.92, -0.2); blue.position.set(0.4, 1.92, -0.2);
  car.add(red, blue);
  car.userData.red = red; car.userData.blue = blue;
  return car;
}

function checker() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 16;
  const x = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 8, j * 8, 8, 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const r2 = (v) => Math.round(v * 100) / 100;
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
