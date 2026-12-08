// The houses on the drive home. Real-looking little suburban houses instead of a box with a cone on it:
// clapboard / brick / stucco walls on a plinth, gable roofs with overhangs and shingles, framed windows with curtains
// glowing at night, a front door under a porch, a garage wing with a panelled door, a driveway, a path, hedges and a
// mailbox. buildHome() is the finish house: bigger, with a double garage whose roll-up door really works.
import * as THREE from 'three';
import { glowSprite, rng } from './race.js';
import { radialTexture } from './world.js';

const SRGB = THREE.SRGBColorSpace;
const PI = Math.PI;
const pick = (R, a) => a[Math.floor(R() * a.length)];

// ------------------------------------------------------------------ textures + materials (made once, shared)
const CACHE = {};
const memo = (key, make) => (CACHE[key] ||= make());
const shade = (hex, l, s = 0) => '#' + new THREE.Color(hex).offsetHSL(0, s, l).getHexString();
function canvasTex(w, h, draw, { repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = SRGB; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const lam = (key, p) => memo('L' + key, () => new THREE.MeshLambertMaterial(p));
const bas = (key, p) => memo('B' + key, () => new THREE.MeshBasicMaterial(p));

const WALL_TILE = { siding: [1.2, 1.2], brick: [1.0, 0.5], stucco: [2, 2] };
function wallMat(style, hex) {
  return memo(`wall${style}${hex}`, () => {
    const map = canvasTex(128, 128, (x, w, h) => {
      const R = rng(hex.charCodeAt(1) * 31 + style.length);
      x.fillStyle = hex; x.fillRect(0, 0, w, h);
      if (style === 'siding') {
        const n = 8, bh = h / n;
        for (let i = 0; i < n; i++) {
          x.fillStyle = shade(hex, 0.05); x.fillRect(0, i * bh, w, 2);
          x.fillStyle = shade(hex, -0.16); x.fillRect(0, (i + 1) * bh - 4, w, 4);
          x.fillStyle = shade(hex, -0.06); x.fillRect(0, (i + 1) * bh - 5, w, 1);
        }
      } else if (style === 'brick') {
        const rows = 8, bh = h / rows, bw = w / 2;
        x.fillStyle = '#b9b4a8'; x.fillRect(0, 0, w, h);
        for (let r = 0; r < rows; r++) for (let c = -1; c < 3; c++) {
          const off = (r % 2) * (bw / 2);
          x.fillStyle = shade(hex, (R() - 0.5) * 0.12, (R() - 0.5) * 0.1);
          x.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
        }
      } else { // stucco: a little noise
        for (let i = 0; i < 900; i++) { x.fillStyle = shade(hex, (R() - 0.5) * 0.08); x.fillRect(R() * w, R() * h, 2, 2); }
      }
    });
    return new THREE.MeshLambertMaterial({ map });
  });
}
function roofMat(hex) {
  return memo('roof' + hex, () => {
    const map = canvasTex(128, 128, (x, w, h) => {
      const R = rng(hex.charCodeAt(2) * 17);
      x.fillStyle = shade(hex, -0.06); x.fillRect(0, 0, w, h);
      const rows = 8, rh = h / rows, tw = 16;
      for (let r = 0; r < rows; r++) for (let c = -1; c < w / tw + 1; c++) {
        const off = (r % 2) * (tw / 2);
        x.fillStyle = shade(hex, (R() - 0.5) * 0.09);
        x.fillRect(c * tw + off + 1, r * rh, tw - 2, rh - 2);
        x.fillStyle = 'rgba(0,0,0,0.28)'; x.fillRect(c * tw + off + 1, r * rh + rh - 3, tw - 2, 2);
      }
    });
    return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide });
  });
}
function windowMat(kind) {
  return memo('win' + kind, () => {
    const map = canvasTex(64, 80, (x, w, h) => {
      const lit = kind !== 'dark';
      const g = x.createLinearGradient(0, 0, 0, h);
      if (kind === 'tv') { g.addColorStop(0, '#9cc4ff'); g.addColorStop(1, '#4f7fcf'); }
      else if (lit) { g.addColorStop(0, '#ffe7ae'); g.addColorStop(1, '#f2a94e'); }
      else { g.addColorStop(0, '#1b2638'); g.addColorStop(1, '#0c121b'); }
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      if (kind === 'warm1' || kind === 'warm2') { // curtains pulled to the sides
        x.fillStyle = kind === 'warm1' ? 'rgba(168,86,52,0.85)' : 'rgba(86,110,150,0.8)';
        x.fillRect(0, 0, 15, h); x.fillRect(w - 15, 0, 15, h);
        x.fillStyle = 'rgba(0,0,0,0.18)'; for (let i = 3; i < 15; i += 4) { x.fillRect(i, 0, 1, h); x.fillRect(w - 1 - i, 0, 1, h); }
        x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, 0, w, 9);
      }
      if (kind === 'dark') { x.fillStyle = 'rgba(160,190,235,0.10)'; x.beginPath(); x.moveTo(8, h); x.lineTo(30, 0); x.lineTo(42, 0); x.lineTo(20, h); x.fill(); }
      if (kind === 'tv') { x.fillStyle = 'rgba(20,28,48,0.55)'; x.fillRect(10, 52, 44, 28); x.fillStyle = 'rgba(20,28,48,0.4)'; x.fillRect(0, 70, w, 10); }
      x.fillStyle = '#f1eee6'; x.fillRect(w / 2 - 1.5, 0, 3, h); x.fillRect(0, h * 0.42, w, 3); // mullions
    }, { repeat: false });
    return new THREE.MeshBasicMaterial({ map });
  });
}
function garageDoorMat(hex) {
  return memo('gdoor' + hex, () => {
    const map = canvasTex(128, 64, (x, w, h) => {
      x.fillStyle = hex; x.fillRect(0, 0, w, h);
      const rows = 4, rh = h / rows;
      for (let r = 0; r < rows; r++) {
        x.fillStyle = shade(hex, -0.2); x.fillRect(0, r * rh, w, 2);
        x.fillStyle = shade(hex, 0.07); x.fillRect(0, r * rh + 2, w, 1);
        for (let c = 0; c < 4; c++) { // raised panels
          x.strokeStyle = shade(hex, -0.12); x.lineWidth = 1.5; x.strokeRect(c * (w / 4) + 4, r * rh + 5, w / 4 - 8, rh - 9);
        }
      }
      x.fillStyle = 'rgba(20,30,46,0.9)'; // a row of little windows in the top panel
      for (let c = 0; c < 4; c++) x.fillRect(c * (w / 4) + 7, 6, w / 4 - 14, rh - 12);
    }, { repeat: false });
    return new THREE.MeshLambertMaterial({ map, emissive: '#15120e' });
  });
}
function concreteMat(hex = '#8a8b86') {
  return memo('conc' + hex, () => {
    const map = canvasTex(128, 128, (x, w, h) => {
      const R = rng(7);
      x.fillStyle = hex; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 1400; i++) { x.fillStyle = shade(hex, (R() - 0.5) * 0.07); x.fillRect(R() * w, R() * h, 2, 2); }
    });
    return new THREE.MeshLambertMaterial({ map });
  });
}
const glowFloor = (color) => memo('glowF' + color, () => new THREE.MeshBasicMaterial({ map: radialTexture(color), color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));

// ------------------------------------------------------------------ geometry helpers
/** a box whose UVs are in metres, so brick / siding keep their real size however the wall is cut */
function boxGeo(w, h, d, tw, th) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, (uv.getX(i) * dims[f][0]) / tw, (uv.getY(i) * dims[f][1]) / th); }
  return g;
}
function addBox(g, mat, w, h, d, x, y, z, tile = [1, 1], cast = false) {
  const m = new THREE.Mesh(boxGeo(w, h, d, tile[0], tile[1]), mat);
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; g.add(m); return m;
}
function tris(pos, uvs) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
/** a gable roof: ridge along x, slopes toward +-z. Walls end at y = 0, the eaves overhang by ov (front/back) and ovs (ends). */
function gableRoof(w, d, rise, ov, ovs, tile = 1.1) {
  const x0 = -w / 2 - ovs, x1 = w / 2 + ovs, zf = d / 2 + ov, yE = -(ov * rise) / (d / 2);
  const len = Math.hypot(zf, rise - yE), W = x1 - x0;
  const p = [], u = [];
  const q = (a, b, c) => { for (const [X, Y, Z, U, V] of [a, b, c]) { p.push(X, Y, Z); u.push(U, V); } };
  const uw = W / tile, ul = len / tile;
  // front slope (A, B, D, C) / back slope mirrored
  q([x0, yE, zf, 0, 0], [x1, yE, zf, uw, 0], [x1, rise, 0, uw, ul]); q([x0, yE, zf, 0, 0], [x1, rise, 0, uw, ul], [x0, rise, 0, 0, ul]);
  q([x0, yE, -zf, 0, 0], [x0, rise, 0, 0, ul], [x1, rise, 0, uw, ul]); q([x0, yE, -zf, 0, 0], [x1, rise, 0, uw, ul], [x1, yE, -zf, uw, 0]);
  return tris(p, u);
}
function gableEnd(d, rise, x, dir, tile) { // the triangle of wall under the roof at an end of the house
  const p = [], u = [];
  const pts = [[x, 0, -d / 2, 0, 0], [x, rise, 0, d / 2 / tile, rise / tile], [x, 0, d / 2, d / tile, 0]];
  const o = dir > 0 ? pts : pts.slice().reverse();
  for (const [X, Y, Z, U, V] of o) { p.push(X, Y, Z); u.push(U + 0, V); }
  return tris(p, u);
}
function frontGable(w, rise, z, tile) { // the triangle above a garage / porch front, facing +z
  const p = [-w / 2, 0, z, w / 2, 0, z, 0, rise, z], u = [0, 0, w / tile, 0, w / 2 / tile, rise / tile];
  return tris(p, u);
}

