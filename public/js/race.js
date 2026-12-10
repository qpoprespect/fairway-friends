// After the round: race your buddies home in the golf carts, at night, through the neighbourhood.
// The round's winner leaves first (head start by finishing place). Everyone's had a few, so the
// steering wanders. When the race starts a cop comes up behind you and rides your tail: crash into something
// (a tree, a house, a car...) or come to a stop and you're BUSTED. Cones you can plough through.
import * as THREE from 'three';
import { buildCart } from './roam.js';
import { animateCart } from './cartmesh.js';
import { radialTexture } from './world.js';
import { COURSE_MAP } from '/shared/courses.js';
import { progress } from './progress.js';
import { buildCar, CAR_KINDS, liteDevice } from './carmesh.js';
import { buildHouse, buildHome } from './housemesh.js';
import { showArrested as arrestScreen } from './arrest.js';
import { Boom } from './boom.js';

const $ = (id) => document.getElementById(id);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const HOME_SHOT_MS = 4800; // how long the camera stays with a cart that's home (the outside shot of the garage door)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const LEN = 720; // metres to home
export const HALF = 5; // road half width; +lat (left of the road direction) is the oncoming lane
export const LANE = 2.5;
const MAX_ROAD = 20, MAX_GRASS = 9, ACC = 7, BRAKE = 14;
const SEAT_Y = 0.62;
const LOOP = LEN + 260; // oncoming traffic loops over this stretch
const BUMP = 1.9; // two racers' carts closer than this bump each other
const MISS_HOUSE_M = 30.5; // 100 ft past your house and you're busted
const BOOST_K = 1.3, BOOST_S = 2.5, BOOST_KICK = 7, BOOST_R = 1.9; // speed pads: +30% top speed for 2.5 s, plus an instant shove
// the cops: they show up when the race starts and ride your tail. Basically stopped (under SLOW_SP) for SLOW_S seconds
// (after a short grace at the start) = busted. A real hit on anything hard (above BUMP_SP) or any traffic: the cart
// blows up (wrecked). Cones are fine.
const COP_GAP = 11, GRACE_S = 4, SLOW_SP = 1.5, SLOW_S = 1.75, BUMP_SP = 4;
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

export const NIGHT_SKY = Object.values(COURSE_MAP).find((c) => c.sky?.stars)?.sky || { top: '#050a1f', horizon: '#1b2a52', sunDir: [-0.35, 0.6, -0.55], sun: '#a9c2ff', sunI: 1.4, hemiSky: '#4a62a8', hemiGround: '#121a24', hemiI: 0.6, fog: '#101a33', fogD: 0.0016, stars: true };

// the drive home: a clear moonlit night. Bright enough that the road, lawns and trees show as colour (at the old 0.9 / 0.45 they rendered
// near-black and only the lit windows and lamps showed), while the lamps, headlights and windows still glow.
export const DRIVE_SKY = { ...NIGHT_SKY, sunI: 2.3, hemiSky: '#6f88cf', hemiGround: '#34443c', hemiI: 1.1, fogD: 0.004 };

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

// ---------------------------------------------------------------- street lights (made once, shared)
function joinGeo(geos) {
  const pos = [], nor = [];
  for (let g of geos) { g = g.index ? g.toNonIndexed() : g; for (const v of g.attributes.position.array) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
let LAMP = null;
/** A street light pole centred on its middle (5.5 m tall) with a curved arm and a flat luminaire reaching out along local +x. */
export function lampArt() {
  if (LAMP) return LAMP;
  const arm = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 2.4, 0), new THREE.Vector3(0, 3.0, 0), new THREE.Vector3(0.65, 3.05, 0), new THREE.Vector3(1.4, 2.84, 0));
  LAMP = {
    pole: joinGeo([
      new THREE.CylinderGeometry(0.075, 0.105, 5.5, 8),
      new THREE.CylinderGeometry(0.15, 0.2, 0.55, 8).translate(0, -2.5, 0), // the base
      new THREE.TubeGeometry(arm, 10, 0.04, 5),
      new THREE.BoxGeometry(1.0, 0.1, 0.38).translate(1.62, 2.8, 0), // the luminaire
      new THREE.BoxGeometry(0.55, 0.09, 0.26).translate(1.45, 2.9, 0), // its driver housing
    ]),
    lens: new THREE.BoxGeometry(0.84, 0.02, 0.28).translate(1.62, 2.735, 0),
    lensMat: new THREE.MeshBasicMaterial({ color: '#fff0cc' }),
    // a lamp seen from a distance: a tight white-hot core, a warm halo and a long faint falloff (a flat soft disc reads as a plastic ball)
    glow: (() => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d'), im = x.createImageData(128, 128);
      for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
        const r = Math.hypot(i - 63.5, j - 63.5) / 64, k = (j * 128 + i) * 4;
        const a = (0.95 * Math.exp(-Math.pow(r / 0.07, 2)) + 0.4 * Math.exp(-Math.pow(r / 0.2, 2)) + 0.17 * Math.exp(-Math.pow(r / 0.5, 1.6))) * Math.max(0, Math.min(1, (1 - r) / 0.3));
        const w = Math.min(1, r * 3);
        im.data[k] = 255; im.data[k + 1] = 244 - 52 * w; im.data[k + 2] = 214 - 120 * w; im.data[k + 3] = Math.min(1, a) * 255;
      }
      x.putImageData(im, 0, 0);
      return new THREE.CanvasTexture(c);
    })(),
  };
  return LAMP;
}
export function lampGlow(size, opacity) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampArt().glow, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1);
  return s;
}