// ------------------------------------------------------------------ one house
const WALLS = ['#e9dcc3', '#c9d6df', '#e6c9b0', '#d9e4c8', '#f0e2e2', '#cbbfa8', '#b7c4d6', '#d8cdb4'];
const BRICKS = ['#9a4a36', '#8a5a40', '#a0583a', '#7d4a3c', '#b0674a'];
const STUCCOS = ['#e8dcc4', '#d9d2c0', '#cfc7b4', '#e3cfae'];
const ROOFS = ['#4a2d25', '#3b3f46', '#4b3527', '#2f3a45', '#51342b', '#5a2d3c'];
const DOORS = ['#4a2f1a', '#1f3a5a', '#7a2a22', '#2e4a36', '#2a2a2a', '#6a4a1c'];
const GARAGE = ['#e9e6dc', '#cfd3d6', '#d8cdb4', '#6b4a32', '#e7e0cf'];
const SHUTTERS = ['#23402c', '#1f3350', '#6a231f', '#2a2a2e'];
const HEDGES = ['#244a2c', '#2d5a33', '#1f4025', '#335f30'];
const TRIM = '#f1efe8';

/**
 * @param R     seeded random
 * @param o     { toWalk: distance from the house centre to the sidewalk edge (the driveway runs that far),
 *                home: build the finish house (bigger, double garage with a working door) }
 * @returns { group, r, obs[{x,z,r}] (local), drive: {x, z0, z1, w}, door?, ... }
 */
export function buildHouse(R, o = {}) {
  const home = !!o.home;
  const g = new THREE.Group();
  const w = home ? 11.6 : 8.4 + R() * 3.4, d = home ? 8.8 : 6.8 + R() * 2.6;
  const two = home ? true : R() < 0.35;
  const wallH = two ? 5.5 : 3.0;
  const style = home ? 'brick' : pick(R, ['siding', 'siding', 'brick', 'stucco', 'siding']);
  const wallHex = style === 'brick' ? pick(R, BRICKS) : style === 'stucco' ? pick(R, STUCCOS) : pick(R, WALLS);
  const walls = wallMat(style, wallHex), tile = WALL_TILE[style];
  const roofHex = pick(R, ROOFS), roof = roofMat(roofHex);
  const trim = lam('trim' + TRIM, { color: TRIM });
  const wingSide = home ? -1 : R() < 0.5 ? -1 : 1;
  const hasGarage = home || R() < 0.75;
  const gwid = home ? 6.4 : hasGarage ? (R() < 0.35 ? 5.8 : 3.7) : 0;
  const zFront = d / 2;
  const gFront = zFront + 0.4, gd = d - 0.1; // garage door plane + depth of the wing
  const gx = wingSide * (w / 2 + gwid / 2 - 0.15);
  const obs = [{ x: 0, z: 0, r: Math.max(w, d) * 0.55 }];

  // plinth + main block
  addBox(g, lam('plinth', { color: '#6f706c' }), w + 0.14, 0.4, d + 0.14, 0, 0.2, 0);
  addBox(g, walls, w, wallH, d, 0, wallH / 2, 0, tile, true);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(g, trim, 0.12, wallH, 0.12, sx * (w / 2), wallH / 2, sz * (d / 2)); // corner boards
  if (two) addBox(g, trim, w + 0.1, 0.14, d + 0.1, 0, 2.95, 0); // belly band between the storeys

  // main roof (ridge along the width) + gable ends + eave fascia
  const pitch = 0.4 + R() * 0.16, rise = (d / 2 + 0.55) * pitch;
  const roofGroup = new THREE.Group(); roofGroup.position.y = wallH; g.add(roofGroup);
  const rm = new THREE.Mesh(gableRoof(w, d, rise, 0.55, 0.4), roof); rm.castShadow = true; roofGroup.add(rm);
  for (const sx of [-1, 1]) { const ge = new THREE.Mesh(gableEnd(d, rise * (d / 2) / (d / 2), sx * (w / 2 + 0.002), sx, tile[0]), walls); roofGroup.add(ge); }
  for (const sz of [-1, 1]) addBox(roofGroup, trim, w + 0.9, 0.12, 0.06, 0, -(0.55 * rise) / (d / 2) - 0.02, sz * (d / 2 + 0.55));
  if (!home && R() < 0.5 || home) { // chimney
    const cx = (home ? 1 : pick(R, [-1, 1])) * w * 0.28;
    const hh = rise + 1.5;
    addBox(roofGroup, wallMat('brick', '#8a4a38'), 0.85, hh, 0.95, cx, hh / 2 - 0.5, -d * 0.12, WALL_TILE.brick, true);
    addBox(roofGroup, lam('cap', { color: '#8d8d88' }), 1.05, 0.14, 1.15, cx, hh - 0.43, -d * 0.12);
  }

  // ---- garage wing: lower, with its own front-facing gable
  const door = {};
  if (hasGarage) {
    const gh = 2.95, gzc = (gFront + (gFront - gd)) / 2, gback = gFront - gd;
    if (!home) addBox(g, lam('plinth', { color: '#6f706c' }), gwid + 0.14, 0.4, gd + 0.14, gx, 0.2, gzc); // (the finish garage is open at the front: no kerb across the doorway)
    const ow = home ? gwid - 1.0 : gwid - 0.9, oh = home ? 2.55 : 2.25; // the door opening
    if (!home) {
      addBox(g, walls, gwid, gh, gd, gx, gh / 2, gzc, tile, true);
      const dm = new THREE.Mesh(new THREE.PlaneGeometry(ow, oh), garageDoorMat(pick(R, GARAGE)));
      dm.position.set(gx, oh / 2 + 0.02, gFront + 0.03); g.add(dm);
    } else {
      // hollow: floor, back wall, side walls, ceiling, and the front wall with the opening cut out
      const t = 0.22;
      const inside = bas('gin', { color: '#8a8070' }), inBack = bas('gback', { color: '#a69a82' }), inFloor = bas('gfloor', { color: '#625d54' }), inCeil = bas('gceil', { color: '#756e60' });
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(gwid - 2 * t, gd - t), inFloor); fl.rotation.x = -PI / 2; fl.position.set(gx, 0.04, gzc + t / 2 - 0.0); g.add(fl);
      const bw = new THREE.Mesh(new THREE.PlaneGeometry(gwid - 2 * t, gh), inBack); bw.position.set(gx, gh / 2, gback + t + 0.002); g.add(bw);
      for (const sx of [-1, 1]) {
        const sw = new THREE.Mesh(new THREE.PlaneGeometry(gd - t, gh), inside); sw.rotation.y = -sx * PI / 2; sw.position.set(gx + sx * (gwid / 2 - t - 0.002), gh / 2, gzc + t / 2); g.add(sw);
        addBox(g, walls, t, gh, gd, gx + sx * (gwid / 2 - t / 2), gh / 2, gzc, tile, true); // outer side wall
      }
      addBox(g, walls, gwid, gh - oh, t, gx, oh + (gh - oh) / 2, gFront - t / 2, tile, true); // lintel
      for (const sx of [-1, 1]) addBox(g, walls, (gwid - ow) / 2 - t, gh, t, gx + sx * (ow / 2 + ((gwid - ow) / 2 - t) / 2), gh / 2, gFront - t / 2, tile, true); // jambs
      addBox(g, walls, gwid, gh - 0.0, t, gx, gh / 2, gback + t / 2, tile, true); // back
      addBox(g, lam('gc', { color: '#d9d4c6' }), gwid, 0.12, gd, gx, gh + 0.06 - 0.12, gzc); // ceiling slab
      const cl = new THREE.Mesh(new THREE.PlaneGeometry(gwid - 2 * t, gd - t), inCeil); cl.rotation.x = PI / 2; cl.position.set(gx, gh - 0.14, gzc + t / 2); g.add(cl);
      // the room's light and a few things to park next to
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.14), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff3d0').multiplyScalar(2.5) })); tube.position.set(gx, gh - 0.18, gzc); g.add(tube);
      const gl = glowSprite('#ffe6b0', 3.4, 0.55); gl.position.set(gx, gh - 0.5, gzc); g.add(gl);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(3.4, 24), glowFloor('#ffdca0')); pool.rotation.x = -PI / 2; pool.position.set(gx, 0.06, gzc); pool.scale.set(0.9, 1.4, 1); g.add(pool);
      const spill = new THREE.Mesh(new THREE.CircleGeometry(4, 24), glowFloor('#ffdca0')); spill.rotation.x = -PI / 2; spill.position.set(gx, 0.075, gFront + 2.5); spill.scale.set(1, 1.3, 1); g.add(spill);
      const shelf = lam('shelf', { color: '#4d4f55' }), cb = lam('cb', { color: '#a77f4e' }), cb2 = lam('cb2', { color: '#c9a56a' });
      for (const sx of [-1, 1]) {
        addBox(g, shelf, 0.5, 1.9, 2.4, gx + sx * (gwid / 2 - t - 0.3), 0.95, gback + 2.2);
        for (let k = 0; k < 3; k++) addBox(g, k % 2 ? cb : cb2, 0.4, 0.4, 0.6, gx + sx * (gwid / 2 - t - 0.3), 0.72 + k * 0.55, gback + 1.5 + (k % 2) * 0.6);
      }
      addBox(g, lam('bench', { color: '#7a5a38' }), 1.6, 0.9, 0.6, gx, 0.45, gback + t + 0.5);
      // the door itself: roll-up sections on a track, animated (see closeGarage)
      const grp = new THREE.Group(); grp.position.set(gx, 0, gFront - 0.1); g.add(grp);
      const secs = 6, sh = oh / secs, dmat = lam('slat', { color: '#e7e1d2', emissive: '#3a352b' }), gmat = lam('slatw', { color: '#17202c', emissive: '#080c12' }), rib = lam('slatr', { color: '#bdb7a8', emissive: '#27231c' });
      const slats = [];
      for (let i = 0; i < secs; i++) {
        const s = new THREE.Group();
        s.add(new THREE.Mesh(new THREE.BoxGeometry(ow, sh * 0.96, 0.07), dmat));
        const gr = new THREE.Mesh(new THREE.BoxGeometry(ow, 0.025, 0.09), rib); gr.position.y = -sh * 0.46; s.add(gr);
        if (i === secs - 1) for (let k = 0; k < 4; k++) { const wn = new THREE.Mesh(new THREE.BoxGeometry(ow / 4 - 0.35, sh * 0.5, 0.09), gmat); wn.position.set(-ow * 0.375 + k * (ow / 4), 0, 0); s.add(wn); }
        s.userData.c = (i + 0.5) * sh; grp.add(s); slats.push(s);
      }
      door.group = grp; door.slats = slats; door.oh = oh; door.ow = ow; door.e = 0; door.target = 0; door.depth = gd - 0.8;
      // door frame
      addBox(g, trim, ow + 0.3, 0.16, 0.2, gx, oh + 0.08, gFront + 0.02);
      for (const sx of [-1, 1]) addBox(g, trim, 0.14, oh, 0.2, gx + sx * (ow / 2 + 0.08), oh / 2, gFront + 0.02);
    }
    if (!home) {
      addBox(g, trim, ow + 0.3, 0.16, 0.12, gx, oh + 0.1, gFront + 0.04);
      for (const sx of [-1, 1]) addBox(g, trim, 0.14, oh + 0.02, 0.12, gx + sx * (ow / 2 + 0.08), oh / 2, gFront + 0.04);
    }
    // wing roof: ridge front to back
    const wr = new THREE.Group(); wr.position.set(gx, gh, gzc); g.add(wr);
    const wrise = 1.35;
    const wm = new THREE.Mesh(gableRoof(gd + 0.3, gwid, wrise, 0.4, 0.2), roof); wm.rotation.y = PI / 2; wm.castShadow = true; wr.add(wm);
    const fg = new THREE.Mesh(frontGable(gwid, wrise, gd / 2 + 0.001, tile[0]), walls); wr.add(fg);
    obs.push({ x: gx, z: gzc, r: Math.hypot(gwid, gd) * 0.5 });
    // a wall lamp beside the door
    const lx = gx + wingSide * (-1) * (ow / 2 + 0.55);
    if (home) { const lg = glowSprite('#ffcf7a', 1.6, 0.85); lg.position.set(lx, oh + 0.3, gFront + 0.25); g.add(lg); }
    else addBox(g, lam('lantern', { color: '#2a2a2a' }), 0.12, 0.2, 0.12, lx, oh + 0.3, gFront + 0.1);
    door.gx = gx; door.zFront = gFront; door.gwid = gwid; door.gback = gFront - gd;
  }

  // ---- facade: door, porch, windows
  const doorX = hasGarage ? -wingSide * w * 0.1 : (R() - 0.5) * w * 0.3;
  const winHeights = two ? [1.6, 4.2] : [1.75];
  const winXs = [-w * 0.33, w * 0.33];
  const winKind = () => { const r = R(); return r < 0.3 ? 'warm1' : r < 0.55 ? 'warm2' : r < 0.65 ? 'tv' : 'dark'; };
  const shut = R() < 0.4 ? pick(R, SHUTTERS) : null;
  const addWindow = (x, y, z, ry, kind, ww = 1.3, wh = 1.3) => {
    const wg = new THREE.Group(); wg.position.set(x, y, z); wg.rotation.y = ry; g.add(wg);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), windowMat(kind)); pane.position.z = 0.02; wg.add(pane);
    const f = 0.09;
    addBox(wg, trim, ww + 2 * f, f, 0.1, 0, wh / 2 + f / 2, 0.05); addBox(wg, trim, ww + 2 * f, f, 0.1, 0, -wh / 2 - f / 2, 0.05);
    addBox(wg, trim, f, wh, 0.1, -ww / 2 - f / 2, 0, 0.05); addBox(wg, trim, f, wh, 0.1, ww / 2 + f / 2, 0, 0.05);
    addBox(wg, trim, ww + 0.4, 0.07, 0.2, 0, -wh / 2 - f - 0.035, 0.1); // sill
    if (shut) for (const sx of [-1, 1]) addBox(wg, lam('shut' + shut, { color: shut }), 0.4, wh + 0.2, 0.06, sx * (ww / 2 + 0.32), 0, 0.04);
    return kind !== 'dark';
  };
  let anyLit = false;
  for (let fl = 0; fl < winHeights.length; fl++) for (const x of winXs) {
    if (fl === 0 && Math.abs(x - doorX) < 1.6) continue;
    if (hasGarage && fl === 0 && Math.abs(x - gx) < gwid / 2 + 0.5) continue;
    if (hasGarage && Math.abs(x - gx) < gwid / 2 && fl > 0) continue;
    if (addWindow(x, winHeights[fl] + (fl ? 0.1 : 0.35), zFront, 0, winKind())) anyLit = true;
  }
  if (two) addWindow(doorX, 4.3, zFront, 0, winKind());
  // windows on the end walls (the side you pass)
  for (const sx of [-1, 1]) {
    if (hasGarage && sx === wingSide) continue;
    for (let fl = 0; fl < winHeights.length; fl++) addWindow(sx * (w / 2), winHeights[fl] + (fl ? 0.1 : 0.35), -d * 0.12, sx * PI / 2, winKind());
  }
  // front door
  const dc = pick(R, DOORS);
  const dg = new THREE.Group(); dg.position.set(doorX, 0, zFront); g.add(dg);
  addBox(dg, trim, 1.4, 2.35, 0.06, 0, 1.2, 0.01);
  addBox(dg, lam('door' + dc, { color: dc }), 1.05, 2.15, 0.07, 0, 1.1, 0.045);
  for (const py of [0.7, 1.55]) addBox(dg, lam('door2' + dc, { color: shade(dc, -0.06) }), 0.72, 0.65, 0.02, 0, py, 0.085);
  const dw = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.3), windowMat('warm1')); dw.position.set(0, 1.95, 0.09); dg.add(dw);
  addBox(dg, lam('brass', { color: '#b8923a' }), 0.06, 0.06, 0.07, 0.35, 1.1, 0.12);
  // porch
  const hasPorch = R() < 0.65;
  if (hasPorch) {
    const pw = 2.9, pd = 1.7;
    addBox(dg, lam('porchslab', { color: '#9a9b95' }), pw, 0.22, pd, 0, 0.11, pd / 2);
    addBox(dg, lam('step', { color: '#a5a69f' }), pw * 0.6, 0.12, 0.5, 0, 0.06, pd + 0.2);
    for (const sx of [-1, 1]) addBox(dg, trim, 0.16, 2.5, 0.16, sx * (pw / 2 - 0.12), 1.47, pd - 0.14);
    const pr = new THREE.Mesh(gableRoof(pd + 0.2, pw + 0.5, 0.5, 0.2, 0.15), roof); pr.position.set(0, 2.75, pd / 2 - 0.05); pr.rotation.y = PI / 2; pr.castShadow = true; dg.add(pr); // ridge toward the street
  } else {
    addBox(dg, lam('step', { color: '#a5a69f' }), 1.8, 0.2, 0.9, 0, 0.1, 0.45);
    addBox(dg, lam('canopy', { color: shade(roofHex, 0.02) }), 1.7, 0.1, 0.9, 0, 2.55, 0.45);
  }
  const pl = glowSprite('#ffcf7a', 2.0, 0.9); pl.position.set(0.95, 2.35, 0.35); dg.add(pl);
  addBox(dg, lam('lantern', { color: '#2a2a2a' }), 0.12, 0.2, 0.12, 0.95, 2.35, 0.1);

  // ---- grounds: hedges, path, driveway, mailbox, window light on the lawn
  const toWalk = o.toWalk ?? 12;
  const dw0 = zFront + 0.9;
  for (let i = 0; i < 7; i++) {
    const hx = -w / 2 + 0.7 + (i / 6) * (w - 1.4) + (R() - 0.5) * 0.5;
    if (Math.abs(hx - doorX) < 1.9) continue;
    if (hasGarage && Math.abs(hx - gx) < gwid / 2 + 0.4) continue;
    const hs = 0.7 + R() * 0.5, hc = pick(R, HEDGES), hm = lam('hedge' + hc, { color: hc });
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), hm); h.scale.set(1.5 * hs, 0.9 * hs, 1.0 * hs); h.position.set(hx, 0.4 * hs, zFront + 0.65); g.add(h);
  }
  const conc = concreteMat();
  const path = new THREE.Mesh(new THREE.PlaneGeometry(1.3, toWalk - zFront - (hasPorch ? 1.8 : 1.0)), lam('path', { color: '#a7a8a0' }));
  path.rotation.x = -PI / 2; path.position.set(doorX, 0.05, zFront + (hasPorch ? 1.8 : 1.0) + (toWalk - zFront - (hasPorch ? 1.8 : 1.0)) / 2); g.add(path);
  let drive = null;
  if (hasGarage) {
    const dwid = home ? ow_(gwid, true) : ow_(gwid, false), z0 = gFront, z1 = toWalk + 2.3; // runs on across the sidewalk to the road
    const flare = home ? 2.6 : 1.4;
    const dp = [-dwid / 2, 0.07, z0, dwid / 2, 0.07, z0, dwid / 2 + flare, 0.075, z1, -dwid / 2 - flare, 0.075, z1];
    const du = [0, 0, dwid / 3, 0, dwid / 3, (z1 - z0) / 3, 0, (z1 - z0) / 3];
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3)); dgeo.setAttribute('uv', new THREE.Float32BufferAttribute(du, 2));
    dgeo.setIndex([0, 3, 1, 1, 3, 2]); dgeo.computeVertexNormals();
    const dm = new THREE.Mesh(dgeo, conc); dm.position.x = gx; dm.receiveShadow = true; g.add(dm);
    for (let z = z0 + 3; z < z1 - 0.5; z += 3.2) { // expansion joints
      const k = (z - z0) / (z1 - z0), hw = dwid / 2 + flare * k;
      const j = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 0.05), lam('joint', { color: '#4e4f4d' })); j.rotation.x = -PI / 2; j.position.set(gx, 0.082, z); g.add(j);
    }
    drive = { x: gx, z0, z1, w: dwid, flare };
  }
  // mailbox at the kerb side
  const mx = doorX + (hasGarage ? -wingSide : 1) * 2.2, mz = toWalk - 0.5;
  addBox(g, lam('post', { color: '#3a3a3c' }), 0.1, 1.05, 0.1, mx, 0.52, mz);
  addBox(g, lam('mbox', { color: '#2f3640' }), 0.28, 0.24, 0.52, mx, 1.15, mz);
  addBox(g, lam('flag', { color: '#c0392b' }), 0.03, 0.2, 0.05, mx + 0.16, 1.3, mz + 0.1);
  // warm light from the windows on the lawn
  if (anyLit || home) {
    const sp = new THREE.Mesh(new THREE.CircleGeometry(4.5, 20), glowFloor('#ffc470')); sp.rotation.x = -PI / 2; sp.position.set(0, 0.06, zFront + 3.2); sp.scale.set(w / 9, 0.8, 1); g.add(sp);
  }

  const out = { group: g, r: obs[0].r, obs, drive, w, d, hasGarage, zFront, doorX, door: null };
  if (home) {
    out.wing = { x: gx, gFront, gback: gFront - gd, gwid, ow: door.ow, oh: door.oh };
    out.door = door;
  }
  return out;
}
const ow_ = (gwid, home) => (home ? gwid - 1.0 : gwid - 0.9);