// ---------------------------------------------------------------- speed pads (made once, shared)
const PADART = {};
function canvasMap(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function padArt() {
  if (PADART.plate) return PADART;
  // the pad itself: dark panel with a fine grip texture and a lit border, like a painted-and-lit road marking
  PADART.plate = canvasMap(116, 160, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#071c25'); g.addColorStop(0.5, '#0a2f3b'); g.addColorStop(1, '#071c25');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.strokeStyle = 'rgba(80,210,240,0.10)'; x.lineWidth = 1;
    for (let i = -h; i < w; i += 7) { x.beginPath(); x.moveTo(i, h); x.lineTo(i + h, 0); x.stroke(); }
    x.strokeStyle = '#3ee6ff'; x.lineWidth = 4; x.strokeRect(4, 4, w - 8, h - 8);
    x.strokeStyle = 'rgba(62,230,255,0.32)'; x.lineWidth = 2; x.strokeRect(12, 12, w - 24, h - 24);
    x.fillStyle = '#d8fcff';
    for (const [cx, cy] of [[4, 4], [w - 4, 4], [4, h - 4], [w - 4, h - 4]]) { x.beginPath(); x.arc(cx, cy, 5, 0, 6.3); x.fill(); }
  });
  // a chevron pointing down the canvas (that is forward along the road once the plane is laid flat), with a soft glow
  PADART.chev = canvasMap(128, 64, (x) => {
    x.shadowColor = '#2fe4ff'; x.shadowBlur = 9;
    const g = x.createLinearGradient(0, 4, 0, 56); g.addColorStop(0, '#effeff'); g.addColorStop(1, '#2bd6f0');
    x.fillStyle = g;
    x.beginPath(); x.moveTo(14, 8); x.lineTo(64, 36); x.lineTo(114, 8); x.lineTo(114, 22); x.lineTo(64, 52); x.lineTo(14, 22); x.closePath(); x.fill();
  });
  PADART.wall = canvasMap(8, 64, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(63,240,255,0)'); g.addColorStop(1, 'rgba(63,240,255,0.95)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  // the streak behind a boosting cart: brightest at the cart, fading out down its length, soft across
  PADART.trail = canvasMap(32, 128, (x, w, h) => {
    const im = x.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = Math.pow(j / (h - 1), 1.7), dx = (i - (w - 1) / 2) / (w / 2), k = (j * w + i) * 4;
      im.data[k] = 175 + 80 * a; im.data[k + 1] = 245; im.data[k + 2] = 255; im.data[k + 3] = 255 * a * Math.exp(-dx * dx * 3.4);
    }
    x.putImageData(im, 0, 0);
  });
  PADART.plateGeo = new THREE.PlaneGeometry(2.6, 3.6).rotateX(-Math.PI / 2);
  PADART.chevGeo = new THREE.PlaneGeometry(2.0, 1.0).rotateX(-Math.PI / 2);
  PADART.glowGeo = new THREE.PlaneGeometry(4.8, 6.2).rotateX(-Math.PI / 2);
  PADART.ringGeo = new THREE.RingGeometry(0.64, 0.68, 48).rotateX(-Math.PI / 2);
  // a thin raised steel frame round the pad
  const frame = new THREE.Shape(); frame.moveTo(-1.44, -1.94); frame.lineTo(1.44, -1.94); frame.lineTo(1.44, 1.94); frame.lineTo(-1.44, 1.94); frame.closePath();
  const hole = new THREE.Path(); hole.moveTo(-1.3, -1.8); hole.lineTo(-1.3, 1.8); hole.lineTo(1.3, 1.8); hole.lineTo(1.3, -1.8); hole.closePath(); frame.holes.push(hole);
  PADART.rimGeo = new THREE.ExtrudeGeometry(frame, { depth: 0.06, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  PADART.rimMat = new THREE.MeshLambertMaterial({ color: '#2b343b' });
  // two low walls of light along the long edges
  const wp = [], wi = [];
  for (const [n, x] of [[0, -1.2], [4, 1.2]]) { wp.push(x, 0.09, -1.75, x, 0.09, 1.75, x, 0.7, 1.75, x, 0.7, -1.75); wi.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  PADART.wallGeo = new THREE.BufferGeometry();
  PADART.wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  PADART.wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
  PADART.wallGeo.setIndex(wi);
  PADART.trailGeo = new THREE.PlaneGeometry(0.55, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2);
  return PADART;
}
const additive = (map, color, opacity) => new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

/** The drive home: road, houses, parked cars, street lights, trees, roadworks and traffic, added to `grp`.
 * Fills o.obstacles / o.works / o.traffic / o.buckets / o.stars / o.moon. Shared by the race and the menu backdrop. */
/** Merge every static mesh under `grp` that shares a look (material type, colours, texture) into one mesh,
 * so the neighbourhood is ~30 draw calls instead of ~700. Objects in `skip` (and their children) are left alone. */
export function mergeScenery(grp, skip) {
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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, LEN + 700), new THREE.MeshLambertMaterial({ color: '#35592b' }));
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
  ribbon(-HALF, HALF, 0.03, '#3c3e45');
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
      const lat = HALF + 13 + R() * 5;
      const p = side(z, sgn * lat);
      const house = buildHouse(R, { toWalk: lat - (HALF + 2.3) });
      const { group } = house;
      group.position.set(p.x, 0, p.z);
      group.rotation.y = p.yaw + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2); // front door toward the road
      grp.add(group); group.updateMatrixWorld(true);
      houses.push({ x: p.x, z: p.z });
      for (const ob of house.obs) { const w = group.localToWorld(new THREE.Vector3(ob.x, 0, ob.z)); o.obstacles.push({ x: w.x, z: w.z, r: ob.r, kind: 'house' }); }
      if (house.drive && R() < 0.55) { // a car in the driveway, nose in or nose out
        const pc = group.localToWorld(new THREE.Vector3(house.drive.x, 0, house.drive.z0 + 3.6));
        const pcol = carCols[Math.floor(R() * carCols.length)], pkind = CAR_KINDS[Math.floor(R() * CAR_KINDS.length)];
        const car = buildCar(pcol, false, { kind: pkind });
        car.position.set(pc.x, 0, pc.z); car.rotation.y = group.rotation.y + (R() < 0.5 ? 0 : Math.PI);
        grp.add(car);
        const fx = Math.sin(car.rotation.y), fz = Math.cos(car.rotation.y);
        const rec = { x: pc.x, z: pc.z, yaw: car.rotation.y, color: pcol, kind: pkind };
        for (const k of [-1.3, 0, 1.3]) o.obstacles.push({ x: pc.x + fx * k, z: pc.z + fz * k, r: 1.05, kind: 'parked car', car: rec });
      }
    }
  }
  // home: your house on the left of the road, a driveway to pull into and a garage that shuts behind you
  const HOME_WALK = 13, hLat = HALF + 2.3 + HOME_WALK;
  const home = buildHome(rng(o.seed ^ 77), { toWalk: HOME_WALK });
  const hp = side(LEN + 11, hLat);
  home.place(hp.x, hp.z, hp.yaw - Math.PI / 2);
  grp.add(home.group);
  o.house = home;
  houses.push({ x: hp.x, z: hp.z }); // (keeps the trees off your lawn and driveway)
  for (let k = 0; k < 5; k++) { const w = home.toWorld(home.drive.x, home.drive.z0 + (home.drive.z1 - home.drive.z0) * (k / 4)); houses.push({ x: w.x, z: w.z }); }
  for (const ob of home.obs) { const w = home.toWorld(ob.x, ob.z); o.obstacles.push({ x: w.x, z: w.z, r: ob.r, kind: 'your own house' }); }
  // street lights
  const L = lampArt(), poleMat = new THREE.MeshLambertMaterial({ color: '#3d4247' });
  const nLights = Math.ceil((LEN + 30) / 38) + 1;
  const poles = new THREE.InstancedMesh(L.pole, poleMat, nLights); // (poles, lenses and light pools are instanced: one draw call each, and one light can be knocked out of them)
  const lens = new THREE.InstancedMesh(L.lens, L.lensMat, nLights);
  const pool = new THREE.MeshBasicMaterial({ map: glowTex('#ffdca0'), color: '#ffdca0', transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
  const pools = new THREE.InstancedMesh(new THREE.CircleGeometry(6, 24), pool, nLights);
  let li = 0;
  for (let z = 10; z < LEN + 40; z += 38, li++) {
    const sgn = li % 2 ? 1 : -1;
    const p = side(z, sgn * (HALF + 1.2));
    const a = roadYaw(z), yaw = Math.atan2(-sgn * Math.sin(a), -sgn * Math.cos(a)); // (the arm reaches over the road)
    const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 2.75, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
    poles.setMatrixAt(li, m); lens.setMatrixAt(li, m);
    const lamp = side(z, sgn * (HALF - 0.4));
    const bulb = lampGlow(4.4, 0.9); bulb.position.set(lamp.x, 5.45, lamp.z); grp.add(bulb);
    pools.setMatrixAt(li, new THREE.Matrix4().compose(new THREE.Vector3(lamp.x, 0.07, lamp.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), new THREE.Vector3(1, 1, 1)));
    o.obstacles.push({ x: p.x, z: p.z, r: 0.25, kind: 'street light', inst: poles, lens, pools, pi: li, bulb, yaw });
  }
  poles.count = lens.count = pools.count = li; grp.add(poles, lens, pools);
  // trees in the yards and beyond (not inside houses)
  const NT = trees;
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.3, 2.4, 6), new THREE.MeshLambertMaterial({ color: '#4a3420' }), NT);
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(1.8, 4.6, 7), new THREE.MeshLambertMaterial({ color: '#173a1e' }), NT);
  trunk.castShadow = crown.castShadow = true;
  const treeInst = { trunk, crown };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  let nt = 0;
  for (let tries = 0; nt < NT && tries < NT * 5; tries++) {
    const z = -60 + R() * (LEN + 140);
    const lat = (R() < 0.5 ? -1 : 1) * (HALF + 4 + Math.pow(R(), 1.4) * 140);
    const p = side(z, lat);
    if (houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 9)) continue;
    if (Math.abs(lat) < HALF + 11 && R() < 0.6) continue; // keep front yards fairly open
    const s = 0.8 + R() * 0.7;
    trunk.setMatrixAt(nt, M.compose(new THREE.Vector3(p.x, 1.2 * s, p.z), Q, S.set(s, s, s)));
    crown.setMatrixAt(nt, M.compose(new THREE.Vector3(p.x, 4.4 * s, p.z), Q, S.set(s, s, s)));
    o.obstacles.push({ x: p.x, z: p.z, r: 0.45 * s + 0.4, kind: 'tree', inst: treeInst, ti: nt, s });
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
      o.obstacles.push({ x: p.x, z: p.z, r: 0.95, kind: 'hay bale', node: hay });
    }
  }
  // traffic (same on every screen: driven by race time). Each lane moves at one speed so cars never
  // drive through each other, and they ease over toward the centre line to get round the roadworks.
  // Your lane: a convoy of slow cars that all start up the road ahead of the grid, so nothing ever comes up
  // from behind the start line while people are still waiting to go.
  const vSame = 8 + R() * 2, vOn = -(12 + R() * 3);
  for (let i = 0; i < 5; i++) {
    const color = carCols[Math.floor(R() * carCols.length)], kind = CAR_KINDS[Math.floor(R() * CAR_KINDS.length)];
    const mesh = buildCar(color, true, { kind }); grp.add(mesh);
    o.traffic.push({ v: vSame, z0: 95 + i * 75 + R() * 20, lat: -LANE, mesh, color, kind, x: 0, z: 0, yaw: 0 });
  }
  for (let i = 0; i < 5; i++) {
    const color = carCols[Math.floor(R() * carCols.length)], kind = CAR_KINDS[Math.floor(R() * CAR_KINDS.length)];
    const mesh = buildCar(color, true, { kind }); grp.add(mesh);
    o.traffic.push({ v: vOn, s0: (i / 5) * LOOP + R() * 30, lat: LANE, mesh, color, kind, x: 0, z: 0, yaw: 0 });
  }
  // hundreds of little static meshes (walls, roofs, windows, poles, parked cars...) -> a few big ones
  mergeScenery(grp, new Set([...o.traffic.map((c) => c.mesh), ...o.obstacles.filter((ob) => ob.mesh || ob.node).map((ob) => ob.mesh || ob.node), o.moon, home.door]));
  // spatial buckets by z
  o.buckets = new Map();
  for (const ob of o.obstacles) {
    const b = Math.floor(ob.z / 10);
    for (const k of [b - 1, b, b + 1]) { if (!o.buckets.has(k)) o.buckets.set(k, []); o.buckets.get(k).push(ob); }
  }
}

// the moon: a pale disc with soft grey seas and a cool halo (a flat white sphere read as a ping-pong ball). A sprite 520 m across at ~2.6 km.
let MOON = null;
function moonSprite() {
  if (!MOON) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d');
    const halo = x.createRadialGradient(128, 128, 18, 128, 128, 128);
    halo.addColorStop(0, 'rgba(196,214,255,0.42)'); halo.addColorStop(0.3, 'rgba(160,188,255,0.14)'); halo.addColorStop(1, 'rgba(120,150,255,0)');
    x.fillStyle = halo; x.fillRect(0, 0, 256, 256);
    x.save(); x.beginPath(); x.arc(128, 128, 36, 0, Math.PI * 2); x.clip();
    const d = x.createRadialGradient(117, 115, 3, 128, 128, 36);
    d.addColorStop(0, '#fffef2'); d.addColorStop(0.75, '#efead6'); d.addColorStop(1, '#cdc8b0');
    x.fillStyle = d; x.fillRect(88, 88, 80, 80);
    let a = 20241208; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < 11; i++) {
      const px = 128 + (rnd() - 0.5) * 46, py = 128 + (rnd() - 0.5) * 46, pr = 5 + rnd() * 11, g = x.createRadialGradient(px, py, 0, px, py, pr);
      g.addColorStop(0, 'rgba(140,138,122,0.42)'); g.addColorStop(1, 'rgba(140,138,122,0)');
      x.fillStyle = g; x.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }
    x.restore();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    MOON = new THREE.SpriteMaterial({ map: t, fog: false, transparent: true, depthWrite: false });
  }
  const s = new THREE.Sprite(MOON);
  s.scale.set(520, 520, 1);
  return s;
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
  o.moon = moonSprite();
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
    // the convoy turns off after your house; with everyone lined up across the road at the start (Driving mode),
    // oncoming cars turn off before the start line until the pack has got going
    const gone = z > LEN + 90 || (o.clearStart && c.v < 0 && t < 6 && z < 30);
    c.off = gone;
    c.mesh.visible = !gone && !c.wrecked;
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
    g.world.applyTheme({ ...(this.prevCourse || {}), sky: DRIVE_SKY });
    buildScenery(this, grp, R, this.seed);
    this.boom = new Boom(g, grp, this.seed);
    // the boost rush: speed lines over the 3D view (made once, shown with --b)
    this._fov0 = g.camera.fov;
    this.linesEl = document.createElement('div');
    this.linesEl.className = 'boost-lines';
    (document.getElementById('blackout')?.parentNode || document.body).appendChild(this.linesEl);
    this._buildBoosts(grp, rng((this.seed ^ 0x5bd1e995) >>> 0));
    placeTraffic(this, (g.net.serverNow() - this.at) / 1000);
    // the grid: the round's winner on pole, then by finishing place, single file in your lane
    // (Driving mode: everyone side by side on one start line across the whole road, all going on GO, so it's fair)
    const abreast = g.snap?.mode === 'race' && this.racers.length > 1;
    this.clearStart = abreast;
    const n = this.racers.length, gap = n > 1 ? Math.max(2.0, Math.min(2.6, 8.4 / (n - 1))) : 0;
    this.racers.forEach((pid, i) => {
      const z = abreast ? 0 : -i * 6.5;
      const p = side(z, abreast ? ((n - 1) / 2 - i) * gap : -LANE);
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
    this.boom.warm(); // (the explosion's shaders compile now, in the countdown, not at the first crash)
  }

  // joining (or re-joining) mid-race: put everyone where the server last saw them
  _restore(r) {
    for (const c of this.cars.values()) {
      const p = r.pos?.[c.pid], res = r.results?.[c.pid];
      if (p) { c.x = c.rx = p.x; c.z = c.rz = p.z; c.yaw = c.ryaw = p.yaw; }
      if (res?.busted) { c.busted = true; c.sp = 0; }
      else if (res?.crash) { this._crashState(c); c.crash.t = 9; c.crash.vy = 0; c.crash.roll = Math.PI / 2; this.boom.cart(c, { instant: true, trim: this.game.playerColor(c.pid), seed: this._boomSeed(c) }); }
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
    this.house.update(dt);
    this._animBoosts(dt);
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
      const onRoad = Math.abs(lat) < HALF + 2.3 || this.house.onDrive(me.x, me.z); // (the driveway is paved too)
      this.boostT = Math.max(0, (this.boostT || 0) - dt);
      const boosting = this.boostT > 0;
      const max = (onRoad ? MAX_ROAD : MAX_GRASS) * (boosting ? BOOST_K : 1);
      if (fwd > 0) me.sp = Math.min(max, me.sp + ACC * (boosting ? 1.8 : 1) * dt * (me.sp > max ? 0 : 1));
      else if (fwd < 0) me.sp = Math.max(-4, me.sp - BRAKE * dt);
      else me.sp -= Math.sign(me.sp) * Math.min(Math.abs(me.sp), 3 * dt);
      if (me.sp > max) me.sp = Math.max(max, me.sp - 10 * dt);
      const tt = performance.now() / 1000;
      const wobble = L * 0.55 * (0.75 * Math.sin(tt * 1.15) + 0.45 * Math.sin(tt * 2.9 + 1)) * Math.min(1, Math.abs(me.sp) / 5);
      me.yaw += (turn + wobble) * 1.15 * Math.min(1, Math.abs(me.sp) / 6) * Math.sign(me.sp || 1) * dt;
      me.x += Math.sin(me.yaw) * me.sp * dt;
      me.z += Math.cos(me.yaw) * me.sp * dt;
      if (go) this._checkBoosts(me);
      me.x = Math.max(roadX(me.z) - 150, Math.min(roadX(me.z) + 150, me.x));
      me.z = Math.max(-60, me.z);
      // hit something? Cones: plough through them. Anything hard (a tree, a parked car, a house...): a gentle bump
      // just bounces you off, a real hit and the cart blows up
      for (const o of this.buckets.get(Math.floor(me.z / 10)) || []) {
        const dx = me.x - o.x, dz = me.z - o.z, d = Math.hypot(dx, dz), rr = o.r + 0.8;
        if (d >= rr || o.hit) continue;
        if (o.soft) { this._smash(me, o, dx); g.shake = Math.max(g.shake || 0, 0.2); continue; } // (the cone goes flying)
        const fast = Math.abs(me.sp) > BUMP_SP;
        me.x = o.x + (dx / (d || 1)) * rr; me.z = o.z + (dz / (d || 1)) * rr;
        g.shake = Math.max(g.shake || 0, fast ? 0.5 : 0.2); g.app.audio.wall?.(fast ? 0.8 : 0.4);
        if (fast) { this._wreck(`${o.kind.startsWith('your') ? '' : /^[aeiou]/.test(o.kind) ? 'an ' : 'a '}${o.kind}`, { o }); break; }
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
      // other cars on the road: any contact and the cart blows up
      if (!me.busted && !me.crash) {
        for (const c of this.traffic) {
          if (c.off || c.wrecked || Math.abs(c.z - me.z) > 8) continue;
          const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          const hit = [-1.4, 0, 1.4].some((k) => Math.hypot(me.x - (c.x + fx * k), me.z - (c.z + fz * k)) < 1.9);
          if (hit) {
            // which end of that car did you meet?
            const ahead = (me.x - c.x) * fx + (me.z - c.z) * fz > 0;
            g.shake = 0.8; g.app.audio.wall?.(1);
            this._wreck(c.v < 0 ? 'an oncoming car' : ahead ? 'a car that rear-ended you (keep moving!)' : 'the back of a car', { tc: c });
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
      if (!me.busted && !me.crash) this._cops(dt, t);
      // blew straight past your own house (100 ft past it): the cops have you
      if (!me.busted && !me.crash && !me.home && me.z > LEN + 11 + MISS_HOUSE_M) this._busted('missed your house');
      const mine = g.snap.race?.results?.[g.myId];
      if (mine?.arrested && !me.busted && !me.crash && !me.home) this._arrested(mine.by);
      if (this.house.inside(me.x, me.z) >= 1.2 && !me.crash && !me.busted) { // rolled into the garage: home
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
      if (me.home && this.house.inside(me.x, me.z) >= 0) {
        // in the garage: roll in far enough for the door to come down behind you, then stop (the walls hold you in)
        const dep = this.house.inside(me.x, me.z);
        me.sp = dep < 3.4 ? Math.max(me.sp, 2) : Math.max(0, me.sp - 26 * dt);
        if (dep > 2.8) this._shutGarage();
      } else me.sp = Math.max(0, me.sp - 8 * dt);
      me.x += Math.sin(me.yaw) * me.sp * dt; me.z += Math.cos(me.yaw) * me.sp * dt;
      if (me.home) this.house.clamp(me);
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
        if (res?.busted) { if (!c.busted) arrestScreen(g, { pid: c.pid, by: res.by, why: res.why, self: false }); c.busted = true; }
        else if (res && res.time != null) { if (!c.home) this.homeCut = { car: c, at: performance.now() }; c.home = true; }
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
        const steerA = animateCart(c.mesh, c.ryaw, c.sp || 0, dt);
        if (ch) {
          ch.steerAngle = steerA;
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
    // somebody's home: the garage door comes down on everyone's screen (your own comes down once you're parked inside)
    if (!this.house.closing && Object.values(results).some((r) => r.time != null)) {
      this.doorT = (this.doorT || 0) + dt;
      if (this.doorT > 1.6) this._shutGarage();
    }
    if (this.cop) this._copAnim(dt);
    this.boom.update(dt);
    this._boostFx(dt);
    this._camera(dt, L);
    this._hud(t);
  }

  /** Speed pads: a lit panel in a steel frame with chevrons that run down it, low walls of light and a glow on the road, every so
   * often in either lane (same spots for everyone: seeded). b.arrows are the chevrons; b.fl is the flash when you hit it. */
  _buildBoosts(grp, R) {
    this.boosts = [];
    const A = padArt(), lite = liteDevice();
    for (let z = 55 + R() * 25; z < LEN - 45; z += 55 + R() * 45) {
      let lat = [-LANE, LANE, 0][Math.floor(R() * 3)];
      const clash = (l) => this.works.some((w) => Math.abs(w.lane - l) < 2 && z > w.z0 - 6 && z < w.z1 + 6);
      if (clash(lat)) lat = -lat || LANE;
      if (clash(lat)) continue;
      const p = side(z, lat);
      const pad = new THREE.Group();
      const glow = new THREE.Mesh(A.glowGeo, additive(glowTex('#3ff0ff'), '#3ff0ff', 0.5)); glow.position.y = 0.045; pad.add(glow);
      const plate = new THREE.Mesh(A.plateGeo, new THREE.MeshBasicMaterial({ map: A.plate })); plate.position.y = 0.075; pad.add(plate);
      const rim = new THREE.Mesh(A.rimGeo, A.rimMat); pad.add(rim);
      const arrows = [];
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(A.chevGeo, additive(A.chev, '#ffffff', 0.9)); m.position.y = 0.09; pad.add(m); arrows.push(m);
      }
      let walls = null;
      if (!lite) { walls = new THREE.Mesh(A.wallGeo, additive(A.wall, '#ffffff', 0.55)); pad.add(walls); }
      const halo = glowSprite('#3ff0ff', 3.4, 0.3); halo.position.y = 0.55; pad.add(halo);
      const ring = new THREE.Mesh(A.ringGeo, additive(null, '#7ff4ff', 0)); ring.position.y = 0.1; ring.visible = false; pad.add(ring);
      pad.position.set(p.x, 0, p.z); pad.rotation.y = p.yaw;
      grp.add(pad);
      this.boosts.push({ x: p.x, z: p.z, pad, arrows, used: 0, plate, glow, walls, halo, ring, fl: 0 });
    }
  }

  _animBoosts(dt = 0.016) {
    const now = performance.now(), t = now / 1000;
    for (const b of this.boosts || []) {
      const idle = now >= b.used, dim = idle ? 1 : 0.3;
      b.fl = Math.max(0, b.fl - dt * 2.2);
      const n = b.arrows.length;
      // chevrons run down the pad in the direction of travel, fading in at the near end and out at the far one
      b.arrows.forEach((a, k) => {
        const ph = (t * (idle ? 1.1 : 0.45) + k / n) % 1;
        a.position.z = -1.45 + ph * 2.9;
        a.material.opacity = Math.min(1, dim * Math.pow(Math.sin(Math.PI * ph), 1.3) * (0.82 + 0.18 * Math.sin(t * 8 - k)) + b.fl * 0.4);
      });
      b.plate.material.color.setScalar(dim * (0.85 + 0.15 * Math.sin(t * 4 + b.z)) + b.fl * 1.2);
      b.glow.material.opacity = dim * (0.42 + 0.1 * Math.sin(t * 4 + b.z)) + b.fl * 0.5;
      if (b.walls) b.walls.material.opacity = dim * (0.45 + 0.15 * Math.sin(t * 5 + b.x)) + b.fl * 0.4;
      b.halo.material.opacity = dim * (0.26 + 0.06 * Math.sin(t * 4 + b.z)) + b.fl * 0.5;
      b.ring.visible = b.fl > 0.01;
      if (b.ring.visible) { const k = 1 + (1 - b.fl) * 3.4; b.ring.scale.set(k, 1, k); b.ring.material.opacity = b.fl * 0.9; }
    }
  }

  /** The rush while you're boosting: the view stretches (wider lens, camera drops back), speed lines streak in from the edges, the
   * cart trails two light streaks and glows blue underneath, and sparks fly off the back. */
  _boostFx(dt) {
    const g = this.game, me = this.me, cam = g.camera;
    const on = !!me && !me.crash && !me.home && !me.busted && !me.dnf && (this.boostT || 0) > 0;
    let e = this._boostE || 0;
    e = !me || me.crash || me.busted ? 0 : e + ((on ? 1 : 0) - e) * damp(on ? 9 : 3.5, dt);
    if (e < 0.003) e = 0;
    const was = this._boostE || 0;
    this._boostE = e;
    if (e === 0 && was === 0) return;
    const fov = this._fov0 + 12 * e;
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.linesEl) { this.linesEl.style.setProperty('--b', e.toFixed(3)); this.linesEl.classList.toggle('on', e > 0.01); }
    if (!me?.mesh) return;
    if (!this.trail) {
      const A = padArt(), grpT = new THREE.Group(), mk = (x) => { const m = new THREE.Mesh(A.trailGeo, additive(A.trail, '#ffffff', 0)); m.position.set(x, 0.32, -1.3); return m; };
      const under = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), additive(glowTex('#3ff0ff'), '#3ff0ff', 0)); under.rotation.x = -Math.PI / 2; under.position.set(0, 0.09, 0);
      this.trail = { group: grpT, streaks: [mk(-0.55), mk(0.55)], under };
      grpT.add(...this.trail.streaks, under); me.mesh.add(grpT);
    }
    const T = this.trail;
    T.group.visible = e > 0.01;
    if (!T.group.visible) return;
    const flick = 0.85 + 0.15 * Math.sin(performance.now() / 40);
    for (const m of T.streaks) { m.scale.z = (2.5 + 4.5 * e) * flick; m.material.opacity = Math.min(1, e * 1.05); }
    T.under.material.opacity = e * 0.55;
    if (on && Math.random() < dt * 60 * 0.6) {
      const sy = Math.sin(me.ryaw ?? me.yaw), cy = Math.cos(me.ryaw ?? me.yaw), sx = Math.random() < 0.5 ? -0.55 : 0.55;
      g.particles.emit(new THREE.Vector3(me.rx - sy * 1.3 + cy * sx, 0.3, me.rz - cy * 1.3 - sy * sx), 1, { speed: 1.6, up: 0.5, colors: ['#bff8ff', '#3ff0ff', '#ffffff'], life: 0.5, gravity: 0, drag: 1.6, spread: 1, shape: 'glow', size: 0.22 });
    }
  }

  _checkBoosts(me) {
    const now = performance.now();
    for (const b of this.boosts || []) {
      if (now < b.used || Math.abs(b.z - me.z) > 3 || Math.hypot(b.x - me.x, b.z - me.z) > BOOST_R) continue;
      b.used = now + 2500;
      b.fl = 1;
      this.boostT = BOOST_S;
      me.sp = Math.min(MAX_ROAD * BOOST_K, Math.max(me.sp, 0) + BOOST_KICK);
      const g = this.game;
      g.shake = Math.max(g.shake || 0, 0.2);
      g.particles.emit(new THREE.Vector3(b.x, 0.25, b.z), 28, { speed: 4.5, up: 3.5, colors: ['#bff8ff', '#3ff0ff', '#ffffff'], life: 0.75, gravity: 8, drag: 0.7, spread: 4, shape: 'glow', size: 0.24 });
      g.app.audio.boost?.();
      g.flash?.('⚡ BOOST!', 'good');
      break;
    }
  }

  _shutGarage() {
    if (this.house.closing) return;
    this.house.closeGarage(() => { this.game.app.audio.wall?.(0.6); this.game.shake = Math.max(this.game.shake || 0, 0.25); });
  }

  /** Ran into a cone: knock it flying (on your screen and, for a friend's cart, on everyone's). */
  _smash(me, o, dx) {
    o.hit = true;
    if (!me.remote) me.sp *= o.slow ?? 0.92;
    o.vx = Math.sin(me.yaw) * me.sp * 0.8 + (dx > 0 ? -2 : 2); o.vz = Math.cos(me.yaw) * me.sp * 0.8; o.vy = 4;
  }

  // ---------------------------------------------------------------- cops (each player's own)
  /** The cop comes up behind you when your race starts and follows you down the road. Crash into something hard, or sit
   *  under SLOW_SP (basically stopped) for SLOW_S seconds (after a short grace at the start, and after Unstuck): busted. */
  _cops(dt, t) {
    const g = this.game, me = this.me, go = this.hold[this.myId] || 0;
    if (!this.cop && t < Math.max(0, go - 1)) return; // (no cop during the countdown: it comes screaming in at the start)
    if (!this.cop) {
      const z = Math.max(-60, Math.min(me.z - 40, -this.racers.length * 6.5 - 30)), p = side(z, -LANE); // (back down the road, behind the whole grid)
      const mesh = buildCop();
      this.group.add(mesh);
      this.cop = { x: p.x, z: p.z, s: z, lat: -LANE, yaw: roadYaw(z), sp: 18, mesh, state: 'chase' };
      this.slowT = 0;
    }
    const c = this.cop;
    if (c.state !== 'chase') return;
    if (t >= go && !this.copSaid) { this.copSaid = true; g.flash?.("🚨 Here come the cops! Don't crash and don't stop", 'bad'); }
    // follow along the road, a few car lengths back, in your lane (it can't be shaken off — just don't give it a reason)
    {
      const want = Math.max(0, (me.z - COP_GAP - c.s) * 1.6 + Math.max(0, me.sp));
      c.sp += Math.max(-14 * dt, Math.min(10 * dt, Math.min(26, want) - c.sp));
      c.s += c.sp * dt;
      const lat = Math.max(-HALF + 1, Math.min(HALF - 1, me.x - roadX(me.z)));
      c.lat += (lat - c.lat) * damp(1.5, dt);
    }
    const p = side(c.s, c.lat);
    c.x = p.x; c.z = p.z; c.yaw = roadYaw(c.s);
    c.dist = Math.hypot(me.x - c.x, me.z - c.z);
    // too slow for too long: pulled over
    const grace = t < go + GRACE_S || performance.now() < (this.graceUntil || 0) || (me.z > LEN - 35 && me.z < LEN + 90); // (slowing down to turn into your driveway is fine)
    if (grace || me.sp >= SLOW_SP) this.slowT = Math.max(0, (this.slowT || 0) - dt * 2);
    else this.slowT = (this.slowT || 0) + dt;
    if (this.slowT >= SLOW_S) this._busted('stopped');
  }

  /** I hit something hard: the cart explodes (wrecked, out of the race). */
  _wreck(what, hit) {
    const me = this.me;
    if (!me || me.busted || me.home || me.crash) return;
    this._crash(me, true, what, hit);
    me.sp = 0;
  }

  _busted(why) {
    const g = this.game, me = this.me;
    if (me.busted || me.home || me.crash) return;
    if (!this.cop) this._cops(0, (g.net.serverNow() - this.at) / 1000); // (pulls up behind you)
    me.busted = true; me.sp = 0;
    this.bustAt = performance.now();
    this.slowT = 0;
    g.hl(70, `🚔 ${g.playerName(g.myId)} got busted (${why})`, { frames: 10 });
    if (this.cop) this.cop.state = 'busted';
    g.net.send({ t: 'raceMove', x: r2(me.x), z: r2(me.z), yaw: r2(me.yaw), sp: 0, crash: false });
    g.net.send({ t: 'race', busted: true, why });
    this.showArrested(null, why);
    g.flash?.(`🚔 BUSTED — you ${why}`, 'bad');
  }

  /** The full-screen arrest scene: you got busted, or somebody else got home first and called the cops. */
  showArrested(by, why) { arrestScreen(this.game, { pid: this.myId, by, why, self: true }); }

  /** Someone else got home first (multiplayer): the server already marked you arrested — just show it. */
  _arrested(by) {
    const g = this.game, me = this.me;
    if (!this.cop) this._cops(0, (g.net.serverNow() - this.at) / 1000);
    me.busted = true; me.sp = 0;
    this.bustAt = performance.now();
    if (this.cop) this.cop.state = 'busted';
    if (this.showArrested) this.showArrested(by); // full-screen arrest scene (graphics hook)
    else g.bigText('🚔 ARRESTED', 'bad', `${by || 'Someone'} made it home first and called the cops on you.`);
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
    this.graceUntil = performance.now() + 3500; this.slowT = 0; // (a moment to get going again before the cop cares)
    return true;
  }

  _crashState(c) {
    const h = hashId(c.pid + ':' + this.seed);
    c.crash = { t: 0, vy: 6, spin: (h < 0.5 ? -1 : 1) * (5 + (h * 8 % 4)), y: 0, vx: Math.sin(c.yaw) * c.sp * 0.35, vz: Math.cos(c.yaw) * c.sp * 0.35 };
  }

  _boomSeed(c) { return Math.floor(hashId(c.pid + ':' + this.seed) * 1e6); }

  _crash(c, mine, what, hit) {
    this._crashState(c);
    this.game.hl(mine ? 65 : 50, `💥 ${this.game.playerName(c.pid)} crashed${what ? ' into ' + what : ''} on the way home`, { frames: 10 });
    if (mine) { this.crashAt = performance.now(); progress.bump('crashes'); if (this.cop?.state === 'chase') this.cop.state = 'lost'; }
    const g = this.game;
    // 💥 the cart really blows apart (boom.js), and whatever it hit goes up with it
    const seed = this._boomSeed(c);
    this.boom.cart(c, { mine, trim: g.playerColor(c.pid), seed });
    this._blast(c, hit, seed);
    c.crash.vx = c.crash.vz = c.crash.vy = 0; // (the cart is in pieces now: nothing left to throw, so the camera stays on the wreck)
    g.app.audio.splash?.();
    const ch = g.chars.get(c.pid);
    if (ch) ch.blackout();
    if (mine) {
      g.net.send({ t: 'raceMove', x: r2(c.x), z: r2(c.z), yaw: r2(c.yaw), sp: 0, crash: true });
      g.net.send({ t: 'race', crash: true });
      g.bigText('WRECKED 💀', 'bad', `You hit ${what || 'something'}. Don't drink and drive.`);
      setTimeout(() => $('blackout')?.classList.add('on'), 1800); // (after you've seen it go up)
      setTimeout(() => $('blackout')?.classList.remove('on'), 5300);
    }
  }

  /** The blast takes the thing you hit with it, and throws or lights up what's close. (A friend's wreck: whatever was nearest.) */
  _blast(c, hit, seed) {
    const boom = this.boom, cx = c.rx, cz = c.rz;
    let tc = hit?.tc, ob = hit?.o;
    const near = this.buckets.get(Math.floor(cz / 10)) || [];
    if (!tc && !ob) {
      let bd = 4.5;
      for (const t of this.traffic) if (!t.off && !t.wrecked) { const d = Math.hypot(t.x - cx, t.z - cz); if (d < bd) { bd = d; tc = t; } }
      if (!tc) { bd = 3; for (const o of near) { if (o.soft || o.blown) continue; const d = Math.hypot(o.x - cx, o.z - cz) - o.r; if (d < bd) { bd = d; ob = o; } } }
    }
    if (tc && !tc.wrecked) {
      tc.wrecked = true; tc.mesh.visible = false;
      boom.car({ mesh: tc.mesh, x: tc.x, z: tc.z, yaw: tc.yaw, color: tc.color, kind: tc.kind, vx: Math.sin(tc.yaw) * tc.v, vz: Math.cos(tc.yaw) * tc.v }, { seed: seed + 1 });
    } else if (ob) {
      switch (ob.kind) {
        case 'tree': boom.tree(ob, cx, cz, { seed: seed + 2 }); break;
        case 'street light': boom.pole(ob, cx, cz, { seed: seed + 2 }); break;
        case 'hay bale': boom.hay(ob, { seed: seed + 2 }); break;
        case 'parked car': if (ob.car && !ob.car.blown) { ob.car.blown = true; boom.car(ob.car, { seed: seed + 2 }); } break;
        default: boom.house(ob, cx, cz, { seed: seed + 2 });
      }
    }
    // the blast wave: cones are thrown clear, trees and parked cars close by catch fire
    for (const o of near) {
      if (o === ob) continue;
      const d = Math.hypot(o.x - cx, o.z - cz);
      if (d > 10) continue;
      if (o.soft) { if (!o.hit && o.mesh) { this._smash({ sp: 16 - d, yaw: Math.atan2(o.x - cx, o.z - cz), remote: true }, o, o.x - cx); o.vy = 7 + (10 - d) * 0.5; } }
      else if (d < 6 && !o.blown && !o.lit && (o.kind === 'tree' || o.kind === 'parked car' || o.kind === 'hay bale')) { o.lit = true; boom.ignite(o.x, o.kind === 'tree' ? 3 : 0.9, o.z, 12 + (6 - d) * 3, o.kind === 'tree' ? 0.9 : 0.6); }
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
    const done = !me || (me.crash && now - (this.crashAt || 0) > 3000) || (me.home && now - (this.homeAt || 0) > HOME_SHOT_MS) || (me.busted && now - (this.bustAt || 0) > 4500) || (me.busted && !this.bustAt) || (me.crash && !this.crashAt);
    if (!done) return me;
    // a friend just got home: stay with them while the garage door comes down
    const cut = this.homeCut;
    if (cut && now - cut.at < HOME_SHOT_MS && cut.car !== me) return cut.car;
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
    let desired = base.clone().addScaledVector(dir, c.crash ? -9 : -(6.5 + sp * 0.12 + this.camLift * 1 + (c === this.me ? (this._boostE || 0) * 1.4 : 0))).add(new THREE.Vector3(0, c.crash ? 5 : 2.8 + sp * 0.03 + this.camLift * 6.5, 0));
    let look = base.clone().addScaledVector(dir, c.crash ? 0 : 8).add(new THREE.Vector3(0, 1.1, 0));
    // home: don't follow the cart into the garage (all you'd see is the back wall) - pull out to the footpath and watch the door come down
    if (c.home && !c.crash) {
      if (this.shotOn !== c) { this.shotOn = c; this.shotT = 0; }
      this.shotT += dt;
      const s = this.house.shot();
      desired = s.pos.lerp(s.look, Math.min(0.2, this.shotT * 0.035)); // a slow push-in
      look = s.look;
    } else this.shotOn = null;
    const hk = this.shotOn ? 0.5 : 1; // (the cut-away eases out rather than snapping)
    if (!this.camPos) { this.camPos = desired.clone(); this.camLook = look.clone(); }
    this.camPos.lerp(desired, damp(5 * hk, dt));
    this.camLook.lerp(look, damp(7 * hk, dt));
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
        ? (myHold > 0 ? `You're #${place} on the grid, you go ${myHold.toFixed(1)} s after the leader` : this.racers.length > 1 ? '🏁 Everyone starts on the same line. Floor it on GO!' : '🏁 Floor it on GO!')
        : place === 1 ? '🥇 You won the round, so you leave first!' : `You came #${place} in the round, so the leader gets a ${myHold.toFixed(1)} s head start on you`;
      html = `<div class="count">${t < 0 ? Math.ceil(-t) : '⏳ ' + Math.ceil(myHold - t)}</div><div class="sub">${t < 0 ? '🍺 Race your buddies home!' : 'Hold it…'} ${head}</div><div class="sub"><kbd>W</kbd> gas • <kbd>S</kbd> brake • <kbd>A</kbd>/<kbd>D</kbd> steer — ⚡ drive over the glowing blue arrows for a speed boost • 💥 hit anything and your cart blows up (cones are fine) • 🚔 the cops ride your tail: slow down and you're busted.</div>`;
    } else {
      const list = [...this.cars.values()].sort((a, b) => b.rz - a.rz);
      const place = me ? list.indexOf(me) + 1 : 0;
      const prog = me ? Math.max(0, Math.min(1, me.rz / LEN)) : 0;
      const watch = this.camOn && this.camOn !== me ? ` • 👀 ${escapeHtml(g.playerName(this.camOn.pid))}` : '';
      const left = this.maxS - t;
      const clock = me && !me.crash && !me.home && !me.dnf && left < 15 && left > 0 ? ` <span class="warn">⏰ ${Math.ceil(left)} s left</span>` : '';
      const status = (!me ? 'Spectating' : me.busted ? '🚔 Busted' : me.crash ? '💀 Wrecked' : me.home ? '🏠 Home safe' : me.dnf ? "🚧 Time's up" : `P${place}/${list.length} • ${Math.round(Math.abs(me.sp) * 2.237)} mph`) + watch + clock;
      const dots = list.map((c) => `<i style="left:${Math.max(0, Math.min(100, (c.rz / LEN) * 100))}%;background:${g.playerColor(c.pid)}" class="${c.crash ? 'dead' : ''}"></i>`).join('');
      const cop = this.cop;
      const copRow = cop && cop.state === 'chase' && me && !me.home
        ? (this.slowT || 0) > 0.05
          ? `<div class="row cops"><span class="warn">🚨 KEEP MOVING or you're busted!</span></div><div class="track copbar"><div class="fill" style="width:${Math.min(100, ((this.slowT || 0) / SLOW_S) * 100)}%;background:#e8323c"></div></div>`
          : `<div class="row cops"><span class="warn">🚔 Cop on your tail</span> <span>don't crash • don't stop</span></div>`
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
    el.classList.toggle('low', !!this.shotOn); // (down at the bottom while the camera's watching the garage door, so it doesn't sit on top of it)
    el.classList.remove('hidden');
  }

  dispose() {
    const g = this.game;
    this.disposed = true;
    this.boom?.dispose();
    this.linesEl?.remove();
    if (this._fov0 && g.camera.fov !== this._fov0) { g.camera.fov = this._fov0; g.camera.updateProjectionMatrix(); }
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
  const car = buildCar('#f4f4f4', true, { kind: 'sedan', cop: true });
  // light bar on the roof: a dark base with a red half and a blue half, and a glow that gets flashed in _copAnim
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.3), new THREE.MeshLambertMaterial({ color: '#181a1d' }));
  bar.position.set(0, 1.46, -0.22);
  const lens = (c, x) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.26), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6) })); m.position.set(x, 1.53, -0.22); return m; };
  car.add(bar, lens('#ff2a2a', -0.28), lens('#2f62ff', 0.28));
  const red = glowSprite('#ff2020', 2.4, 1), blue = glowSprite('#2a5cff', 2.4, 1);
  red.position.set(-0.4, 1.6, -0.22); blue.position.set(0.4, 1.6, -0.22);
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