// ------------------------------------------------------------------ the finish house
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * The house you're racing home to: a double garage with a working roll-up door (closeGarage()).
 * Place it with place(x, z, yaw): the front faces +z in its own frame, so give it the yaw that faces the road.
 */
export function buildHome(R, { toWalk = 13 } = {}) {
  const h = buildHouse(R, { home: true, toWalk });
  const { group, wing, door, drive: D } = h;
  const W = wing;
  // the garage walls, for the cart to run into (the opening stays clear)
  const obs = [h.obs[0]];
  for (let lz = W.gback + 0.9; lz < W.gFront - 0.2; lz += 1.6) for (const sx of [-1, 1]) obs.push({ x: W.x + sx * (W.gwid / 2 - 0.1), z: lz, r: 0.6 });
  for (let lx = W.x - W.gwid / 2 + 0.7; lx < W.x + W.gwid / 2; lx += 1.4) obs.push({ x: lx, z: W.gback + 0.5, r: 0.7 });
  for (const sx of [-1, 1]) obs.push({ x: W.x + sx * (W.ow / 2 + 0.35), z: W.gFront, r: 0.5 });
  // the finish: a chequered line across the mouth of the driveway, glowing markers, and a sign you can see coming
  const zEdge = D.z1 - 2.6, hw = D.w / 2 + D.flare * ((zEdge - D.z0) / (D.z1 - D.z0));
  const chk = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 1.2), memo('chk', () => new THREE.MeshBasicMaterial({ map: canvasTex(128, 16, (x) => { for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 8, j * 8, 8, 8); } }, { repeat: false }) })));
  chk.rotation.x = -PI / 2; chk.position.set(D.x, 0.095, zEdge); group.add(chk);
  const bolG = new THREE.CylinderGeometry(0.09, 0.11, 0.7, 8), bolM = lam('bol', { color: '#2d2f33' }), bolL = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(2.2) });
  for (const z of [D.z0 + 4, (D.z0 + D.z1) / 2 + 1, D.z1 - 1.6]) for (const sx of [-1, 1]) {
    const k = (z - D.z0) / (D.z1 - D.z0), x = D.x + sx * (D.w / 2 + D.flare * k + 0.35);
    const b = new THREE.Mesh(bolG, bolM); b.position.set(x, 0.35, z); group.add(b);
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), bolL); l.position.set(x, 0.78, z); group.add(l);
  }
  const sx0 = D.x - (D.w / 2 + D.flare) - 3.2, sz0 = toWalk - 1.0;
  const signMat = memo('homesign', () => new THREE.MeshBasicMaterial({ map: canvasTex(256, 96, (x, w, hh) => {
    x.fillStyle = '#12261a'; x.fillRect(0, 0, w, hh); x.strokeStyle = '#f2e9c8'; x.lineWidth = 5; x.strokeRect(5, 5, w - 10, hh - 10);
    x.fillStyle = '#ffe9a8'; x.font = '700 64px "Barlow Condensed", "Arial Narrow", sans-serif'; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText('HOME', 92, 52);
    x.beginPath(); x.moveTo(14, 48); x.lineTo(52, 20); x.lineTo(52, 38); x.lineTo(78, 38); x.lineTo(78, 58); x.lineTo(52, 58); x.lineTo(52, 76); x.closePath(); x.fill();
  }, { repeat: false }) }));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.28), signMat); sign.rotation.y = -PI / 2; sign.position.set(sx0, 2.5, sz0); group.add(sign);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.28), lam('signback', { color: '#1a1a1c', side: THREE.FrontSide })); back.rotation.y = PI / 2; back.position.set(sx0 + 0.02, 2.5, sz0); group.add(back);
  for (const dz of [-1.4, 1.4]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.6, 0.12), lam('signpost', { color: '#2d2f33' })); post.position.set(sx0 + 0.04, 1.3, sz0 + dz); group.add(post); }
  const sg = glowSprite('#ffe9a8', 4.2, 0.35); sg.position.set(sx0 - 0.3, 2.5, sz0); group.add(sg);
  obs.push({ x: sx0, z: sz0, r: 1.5 });

  const home = {
    group, r: h.r, obs, wing, drive: D, door: door.group,
    x: 0, z: 0, yaw: 0, closing: false, closed: false, onClosed: null,
    place(x, z, yaw) { this.x = x; this.z = z; this.yaw = yaw; group.position.set(x, 0, z); group.rotation.y = yaw; group.updateMatrixWorld(true); },
    /** a world point in the house's own frame (x along the facade, z out toward the road) */
    toLocal(x, z) { const dx = x - this.x, dz = z - this.z, s = Math.sin(this.yaw), c = Math.cos(this.yaw); return { x: dx * c - dz * s, z: dx * s + dz * c }; },
    toWorld(lx, lz) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); return { x: this.x + lx * c + lz * s, z: this.z - lx * s + lz * c }; },
    /** how far into the garage (m past the door line) a world point is, or -1 outside it */
    inside(x, z) {
      const l = this.toLocal(x, z), W = this.wing;
      if (Math.abs(l.x - W.x) > W.ow / 2 - 0.35) return -1;
      const depth = W.gFront - l.z;
      return depth > 0 && l.z > W.gback + 0.3 ? depth : -1;
    },
    /** on the driveway (paved), including the flared mouth and the stretch across the sidewalk */
    onDrive(x, z) {
      const l = this.toLocal(x, z), D = this.drive;
      if (l.z < D.z0 - 0.5 || l.z > D.z1 + 1) return false;
      const k = Math.max(0, Math.min(1, (l.z - D.z0) / (D.z1 - D.z0)));
      return Math.abs(l.x - D.x) < D.w / 2 + D.flare * k + 0.4;
    },
    /** keep a rolling cart inside the garage: stops at the back wall, off the side walls */
    clamp(me) {
      const l = this.toLocal(me.x, me.z), W = this.wing;
      let { x: lx, z: lz } = l, hit = false;
      const zMin = W.gback + 1.5, half = W.ow / 2 - 0.55;
      if (lz < zMin) { lz = zMin; hit = true; }
      if (lx < W.x - half) { lx = W.x - half; hit = true; } else if (lx > W.x + half) { lx = W.x + half; hit = true; }
      if (hit) { const p = this.toWorld(lx, lz); me.x = p.x; me.z = p.z; me.sp = 0; }
    },
    /** a fixed camera shot for watching the door come down: from the kerb, a bit back up the road and raised (world coords) */
    shot() {
      const p = this.toWorld(D.x - 5.6, toWalk + 2.6), l = this.toWorld(D.x + 1.2, W.gFront);
      return { pos: new THREE.Vector3(p.x, 3.0, p.z), look: new THREE.Vector3(l.x, 2.1, l.z) };
    },
    closeGarage(cb) { if (this.closing) return; this.closing = true; door.target = 1; this.onClosed = cb || null; },
    openGarage() { this.closing = false; this.closed = false; door.target = 0; },
    /** animate the door (call every frame) */
    update(dt) {
      if (door.e === door.target) return;
      const step = dt / 1.25;
      door.e = door.target > door.e ? Math.min(door.target, door.e + step) : Math.max(door.target, door.e - step);
      this._pose(smooth(door.e));
      if (door.e === 1 && !this.closed) { this.closed = true; this.onClosed?.(); }
    },
    _pose(e) {
      // sections ride a track: up the opening, then back along the ceiling. e = 1 is shut.
      const H = door.oh, lift = (1 - e) * H;
      for (const s of door.slats) {
        const c = s.userData.c + lift; // distance along the track from the floor
        if (c <= H) { s.position.set(0, c, 0); s.rotation.x = 0; }
        else {
          const k = Math.min(1, (c - H) / 0.5);
          s.position.set(0, H + 0.1 * Math.min(1, (c - H) / 0.3), -(c - H));
          s.rotation.x = -smooth(k) * PI / 2;
        }
      }
    },
  };
  home._pose(0);
  return home;
}
