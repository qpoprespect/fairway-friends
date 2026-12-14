// Cartoon golfers (toon shading + ink outlines): skinned procedural humans (see human.js) posed with IK arms, golf swing and victory animations.
import * as THREE from 'three';
import { getHumanParts, BONES, BONE_PARENT, bonePositions, BODY_TYPES } from './human.js';
import { weightOf } from './cosmetics.js';
import { metalEnv } from './envmap.js';
import { gaitParams, gaitSolve } from './gait.js';

const LEGACY = { robot: 'kenji', bear: 'gus', cat: 'rosa', alien: 'maya' };
let QUALITY = 'high';
/** Detail level for golfers built from now on ('high' | 'medium' | 'low'). */
export function setCharacterQuality(q) { QUALITY = q === 'low' || q === 'medium' ? q : 'high'; }

const eyeCache = new Map();
function eyeTexture(color) {
  if (eyeCache.has(color)) return eyeCache.get(color);
  // equirectangular map for a sphere: the front (+z) of the eyeball is at u = 0.25
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f4efe9'; g.fillRect(0, 0, 128, 64);
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 13);
  grd.addColorStop(0, new THREE.Color(color).multiplyScalar(1.3).getStyle());
  grd.addColorStop(1, new THREE.Color(color).multiplyScalar(0.55).getStyle());
  g.fillStyle = grd; g.beginPath(); g.ellipse(32, 32, 13, 13, 0, 0, 7); g.fill();
  g.fillStyle = '#080808'; g.beginPath(); g.arc(32, 32, 6.5, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(28, 27.5, 2.6, 0, 7); g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  eyeCache.set(color, tex);
  return tex;
}
const EYE_GEO = new THREE.SphereGeometry(0.0125, 18, 12);
const LID_GEO = new THREE.SphereGeometry(0.0134, 16, 6, 0, Math.PI * 2, 0, 1.05);

// ---- the hand-drawn look: flat cartoon shading in three tones, plus an ink outline (an "inverted hull":
// a slightly fattened copy drawn inside-out in dark ink, so only its rim shows around the figure)
const HEAD_K = 1.08; // near-natural proportions (the old cartoon figure had a 1.2x head...
const HAND_K = 1.08; // ...and 1.18x hands)
let TOON_RAMP = null;
function toonRamp() {
  if (TOON_RAMP) return TOON_RAMP;
  const d = new Uint8Array([128, 128, 128, 255, 178, 178, 178, 255, 222, 222, 222, 255]); // top tone kept under 255: full sun + ACES otherwise blows pale shirts out to white smears
  TOON_RAMP = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat);
  TOON_RAMP.minFilter = TOON_RAMP.magFilter = THREE.NearestFilter;
  TOON_RAMP.generateMipmaps = false;
  TOON_RAMP.needsUpdate = true;
  return TOON_RAMP;
}
function toon(color, opts = {}) {
  // (the name is historical: this is soft PBR shading now, so people sit in the same light as the course)
  return new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, envMap: metalEnv(), envMapIntensity: 0.25, emissive: '#0f141b', ...opts }); // (a faint cool fill keeps people readable on the moonlit course)
}
const INK = '#1b1510';
const inkMats = new Map();
function inkMat(w) {
  if (inkMats.has(w)) return inkMats.get(w);
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  // push each vertex out along its normal before skinning, so it also works on the skinned body
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normalize( normal ) * ${w.toFixed(4)};`); };
  m.customProgramCacheKey = () => 'ink' + w;
  inkMats.set(w, m);
  return m;
}
/** Give a rigid mesh its ink outline (w = thickness in the mesh's own units). */
function inked(mesh, w) {
  const o = new THREE.Mesh(mesh.geometry, inkMat(w));
  o.userData.ink = true;
  mesh.add(o);
  return mesh;
}

// beer bottle, lying along +y (rotated into the fist when held)
let BEER = null;
function beerBottle() {
  if (!BEER) {
    const glass = new THREE.MeshStandardMaterial({ color: '#7a3d0c', roughness: 0.15, metalness: 0.1 });
    const label = new THREE.MeshStandardMaterial({ color: '#f3e7c4', roughness: 0.6 });
    const cap = new THREE.MeshStandardMaterial({ color: '#d8b13a', roughness: 0.3, metalness: 0.6 });
    BEER = {
      parts: [
        [new THREE.CylinderGeometry(0.028, 0.028, 0.13, 12), glass, 0],
        [new THREE.CylinderGeometry(0.0285, 0.0285, 0.06, 12), label, -0.005],
        [new THREE.CylinderGeometry(0.011, 0.026, 0.05, 10), glass, 0.09],
        [new THREE.CylinderGeometry(0.011, 0.011, 0.035, 10), glass, 0.13],
        [new THREE.CylinderGeometry(0.013, 0.013, 0.008, 10), cap, 0.15],
      ],
    };
  }
  const g = new THREE.Group();
  for (const [geo, m, y] of BEER.parts) { const me = new THREE.Mesh(geo, m); me.position.y = y; g.add(me); }
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const m4 = new THREE.Matrix4();
const GRIP_LOCAL = new THREE.Vector3(0, -0.078, 0.03).multiplyScalar(HAND_K); // where the shaft runs through a closed hand

const patternCache = new Map();
function patternTexture(pattern, color) {
  const key = pattern + color;
  if (patternCache.has(key)) return patternCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const base = new THREE.Color(color);
  const lighter = base.clone().lerp(new THREE.Color('#ffffff'), 0.55).getStyle();
  const darker = base.clone().lerp(new THREE.Color('#000000'), 0.35).getStyle();
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 128);
  switch (pattern) {
    case 'stripes':
      g.fillStyle = lighter;
      for (let y = 0; y < 128; y += 22) g.fillRect(0, y, 128, 9);
      break;
    case 'argyle':
      g.fillStyle = darker;
      for (let i = -1; i < 5; i++) for (let j = -1; j < 5; j++) {
        g.beginPath();
        const cx = i * 32 + (j % 2) * 16, cy = j * 32;
        g.moveTo(cx, cy - 16); g.lineTo(cx + 12, cy); g.lineTo(cx, cy + 16); g.lineTo(cx - 12, cy); g.fill();
      }
      g.strokeStyle = lighter; g.lineWidth = 1.5;
      for (let i = -128; i < 256; i += 24) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 128, 128); g.stroke(); g.beginPath(); g.moveTo(i + 128, 0); g.lineTo(i, 128); g.stroke(); }
      break;
    case 'polka':
      g.fillStyle = lighter;
      for (let y = 8; y < 128; y += 21) for (let x = (y / 21) % 2 ? 6 : 16; x < 128; x += 21) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
      break;
    case 'plaid':
      g.globalAlpha = 0.45; g.fillStyle = darker;
      for (let i = 0; i < 128; i += 32) { g.fillRect(i, 0, 12, 128); g.fillRect(0, i, 128, 12); }
      g.fillStyle = lighter; g.globalAlpha = 0.5;
      for (let i = 20; i < 128; i += 32) { g.fillRect(i, 0, 3, 128); g.fillRect(0, i, 128, 3); }
      g.globalAlpha = 1;
      break;
    case 'hawaiian': {
      const cols = ['#ffffff', '#ffe066', '#ff7aa8', lighter];
      for (let k = 0; k < 14; k++) {
        const x = (k * 53) % 128, y = (k * 37) % 128;
        g.fillStyle = cols[k % cols.length];
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          g.beginPath(); g.ellipse(x + Math.cos(a) * 6, y + Math.sin(a) * 6, 6, 3.5, a, 0, 7); g.fill();
        }
        g.fillStyle = '#ffb000'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill();
      }
      break;
    }
    case 'tuxedo':
      g.fillStyle = '#16181d'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#ffffff'; g.fillRect(52, 0, 24, 128);
      g.fillStyle = color; g.beginPath(); g.moveTo(54, 10); g.lineTo(64, 18); g.lineTo(74, 10); g.lineTo(74, 26); g.lineTo(64, 18); g.lineTo(54, 26); g.fill();
      break;
    default: // plain shirt: just the cloth colour
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  patternCache.set(key, tex);
  return tex;
}


// Body material: vertex colours for skin/trousers/belt/shoes, the shirt (pattern, crisp neckline and hems, placket and buttons) drawn per pixel
// from the bind-pose position so its edges don't follow the triangles, and baked ambient occlusion on top.
function bodyMaterial(map, J) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.7, metalness: 0, envMap: metalEnv(), envMapIntensity: 0.25, emissive: '#0f141b' });
  const arm = (n) => { const sh = J['sh' + n], el = J['el' + n], wr = J['wr' + n]; const u = new THREE.Vector3(wr[0] - sh[0], wr[1] - sh[1], wr[2] - sh[2]); const len = u.length(); u.divideScalar(len); return { sh: new THREE.Vector3(...sh), u, len, up: Math.hypot(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]) }; };
  const A = [arm('L'), arm('R')];
  const U = { uSh0: { value: A[0].sh }, uSh1: { value: A[1].sh }, uU0: { value: A[0].u }, uU1: { value: A[1].u }, uLen: { value: new THREE.Vector4(A[0].len, A[0].up, A[1].len, A[1].up) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shirtW; attribute float collarW; attribute float pantsW; attribute float ao;\nvarying float vShirtW; varying float vCollar; varying float vPants; varying float vAo; varying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShirtW = shirtW; vCollar = collarW; vPants = pantsW; vAo = ao; vBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vShirtW; varying float vCollar; varying float vPants; varying float vAo; varying vec3 vBind;
uniform vec3 uSh0, uSh1, uU0, uU1; uniform vec4 uLen;
float ssx( float e0, float e1, float x ) { float t = clamp( ( x - e0 ) / ( e1 - e0 ), 0.0, 1.0 ); return t * t * ( 3.0 - 2.0 * t ); }
// (mask, hem): where the shirt is, computed from the body's landmarks exactly like the geometry's own cloth map (human.js), but per pixel
vec2 shirtInfo( vec3 p ) {
  float armness = 0.0, sleeve = 0.0, hem = 0.0;
  for ( int i = 0; i < 2; i++ ) {
    vec3 sh = i == 0 ? uSh0 : uSh1, u = i == 0 ? uU0 : uU1; float len = i == 0 ? uLen.x : uLen.z, up = i == 0 ? uLen.y : uLen.w;
    vec3 d = p - sh; float tt = dot( d, u ); float tc = clamp( tt, 0.0, len );
    float dist = length( d - u * tc );
    float w = ssx( -0.012, 0.03, tt ) * ssx( 0.11, 0.075, dist );
    armness = max( armness, w );
    sleeve = max( sleeve, w * ssx( up * 0.56, up * 0.5, tt ) );
    hem = max( hem, w * clamp( 1.0 - abs( tt - up * 0.505 ) / 0.011, 0.0, 1.0 ) );
  }
  // a polo's neckline: a round neck with a short V opening down the front
  float vopen = 0.05 * ssx( 0.03, 0.0, abs( p.x ) ) * ssx( 0.0, 0.035, p.z );
  float neck = ssx( 1.425 - vopen, 1.448 - vopen, p.y ) * ssx( 0.072, 0.06, length( vec2( p.x, p.z + 0.012 - max( 0.0, p.z ) * 0.6 ) ) );
  float torso = ( 1.0 - armness ) * ssx( 0.965, 0.98, p.y ) * ( 1.0 - neck ) * ssx( 1.62, 1.58, p.y );
  hem = max( hem, ( 1.0 - armness ) * ssx( 0.962, 0.968, p.y ) * ssx( 0.985, 0.975, p.y ) );
  return vec2( max( torso, sleeve ), hem );
}`)
      .replace('#include <map_fragment>', '#ifdef USE_MAP\n  vec3 shirtTex = texture2D( map, vMapUv ).rgb;\n#endif')
      .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef USE_MAP
  vec2 si = shirtInfo( vBind );
  float aa = max( fwidth( si.x ) * 0.8, 0.015 );
  float shirtSharp = max( smoothstep( 0.5 - aa, 0.5 + aa, si.x ), vCollar );
  vec3 shirtC = shirtTex;
  // placket down the front: a pale strip between two thin seams, with buttons
  float front = ssx( 0.025, 0.07, vBind.z );
  float pk = front * ssx( 1.275, 1.29, vBind.y ) * ssx( 1.41, 1.39, vBind.y );
  float ax = abs( vBind.x );
  shirtC *= 1.0 - 0.16 * pk * ( ssx( 0.0125, 0.0105, ax ) - ssx( 0.0105, 0.0085, ax ) ) - 0.05 * pk * ssx( 0.0105, 0.0085, ax ) * 0.0;
  float btn = 0.0;
  for ( int k = 0; k < 2; k++ ) { float by = 1.352 - float( k ) * 0.034; btn = max( btn, front * ssx( 0.0052, 0.0036, length( vec2( vBind.x, vBind.y - by ) ) ) ); }
  shirtC = mix( shirtC, shirtC * 0.45 + vec3( 0.04 ), btn * 0.85 );
  shirtC *= 1.0 - 0.18 * si.y; // sleeve cuffs and the bottom hem: a darker stitched line
  diffuseColor.rgb = mix( diffuseColor.rgb, shirtC, shirtSharp );
#endif
  diffuseColor.rgb *= vAo;`);
  };
  m.customProgramCacheKey = () => 'bodyshirt2';
  return m;
}

function mat(color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0, ...opts });
  if (m.metalness > 0.3) { m.envMap = metalEnv(); m.envMapIntensity = 0.85; } // (metal with nothing to reflect renders black)
  return m;
}

/** How far (metres) each head must come up from where the rig leaves it at address, so its sole touches the grass. */
const CLUB_RISE = { driver: 0.106, iron: 0.029, wedge: 0.02, putter: -0.067 };

function clubMaterials(id) {
  switch (id) {
    case 'black': return { shaft: mat('#2b2e35', { metalness: 0.6, roughness: 0.3 }), head: mat('#15171b', { metalness: 0.7, roughness: 0.25 }), grip: mat('#e94b4b') };
    case 'wood': return { shaft: mat('#9a6a3a', { roughness: 0.8 }), head: mat('#6b4423', { roughness: 0.6 }), grip: mat('#3b2614') };
    case 'candy': return { shaft: mat('#ffffff'), head: mat('#ff3d6e', { roughness: 0.3 }), grip: mat('#ff3d6e'), stripe: '#ff3d6e' };
    case 'neon': return { shaft: mat('#103040', { emissive: '#00e5ff', emissiveIntensity: 1.4 }), head: mat('#0b1d2a', { emissive: '#00ffd0', emissiveIntensity: 1.6 }), grip: mat('#00e5ff', { emissive: '#00e5ff', emissiveIntensity: 0.6 }) };
    case 'lava': return { shaft: mat('#2a1208', { emissive: '#ff4d00', emissiveIntensity: 0.9 }), head: mat('#3a1206', { emissive: '#ff6a00', emissiveIntensity: 1.6 }), grip: mat('#1b0d08') };
    case 'gold': return { shaft: mat('#ffcc4d', { metalness: 1, roughness: 0.22 }), head: mat('#ffd35c', { metalness: 1, roughness: 0.15 }), grip: mat('#5a3a12') };
    default: return { shaft: mat('#c9ced6', { metalness: 0.9, roughness: 0.25 }), head: mat('#dfe3ea', { metalness: 0.9, roughness: 0.2 }), grip: mat('#22252b') };
  }
}

function buildHat(id, color) {
  const g = new THREE.Group();
  const m = toon(color);
  const dark = toon(new THREE.Color(color).multiplyScalar(0.6));
  switch (id) {
    case 'cap': {
      // a six-panel baseball cap: a slightly squared dome with seams, eyelets and a button, and a curved, drooping brim
      const base = new THREE.Color(color), n = 40, rings = 12, pos = [], col = [], idx = [];
      const seam = new THREE.Color(color).multiplyScalar(0.55);
      for (let j = 0; j <= rings; j++) {
        const v = (j / rings) * (Math.PI / 2), y = Math.sin(v) * 0.205 + 0.02, r = Math.cos(v) * 0.188 * (1 + 0.04 * Math.sin(v * 2));
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r * (a < Math.PI * 0.5 || a > Math.PI * 1.5 ? 1.02 : 0.98);
          pos.push(x, y, z);
          const per = ((i / n) * 6) % 1, d = Math.min(per, 1 - per); // distance to the nearest of six seams
          const k = Math.exp(-Math.pow(d / 0.022, 2)) * (0.15 + 0.85 * Math.min(1, Math.cos(v) * 1.6));
          const c = base.clone().lerp(seam, k);
          col.push(c.r, c.g, c.b);
        }
      }
      for (let j = 0; j < rings; j++) for (let i = 0; i < n; i++) { const a0 = j * (n + 1) + i, b0 = a0 + n + 1; idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0); }
      const dome = new THREE.BufferGeometry();
      dome.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dome.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); dome.setIndex(idx); dome.computeVertexNormals();
      { const nm = dome.attributes.normal; for (let j = 0; j <= rings; j++) { const a0 = j * (n + 1), a1 = a0 + n; const x = (nm.getX(a0) + nm.getX(a1)) / 2, y = (nm.getY(a0) + nm.getY(a1)) / 2, z = (nm.getZ(a0) + nm.getZ(a1)) / 2; nm.setXYZ(a0, x, y, z); nm.setXYZ(a1, x, y, z); } }
      const crown = new THREE.Mesh(dome, toon('#ffffff', { vertexColors: true, roughness: 0.85 }));
      // brim: a plate that curves down at the sides and tip
      const bp = [], bi = [], bc = [], arcs = 18, steps = 5;
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        for (let i = 0; i <= arcs; i++) {
          const a = (i / arcs - 0.5) * 1.75, R = 0.178 + t * 0.1;
          bp.push(Math.sin(a) * R * (1 - 0.1 * t), 0.05 - t * t * 0.03 - Math.abs(a) * Math.abs(a) * 0.006, Math.cos(a) * R + t * 0.02);
          const e = (j === steps || i === 0 || i === arcs) ? 0.82 : 1; const c = base.clone().multiplyScalar(e); bc.push(c.r, c.g, c.b);
        }
      }
      for (let j = 0; j < steps; j++) for (let i = 0; i < arcs; i++) { const a0 = j * (arcs + 1) + i, b0 = a0 + arcs + 1; bi.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1); }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('color', new THREE.Float32BufferAttribute(bc, 3)); bg.setIndex(bi); bg.computeVertexNormals();
      const brim = new THREE.Mesh(bg, toon('#ffffff', { vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }));
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), dark); btn.position.y = 0.222;
      g.add(crown, brim, btn);
      break;
    }
    case 'visor': {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.03, 6, 20), m);
      band.rotation.x = Math.PI / 2; band.position.y = 0.03;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), m);
      brim.scale.set(1, 1, 1.3); brim.position.set(0, 0.02, 0.13);
      g.add(band, brim);
      break;
    }
    case 'bucket': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.16, 16), m); top.position.y = 0.08;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.02, 20), m); brim.position.y = 0.0;
      g.add(top, brim);
      break;
    }
    case 'cowboy': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.2, 14), m); top.position.y = 0.1; top.scale.z = 0.85;
      const brim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.06, 6, 22), m); brim.rotation.x = Math.PI / 2; brim.scale.set(1, 1.1, 0.35); brim.position.y = 0.02;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.015, 22), m);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.04, 14), dark); band.position.y = 0.04; band.scale.z = 0.86;
      g.add(top, brim, disc, band);
      break;
    }
    case 'tophat': {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.32, 16), mat('#1b1d22')); top.position.y = 0.16;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 20), mat('#1b1d22'));
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.143, 0.143, 0.05, 16), m); band.position.y = 0.04;
      g.add(top, brim, band);
      break;
    }
    case 'beanie': {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), m); crown.scale.y = 1.05;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.187, 0.187, 0.05, 16), mat('#ffd23f')); stripe.position.y = 0.03;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.07), mat('#333')); stem.position.y = 0.22;
      const prop = new THREE.Group(); prop.position.y = 0.26;
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.008, 0.04), mat(['#e94b4b', '#3a7bff', '#3ccf6e'][i]));
        blade.position.x = 0.08; const piv = new THREE.Group(); piv.rotation.y = (i / 3) * Math.PI * 2; piv.add(blade); prop.add(piv);
      }
      prop.userData.spin = 18;
      g.add(crown, stripe, stem, prop);
      g.userData.spinner = prop;
      break;
    }
    case 'party': {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.34, 16), m); cone.position.y = 0.17;
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mat('#ffd23f')); pom.position.y = 0.35;
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.11 - i * 0.033, 0.012, 5, 16), mat(['#ffd23f', '#3ccf6e', '#ff5fa2'][i]));
        ring.rotation.x = Math.PI / 2; ring.position.y = 0.05 + i * 0.09; g.add(ring);
      }
      g.add(cone, pom);
      break;
    }
    case 'viking': {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat('#a8b0ba', { metalness: 0.8, roughness: 0.3 }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.02, 6, 20), mat('#c69a3c', { metalness: 0.8, roughness: 0.3 })); rim.rotation.x = Math.PI / 2;
      g.add(helm, rim);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.24, 10), mat('#f3ead4'));
        horn.position.set(s * 0.2, 0.12, 0); horn.rotation.z = -s * 0.9;
        g.add(horn);
      }
      break;
    }
    case 'crown': {
      const gold = mat('#ffcc33', { metalness: 1, roughness: 0.2, emissive: '#5a3a00', emissiveIntensity: 0.4 });
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 16, 1, true), gold); band.position.y = 0.06;
      band.material.side = THREE.DoubleSide;
      g.add(band);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 6), gold);
        sp.position.set(Math.cos(a) * 0.145, 0.14, Math.sin(a) * 0.145); g.add(sp);
        const gem = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 5), mat(['#e94b4b', '#3a7bff', '#3ccf6e'][i % 3], { roughness: 0.1 }));
        gem.position.set(Math.cos(a) * 0.152, 0.06, Math.sin(a) * 0.152); g.add(gem);
      }
      break;
    }
    case 'halo': {
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, 8, 28), new THREE.MeshBasicMaterial({ color: '#fff3a0' }));
      halo.rotation.x = Math.PI / 2; halo.position.y = 0.2;
      g.add(halo);
      g.userData.bob = halo;
      break;
    }
    default: break;
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ------------------------------------------------------------------ club heads
// Local frame of a head: origin where the shaft ends, +z = toe, +x = the face (what meets the ball), +y = up.
let grooveTex = null;
function grooveTexture() {
  if (grooveTex) return grooveTex;
  const c = document.createElement('canvas');
  c.width = 8; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#ececec'; g.fillRect(0, 0, 8, 32);
  g.fillStyle = '#7d7d7d'; g.fillRect(0, 13, 8, 5);
  grooveTex = new THREE.CanvasTexture(c);
  grooveTex.wrapS = grooveTex.wrapT = THREE.RepeatWrapping;
  grooveTex.repeat.set(1, 150); // the plate's UVs are in metres: one groove every ~7mm
  grooveTex.colorSpace = THREE.SRGBColorSpace;
  grooveTex.anisotropy = 4;
  return grooveTex;
}
/** The striking face: the head's material, but with fine horizontal grooves milled into it. */
function faceMaterial(mats) {
  if (!mats.face) {
    mats.face = mats.head.clone();
    mats.face.map = grooveTexture();
    mats.face.roughness = Math.min(0.6, mats.head.roughness + 0.18);
    mats.face.polygonOffset = true; mats.face.polygonOffsetFactor = -2; mats.face.polygonOffsetUnits = -2;
  }
  return mats.face;
}
/** The crown of a wood is painted, not mirror-polished. */
function crownMaterial(mats) {
  if (!mats.crown) {
    mats.crown = mats.head.clone();
    if (mats.crown.metalness > 0.3) { mats.crown.roughness = Math.max(mats.head.roughness, 0.42); mats.crown.envMapIntensity = 0.55; }
  }
  return mats.crown;
}
/** Extrude a (z, y) outline into a blade whose thickness runs along x, centred on x = 0. */
function bladeGeometry(shape, depth, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
  geo.rotateY(-Math.PI / 2); // shape x -> head z, extrusion -> head -x
  geo.translate(depth / 2, 0, 0);
  return geo;
}
function plateGeometry(shape, frontX) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.0013, bevelEnabled: false, curveSegments: 10 });
  geo.rotateY(-Math.PI / 2);
  geo.translate(frontX + 0.0013 - 0.0004, 0, 0);
  return geo;
}
function insetShape(shape, k, cx, cy) { // the same outline, shrunk towards (cx, cy)
  const pts = shape.getPoints(14).map((v) => new THREE.Vector2(cx + (v.x - cx) * k, cy + (v.y - cy) * k));
  return new THREE.Shape(pts);
}
function roundedRect(shape, x0, y0, x1, y1, r) {
  shape.moveTo(x0 + r, y0); shape.lineTo(x1 - r, y0); shape.quadraticCurveTo(x1, y0, x1, y0 + r);
  shape.lineTo(x1, y1 - r); shape.quadraticCurveTo(x1, y1, x1 - r, y1); shape.lineTo(x0 + r, y1);
  shape.quadraticCurveTo(x0, y1, x0, y1 - r); shape.lineTo(x0, y0 + r); shape.quadraticCurveTo(x0, y0, x0 + r, y0);
  return shape;
}
function hosel(mats, z, y0, y1, r) {
  const g = new THREE.Group();
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, y1 - y0, 12).translate(0, (y0 + y1) / 2, 0), mats.head);
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.98, 0.026, 12).translate(0, y1 + 0.006, 0), FERRULE);
  g.add(neck, ferrule);
  g.position.z = z;
  return g;
}
const FERRULE = new THREE.MeshStandardMaterial({ color: '#16181c', roughness: 0.5 });

function driverBody() {
  // a superellipsoid: boxy like a real wood, flat face and sole, slimmer towards the back
  const geo = new THREE.SphereGeometry(1, 36, 24), p = geo.attributes.position, K = 3.2;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const m = Math.pow(Math.pow(Math.abs(x), K) + Math.pow(Math.abs(y), K) + Math.pow(Math.abs(z), K), 1 / K);
    x /= m; y /= m; z /= m;
    const slim = 1 - 0.3 * Math.max(0, -x) - 0.08 * Math.max(0, -z);
    p.setXYZ(i, Math.min(x, 0.8) * 0.062, y > 0 ? y * 0.037 : Math.max(y, -0.62) * 0.037, z * 0.072 * slim);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildClubHead(type, mats) {
  const g = new THREE.Group();
  // lie angle: at address the shaft leans ~30 degrees, so the head is rolled to bring the sole level with the ground
  const body = new THREE.Group();
  body.rotation.x = type === 'putter' ? 0.38 : 0.5;
  g.add(body);
  const face = faceMaterial(mats);
  const add = (geo, mat, parent = body) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
  switch (type) {
    case 'driver': {
      const h = new THREE.Group();
      h.position.set(0.004, -0.031, 0.068); h.rotation.z = 0.2; // loft
      add(driverBody(), crownMaterial(mats), h);
      const pl = new THREE.Shape(); roundedRect(pl, -0.043, -0.019, 0.043, 0.019, 0.011);
      add(plateGeometry(pl, 0.0496), face, h);
      // sole plate / weight screw, a dark pad you see when the club lifts
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.002, 10).translate(-0.01, -0.0232, 0.02), FERRULE, h);
      body.add(h);
      g.add(hosel(mats, 0.002, -0.012, 0.03, 0.0112));
      break;
    }
    case 'putter': {
      const shape = new THREE.Shape();
      shape.moveTo(0.008, -0.036); shape.lineTo(0.118, -0.036);
      shape.quadraticCurveTo(0.128, -0.036, 0.128, -0.026); shape.lineTo(0.128, -0.006);
      shape.quadraticCurveTo(0.128, 0.0, 0.12, 0.0); shape.lineTo(0.016, 0.0);
      shape.quadraticCurveTo(0.008, 0.0, 0.008, -0.008); shape.closePath();
      const blade = add(bladeGeometry(shape, 0.02, 0.003), mats.head);
      blade.rotation.z = 0.06;
      // heavier flange along the back of the sole, like a classic blade putter
      const flange = add(new THREE.BoxGeometry(0.02, 0.016, 0.1).translate(-0.022, -0.028, 0.068), mats.head); flange.rotation.z = 0.06;
      // face insert (milled) and a white sight line on top
      const ins = new THREE.Shape(); roundedRect(ins, 0.016, -0.031, 0.12, -0.005, 0.005);
      add(plateGeometry(ins, 0.0132), face).rotation.z = 0.06;
      add(new THREE.BoxGeometry(0.03, 0.0012, 0.0035).translate(0.0, 0.0007, 0.068), new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.6 }));
      // plumber's neck: bends from the shaft out over the heel
      const neck = add(new THREE.CylinderGeometry(0.0088, 0.0088, 0.05, 10).translate(0, -0.016, 0), mats.head, g); neck.rotation.x = -0.45; neck.position.set(0, 0.0, 0.002);
      add(new THREE.CylinderGeometry(0.0078, 0.0098, 0.026, 12).translate(0, 0.012, 0), FERRULE, g);
      break;
    }
    case 'wedge': case 'iron': default: {
      const wedge = type === 'wedge';
      const hh = wedge ? 0.082 : 0.074; // blade height
      const shape = new THREE.Shape();
      shape.moveTo(0.004, -hh * 0.55);
      shape.quadraticCurveTo(0.012, -hh, 0.05, -hh); // heel to the lowest point of the sole
      shape.lineTo(0.086, -hh * 0.96);
      shape.quadraticCurveTo(0.108, -hh * 0.9, 0.109, -hh * 0.55); // toe
      shape.quadraticCurveTo(0.11, -0.014, 0.096, -0.01);
      shape.lineTo(0.04, -0.016); // top line, dipping towards the hosel
      shape.quadraticCurveTo(0.008, -0.02, 0.004, -hh * 0.55);
      const blade = new THREE.Group();
      blade.rotation.z = wedge ? 0.9 : 0.46; // loft
      add(bladeGeometry(shape, 0.016, 0.003), mats.head, blade);
      add(plateGeometry(insetShape(shape, 0.9, 0.056, -0.04), 0.011), face, blade);
      // a rounded flange on the back of the sole, so it reads as a forged blade
      const rib = add(new THREE.BoxGeometry(0.012, 0.015, 0.05).translate(-0.0125, -hh + 0.011, 0.068), mats.head, blade);
      void rib;
      body.add(blade);
      g.add(hosel(mats, 0.01, -0.038, 0.018, 0.0098));
      break;
    }
  }
  return g;
}

export class Character {
  constructor(cosmetics = {}) {
    this.root = new THREE.Group();
    this.body = new THREE.Group(); // whole-figure motion (bob, jumps, flips), scaled to the golfer's height
    this.root.add(this.body);
    this.state = 'idle';
    this.t = Math.random() * 10;
    this.swing = 0;
    this.stateT = 0;
    this.clubType = 'driver';
    this.handTargets = [new THREE.Vector3(), new THREE.Vector3()];
    this.sipPhase = Math.random() * 9;
    this.drunk = 0; // 0 sober .. 1 hammered (Beer Golf)
    this.stumble = 0; // -1..1 mid-lurch (set while walking drunk)
    this.hasBeer = false;
    this._thumb = { R: null, L: null }; // last thumb direction per hand, keeps the grip from flipping
    this._prevQ = null; // last bone rotations, for rate-limited (glitch-free) motion
    this._dt = 1 / 60;
    this.gait = 0; // stride phase, 0..1 (right foot strikes at 0)
    this.moveSpeed = 3; // m/s on the ground, set by roam while walking: picks walk / jog / sprint
    this._gv = 3;
    // the drunk balance model: a wobbly, overshooting sense of balance (see _balance) instead of a fixed lean
    this._balT = Math.random() * 20;
    this._bal = { lat: 0, latV: 0, fwd: 0, fwdV: 0, head: 0, headV: 0, next: 1.5, hic: 6, hicT: -9, stepW: [0, 0], stepT: [0, 0] };
    // pose.abs, when set, drives the legs per joint instead of the shared `knee`: { K: [right, left] knee flexion, a: [right, left] ankle roll }
    this.pose = { torso: new THREE.Euler(), head: new THREE.Euler(), legs: [new THREE.Euler(), new THREE.Euler()], knee: 0, abs: null, pelvis: new THREE.Euler() };
    this.setCosmetics(cosmetics);
  }

  setCosmetics(c) {
    this.cosmetics = { ...c };
    this._disposeParts();
    let kind = LEGACY[c.character] || c.character;
    if (!BODY_TYPES[kind]) kind = 'ace';
    const parts = getHumanParts(kind, QUALITY);
    const t = parts.type;
    this.parts = parts;
    this.body.scale.setScalar(parts.scale * weightOf(c).size); // heavyweights are a bit bigger, lightweights a bit smaller

    // skeleton in the bind pose (all bones unrotated)
    const bp = (this.rest = bonePositions(parts.joints));
    this.bones = {};
    for (const n of BONES) { const b = new THREE.Bone(); b.name = n; this.bones[n] = b; }
    for (const n of BONES) {
      const b = this.bones[n], par = BONE_PARENT[n], p = bp[n];
      if (par) { const q = bp[par]; b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); this.bones[par].add(b); }
      else b.position.set(p[0], p[1], p[2]);
    }
    this.restDir = {};
    for (const side of ['L', 'R']) {
      const sh = new THREE.Vector3(...bp['upperArm.' + side]), el = new THREE.Vector3(...bp['foreArm.' + side]), wr = new THREE.Vector3(...bp['hand.' + side]);
      this.restDir['upper' + side] = el.clone().sub(sh).normalize();
      this.restDir['fore' + side] = wr.clone().sub(el).normalize();
    }
    this.UA = parts.joints.UA; this.FA = parts.joints.FA;
    {
      const k = this.body.scale.y, d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * k;
      const th = bp['thigh.L'], sh = bp['shin.L'], ft = bp['foot.L'];
      this._L = { Lt: d(th, sh), Ls: d(sh, ft), hA: ft[1] * k, lf: 0.14 * k, lh: 0.07 * k, kScale: k };
      this._L.hipRest = this._L.Lt + this._L.Ls + this._L.hA;
    }

    // materials
    const M = (this.mats = {
      body: bodyMaterial(patternTexture(c.pattern || 'solid', c.shirt || '#3a7bff'), parts.joints),
      skin: toon(t.skin),
      head: toon('#ffffff', { vertexColors: true }),
      hair: toon('#ffffff', { vertexColors: true }),
      glove: toon('#f6f5ef'),
      shoe: toon('#ffffff', { vertexColors: true, roughness: 0.5 }),
      eye: new THREE.MeshBasicMaterial({ map: eyeTexture(t.eyes) }),
    });
    // per-golfer colours on top of the shared body shape: skin, trousers, belt, shoes (shirt comes from the pattern map)
    const geo = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(parts.body.attributes)) geo.setAttribute(k, a);
    geo.setIndex(parts.body.index);
    geo.boundingSphere = parts.body.boundingSphere;
    const cw = parts.body.userData.cloth;
    const nv = cw.length / 4;
    const col = new Float32Array(nv * 3);
    const cSkin = new THREE.Color(t.skin), cPants = new THREE.Color(c.pants || '#34405e'), cBelt = new THREE.Color('#2b1e15'), white = new THREE.Color(1, 1, 1);
    // two-tone saddle shoes: white toe and heel, brown saddle across the middle, dark sole
    const cShoe = new THREE.Color('#f3efe4'), cSaddle = new THREE.Color('#6b3f22'), cSole = new THREE.Color('#2a221d');
    const P = parts.body.attributes.position.array;
    const tmpC = new THREE.Color(), shoeC = new THREE.Color();
    for (let i = 0; i < nv; i++) {
      const y = P[i * 3 + 1], z = P[i * 3 + 2];
      shoeC.copy(y < 0.03 ? cSole : z > -0.03 && z < 0.075 && y > 0.036 ? cSaddle : cShoe);
      tmpC.copy(cSkin).lerp(cPants, cw[i * 4 + 1]).lerp(cBelt, cw[i * 4 + 2]).lerp(shoeC, cw[i * 4 + 3]); // (the shirt itself is mixed in per pixel by the shader, with a crisp edge, instead of being blended toward white per vertex: that made pale fuzzy halos at hems and the neckline)
      col[i * 3] = tmpC.r; col[i * 3 + 1] = tmpC.g; col[i * 3 + 2] = tmpC.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.bodyGeo = geo;

    const mesh = new THREE.SkinnedMesh(geo, M.body);
    mesh.add(this.bones.hips);
    mesh.frustumCulled = false;
    this.body.add(mesh);
    this.root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(BONES.map((n) => this.bones[n])));
    this.mesh = mesh;
    // ink outline around the body: the same skinned shape, fattened and drawn inside-out
    const ink = new THREE.SkinnedMesh(geo, inkMat(0.004));
    ink.frustumCulled = false;
    ink.userData.ink = true;
    this.body.add(ink);
    ink.bind(mesh.skeleton, mesh.bindMatrix);
    this.inkMesh = ink;

    // head, hair, eyes ride on the head bone
    // (inside a group scaled up for cartoon proportions; bones themselves carry no scale)
    const hb = new THREE.Group();
    hb.scale.setScalar(HEAD_K);
    this.bones.head.add(hb);
    hb.add(inked(new THREE.Mesh(parts.head, M.head), 0.002));
    if (parts.hair) hb.add(inked(new THREE.Mesh(parts.hair, M.hair), 0.002));
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(EYE_GEO, M.eye);
      eye.position.set(s * 0.033, 0.106, 0.079);
      eye.rotation.y = -s * 0.06;
      eye.scale.setScalar(1.3);
      const lid = new THREE.Mesh(LID_GEO, M.skin);
      lid.position.copy(eye.position);
      lid.scale.setScalar(1.32);
      lid.rotation.x = 0.3;
      hb.add(eye, lid);
      (this.lids ||= []).push(lid);
    }
    this.lids = this.lids.slice(-2);
    // hands (the generated hand is a left hand; the right one is mirrored) — golf glove on the left
    this.hands = {};
    for (const side of ['L', 'R']) {
      const h = inked(new THREE.Mesh(parts.hand, side === 'L' ? M.glove : M.skin), 0.002);
      h.scale.set(side === 'R' ? -HAND_K : HAND_K, HAND_K, HAND_K);
      this.bones['hand.' + side].add(h);
      this.hands[side] = h;
    }
    // golf shoes ride on the foot bones (the right one is the left one mirrored)
    for (const side of ['L', 'R']) {
      const sh = inked(new THREE.Mesh(parts.shoe, M.shoe), 0.0025);
      if (side === 'R') sh.scale.x = -1;
      this.bones['foot.' + side].add(sh);
    }
    this.beer = beerBottle();
    this.beer.position.copy(GRIP_LOCAL); // in the fist
    this.beer.rotation.z = -Math.PI / 2; // along the hand's thumb axis, cap toward the thumb
    this.beer.visible = false;
    this.bones['hand.L'].add(this.beer);

    // club
    this.club = new THREE.Group();
    const cm = clubMaterials(c.club);
    this.clubMats = cm;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.006, 0.95, 10).translate(0, -0.475, 0), cm.shaft);
    this.shaft = shaft;
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0145, 0.012, 0.24, 14).translate(0, -0.08, 0), cm.grip);
    this.club.add(shaft, grip);
    if (cm.stripe) {
      for (let i = 0; i < 6; i++) {
        const st = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.003, 4, 8), mat(cm.stripe));
        st.rotation.x = Math.PI / 2; st.position.y = -0.25 - i * 0.12; this.club.add(st);
      }
    }
    this.clubHeadHolder = new THREE.Group();
    this.clubHeadHolder.position.y = -0.95;
    this.club.add(this.clubHeadHolder);
    this.body.add(this.club);
    this.setClub(this.clubType, true);

    // hat, sized for a real head
    this.hat = buildHat(c.hat || 'none', c.hatColor || '#ffffff');
    this.hat.scale.setScalar(0.52);
    this.hat.position.set(0, 0.127, -0.006);
    hb.add(this.hat);

    for (const m of this.hat.children) if (m.isMesh) inked(m, 0.012);
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = !o.userData.ink; });
    this.setDrunk(this.drunk, this.hasBeer);
    this.updatePose(0);
  }

  _disposeParts() {
    // body/head/hair/hand geometry is shared from the cache; only per-golfer pieces are freed
    if (this.club) { this.club.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); this.club.parent?.remove(this.club); }
    if (this.hat) this.hat.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    if (this.mesh) { this.mesh.parent?.remove(this.mesh); this.mesh.skeleton?.dispose(); }
    if (this.inkMesh) { this.inkMesh.parent?.remove(this.inkMesh); this.inkMesh = null; }
    if (this.bodyGeo) { this.bodyGeo.deleteAttribute('color'); this.bodyGeo = null; }
    if (this.mats) for (const m of Object.values(this.mats)) m.dispose();
    this.mesh = null;
  }

  setClub(type, force) {
    if (!force && type === this.clubType) return;
    this.clubType = type;
    this.clubHeadHolder.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.clubHeadHolder.clear();
    this.clubHeadHolder.add(buildClubHead(type, this.clubMats));
    const len = type === 'putter' ? 0.85 : type === 'driver' ? 1.05 : 0.95;
    this.club.scale.setScalar(len / 0.95);
    // trim (or extend) the shaft so each head's sole rests on the ground at address: the heads are real-sized now
    // (the old tiny ones were half-buried), and the rig leans the shaft ~30 degrees, hence the /cos(30deg)
    const rise = CLUB_RISE[type] ?? CLUB_RISE.iron;
    const trim = rise / 0.866 / this.club.scale.y;
    this.clubHeadHolder.position.y = -(0.95 - trim);
    this.shaft.scale.y = (0.95 - trim) / 0.95;
  }

  /** States: idle, address, celebrate, sad, walk, victory */
  /** Beer Golf: how drunk this golfer looks (0..1), and whether they carry a beer between shots. */
  setDrunk(level, hasBeer = true) {
    this.drunk = Math.max(0, Math.min(1, level));
    this.hasBeer = hasBeer;
    const L = this.drunk;
    if (this.mats) {
      this.mats.head.color.setRGB(1, 1 - 0.16 * L, 1 - 0.2 * L); // flushed face
      this.mats.skin.color.set(this.parts.type.skin).multiply(new THREE.Color(1, 1 - 0.12 * L, 1 - 0.15 * L));
    }
  }
  /** Chug a beer (end of hole in Beer Golf). */
  drink() { this.setState('drink'); }
  /** Shotgun a beer: punch a hole, tip it back, crush it. ~3.4 s */
  /** Shotgun a beer. Walking, riding or standing around it's an upper-body move, so you can keep going. */
  shotgun() {
    if (['walk', 'sit', 'idle'].includes(this.state)) this.chugT = 0;
    else this.setState('shotgun');
  }
  get chugging() { return this.state === 'shotgun' || this.chugT != null; }
  /** Throw up (bent over, heaving). ~3.6 s; onHeave(i) fires on each heave. */
  puke(onHeave) { this.setState('puke'); this.onHeave = onHeave; this._heaves = 0; }
  /** Black out and lie on the ground until set to another state. */
  blackout() { this.setState('dead'); }
  /** World position of the mouth (for drink spray / puke). */
  mouthWorld(out = new THREE.Vector3()) { this.root.updateMatrixWorld(true); return this.bones.head.localToWorld(out.set(0, 0.035, 0.1).multiplyScalar(HEAD_K)); }

  /** The shotgun's upper body. 0-0.5 bottle up horizontal at chest, right hand punches it; 0.6-2.2 tip it
   *  right back and chug; 2.2-2.6 slam it down and crush it; 2.6-3.4 flex. Returns how far into the chug. */
  _chugUpper(st) {
    const torso = this.pose.torso, headR = this.pose.head;
    const up = Math.min(1, st / 0.4);
    const chug = Math.min(1, Math.max(0, (st - 0.55) / 0.35)) * (st > 2.2 ? Math.max(0, 1 - (st - 2.2) / 0.25) : 1);
    const punch = st > 0.3 && st < 0.6 ? Math.sin(((st - 0.3) / 0.3) * Math.PI) : 0;
    const flex = st > 2.45 ? Math.min(1, (st - 2.45) / 0.25) * (st > 3.2 ? Math.max(0, 1 - (st - 3.2) / 0.2) : 1) : 0;
    const gulp = chug > 0.5 ? Math.sin(st * 22) * 0.02 : 0;
    // left hand: the beer
    const hold = 1 - flex;
    this.handTargets[1].set(
      (0.25 - 0.22 * up + 0.02 * chug) * hold + 0.32 * flex,
      (0.86 + 0.49 * up + 0.25 * chug) * hold + 1.8 * flex,
      (0.04 + 0.26 * up - 0.18 * chug) * hold + 0.0 * flex);
    this._leftThumb = new THREE.Vector3(0.9 * up * (1 - chug) * hold - 0.2 * chug, -0.9 * chug + flex, 0.4 - 0.15 * chug).normalize();
    // right hand: punches the can with the club tip, then joins in on the flex
    this.handTargets[0].set(-0.25 + 0.2 * punch - 0.1 * flex, 0.86 + 0.3 * up * (1 - chug) + 0.2 * punch + 1.0 * flex, 0.05 + 0.25 * up * (1 - chug) + 0.1 * punch);
    headR.x = -0.8 * chug + gulp + 0.15 * up * (1 - chug);
    torso.x = -0.22 * chug + 0.05 * flex;
    this._chugClub = new THREE.Vector3(-0.1 - 0.3 * flex, -1 + 2 * flex, 0.3).normalize();
    return chug;
  }

  setState(s) {
    if (this.state !== s) { this.state = s; this.stateT = 0; if (s === 'walk') { this.gait = 0; this._gv = this.moveSpeed; } }
  }

  /** Swing control while addressing: power 0..1 (backswing), or play the downswing. */
  setBackswing(power) { this.backswing = power; }
  playSwing(power, onImpact, windup = 0.35) {
    this.setState('swinging');
    this.swingPower = power;
    this.swingStart = this.swing;
    this.windup = windup;
    this.onImpact = onImpact;
  }

  update(dt) {
    this.t += dt;
    this.stateT += dt;
    this._dt = dt;
    this.updatePose(dt);
    if (this.hat.userData.spinner) this.hat.userData.spinner.rotation.y += dt * (this.state === 'idle' ? 6 : 16);
    if (this.hat.userData.bob) this.hat.userData.bob.position.y = 0.2 + Math.sin(this.t * 2.5) * 0.02;
  }

  /** Drunk balance, 0..1 drunk. The golfer's sideways (lat) and forward (fwd) balance are two underdamped springs: nudged now and
   *  then (a lurch), they overshoot and wobble back instead of sitting at a fixed lean, which is what a tipsy person's body does.
   *  The head follows the body on a loose spring (it lags and lolls). Poses are built from these in updatePose. */
  _balance(dt, D, moving) {
    const b = this._bal;
    this._balT += dt;
    if (D < 0.04) {
      const k = Math.exp(-dt * 6);
      b.lat *= k; b.latV *= k; b.fwd *= k; b.fwdV *= k; b.head *= k; b.headV *= k;
      b.stepW[0] *= k; b.stepW[1] *= k; b.stepT[0] = b.stepT[1] = 0;
      return;
    }
    const g = Math.pow(D, 0.85);
    const w = moving ? 2.4 : 1.7, z = 0.16 + 0.2 * (1 - g);   // underdamped: a nudge swings back past centre
    const w2 = moving ? 2.0 : 1.5, z2 = 0.3;
    const drive = (Math.sin(this._balT * 0.83 + this.sipPhase) * 0.2 + Math.sin(this._balT * 1.9 + 1 + this.sipPhase) * 0.1) * g; // a constant gentle weave
    const n = Math.max(1, Math.ceil(dt / 0.02)), h = dt / n;
    for (let i = 0; i < n; i++) {
      b.latV += (-w * w * (b.lat - drive) - 2 * z * w * b.latV) * h; b.lat += b.latV * h;
      b.fwdV += (-w2 * w2 * b.fwd - 2 * z2 * w2 * b.fwdV) * h; b.fwd += b.fwdV * h;
      b.headV += (-36 * (b.head - b.lat * 0.9) - 7 * b.headV) * h; b.head += b.headV * h;
    }
    if (this._balT > b.next) { // a lurch: harder and more often the drunker
      const side = Math.random() < 0.5 ? -1 : 1;
      const mag = (0.9 + Math.random() * 0.9) * (0.3 + 0.8 * g) * (moving ? 1 : 0.8);
      b.latV += side * mag * 2.1;
      b.fwdV += (Math.random() - 0.4) * mag * 1.2;
      b.next = this._balT + (4.4 - 3 * g) * (0.6 + Math.random() * 0.8) * (moving ? 1 : 1.3);
    }
    if (D > 0.3 && this._balT > b.hic) { b.hicT = this._balT; b.hic = this._balT + 5 + Math.random() * 9; } // hiccup
    // steady-state step width easing (the target is picked at each toe-off, see _stepEvents)
    const e = 1 - Math.exp(-dt * 10);
    b.stepW[0] += (b.stepT[0] - b.stepW[0]) * e; b.stepW[1] += (b.stepT[1] - b.stepW[1]) * e;
  }

  /** At each toe-off (a foot leaves the ground) choose where that foot will land sideways: mostly a bit wide, now and then crossed over. */
  _stepEvents(prev, now, duty, g) {
    const b = this._bal;
    for (let i = 0; i < 2; i++) {
      const q0 = (prev + 0.5 * i) % 1, q1 = (now + 0.5 * i) % 1;
      if (q0 < duty && q1 >= duty) b.stepT[i] = (Math.random() * 1.7 - 0.5) * g;
    }
  }

  updatePose() {
    const t = this.t, st = this.stateT;
    const body = this.body;
    const torso = this.pose.torso, headR = this.pose.head, legs = this.pose.legs;
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    torso.set(0, 0, 0);
    headR.set(0, 0, 0);
    for (const l of legs) l.set(0, 0, 0);
    this.pose.knee = 0;
    this.pose.abs = null;
    this.pose.pelvis.set(0, 0, 0);
    const putt = this.clubType === 'putter';
    this._leftThumb = null;
    let clubDir = null;
    let gripBoth = false;

    const C = tmpV.set(0, putt ? 1.2 : 1.27, 0.03);
    const r0 = tmpV2.set(0, -1.27, 0.72).normalize();
    const swingPose = (theta) => {
      // hands travel on an arc in the swing plane spanned by r0 and the target axis X
      const reach = 0.56;
      const rd = new THREE.Vector3().copy(r0).multiplyScalar(Math.cos(theta)).addScaledVector(X, Math.sin(theta));
      const hands = C.clone().addScaledVector(rd, reach);
      const cock = theta < 0 ? theta * 0.55 : theta * 0.3;
      const ca = theta + cock;
      clubDir = new THREE.Vector3().copy(r0).multiplyScalar(Math.cos(ca)).addScaledVector(X, Math.sin(ca)).normalize();
      torso.x = putt ? 0.5 : 0.42;
      torso.y = theta * 0.32;
      headR.x = 0.3;
      headR.y = -theta * 0.25;
      legs[0].z = -0.07; legs[1].z = 0.07;
      this.pose.knee = putt ? 0.1 : 0.17;
      body.position.y = -0.025;
      this.handTargets[0].copy(hands);
      this.handTargets[1].copy(hands).addScaledVector(clubDir, -0.085);
      gripBoth = true;
    };

    const D = Math.min(1, this.drunk || 0);
    this._balance(this._dt, this.state === 'dead' || this.state === 'sit' ? 0 : D, this.state === 'walk');
    this._stance = null;

    switch (this.state) {
      case 'address': {
        const maxBack = putt ? 0.75 : 2.5;
        const target = -(this.backswing || 0) * maxBack;
        this.swing += (target - this.swing) * 0.25;
        swingPose(this.swing + Math.sin(t * 2) * 0.01);
        break;
      }
      case 'swinging': {
        const w = this.windup || 0.35;
        const pw = this.swingPower || 0.5;
        if (st < w) {
          const k = st / w;
          this.swing = this.swingStart + (0 - this.swingStart) * (k * k);
        } else {
          if (this.onImpact) { const f = this.onImpact; this.onImpact = null; f(); }
          const k = Math.min(1, (st - w) / 0.45);
          const follow = putt ? 0.6 * pw + 0.2 : 2.6 * Math.min(1, 0.4 + pw);
          this.swing = follow * (1 - Math.pow(1 - k, 3));
        }
        swingPose(this.swing);
        break;
      }
      case 'walk': {
        // a real gait: speed picks walk, jog or sprint (see gait.js); feet stay planted, hips rise and fall over them
        const dt = this._dt || 1 / 60, L = this._L;
        this._gv += ((this.moveSpeed || 0) - this._gv) * Math.min(1, dt * 6);
        let GP = gaitParams(this._gv);
        const g1 = D > 0.04 ? Math.pow(D, 0.85) : 0, bal = this._bal;
        let rate = 1;
        if (g1) {
          // drunk legs: an uneven, lurching rhythm (the stride lengthens and shortens with it, the feet still plant), feet that barely
          // leave the ground, and hips that sag over the bent knee when the body lurches
          GP = { ...GP };
          rate = 1 + g1 * (0.09 * Math.sin(this._balT * 2.4) + 0.05 * Math.sin(this._balT * 5.3 + 1.3));
          GP.contactLen = Math.min(GP.contactLen * 1.1, GP.v * GP.duty * 2 / (GP.cadence * rate)); // (the stride may lengthen a little, never past what the leg can reach)
          GP.clear *= 1 - 0.45 * g1;
          GP.push *= 1 - 0.25 * g1;
          // (the hip sag fades out at each heel strike, where the leg is nearly straight and can't take it, and peaks mid-stance)
          const gm = (this.gait + dt * GP.cadence * rate / 2) % 0.5, ds = Math.min(gm, 0.5 - gm), tt = Math.min(1, Math.max(0, (ds - 0.02) / 0.12));
          GP.dip = 0.06 * g1 * tt * tt * (3 - 2 * tt) * Math.min(1, 0.35 + Math.abs(bal.lat) * 0.8 + Math.abs(bal.latV) * 0.12);
        }
        const prevGait = this.gait;
        this.gait = (this.gait + dt * GP.cadence * rate / 2) % 1;
        if (g1) this._stepEvents(prevGait, this.gait, GP.duty, g1);
        const R = gaitSolve(this.gait, this._gv, L, GP);
        this._stance = [R.legs[0].stance, R.legs[1].stance];
        this._swingPhase = [(this.gait % 1) < GP.duty ? -1 : ((this.gait % 1) - GP.duty) / (1 - GP.duty), (((this.gait + 0.5) % 1) < GP.duty) ? -1 : (((this.gait + 0.5) % 1) - GP.duty) / (1 - GP.duty)]; // per leg: -1 planted, else 0..1 through the swing
        legs[0].x = -R.legs[0].th; legs[1].x = -R.legs[1].th;
        this.pose.abs = { K: [R.legs[0].K, R.legs[1].K], a: [R.legs[0].a, R.legs[1].a] };
        body.position.y = R.hipY - L.hipRest;
        const g2 = this.gait * Math.PI * 2, c2 = Math.cos(g2);
        const stanceR = Math.cos((this.gait - GP.duty / 2) * Math.PI * 2); // +1 over the planted right foot, -1 over the left
        const arm = (GP.arm - 0.3) / 0.7;                                   // 0 easy walk .. 1 flat-out
        const pa = 0.05 + 0.07 * arm;                                       // pelvis turn
        this.pose.pelvis.y = 1.78 * pa * c2;
        torso.y = -2.6 * pa * c2;                                           // shoulders turn against the hips
        this.pose.pelvis.z = -(0.03 + 0.025 * arm) * stanceR;               // the unsupported hip dips a touch
        torso.z = 1.2 * (0.03 + 0.025 * arm) * stanceR;
        torso.x = GP.lean;
        body.position.x += -(0.012 + 0.012 * arm) * stanceR * L.kScale;     // weight over the planted foot
        headR.y = 1.4 * pa * c2;                                            // eyes stay on the road
        headR.x = 0.1;
        const swing = (0.1 + 0.3 * arm) * (1 + 0.9 * g1);                   // arm swing (m), against the legs (looser when drunk)
        const bendY = 0.86 + 0.3 * arm, bendZ = 0.02 + 0.2 * arm;
        const bob = Math.abs(Math.cos(g2)) * 0.02 * arm;
        this.handTargets[0].set(-0.26 + 0.03 * arm, bendY + bob, bendZ - 0.5 * swing * c2);
        this.handTargets[1].set(0.26 - 0.03 * arm, bendY + 0.02 + bob, bendZ + swing * c2);
        // the club hangs from the right hand and swings with the arm
        clubDir = new THREE.Vector3(0.14, -1, 0.15 + 0.6 * (this.handTargets[0].z - bendZ) + 0.5 * arm).normalize();
        break;
      }
      case 'celebrate': {
        const j = Math.max(0, Math.sin(st * 7));
        body.position.y = j * 0.22;
        this.pose.knee = (1 - j) * 0.2;
        this.handTargets[0].set(-0.3, 1.98 + Math.sin(st * 14) * 0.04, 0.08);
        this.handTargets[1].set(0.3, 1.98 + Math.cos(st * 14) * 0.04, 0.08);
        clubDir = new THREE.Vector3(0.3, 1, 0).normalize();
        if (st > 3.5) this.setState('idle');
        break;
      }
      case 'slap': {
        // wind up, then a big open-handed swipe across at face height
        const k = Math.min(1, Math.max(0, (st - 0.3) / 0.14));
        torso.y = 0.35 - k * 0.8;
        this.handTargets[0].set(-0.25, 1.1, 0.15);
        this.handTargets[1].set(0.6 - k * 0.95, 1.62, 0.12 + k * 0.4);
        clubDir = new THREE.Vector3(0, -1, 0.2).normalize();
        break;
      }
      case 'sad': {
        torso.x = 0.25;
        headR.x = 0.5;
        this.handTargets[0].set(-0.1, 1.55, 0.25);
        this.handTargets[1].set(0.1, 1.55, 0.25);
        clubDir = new THREE.Vector3(0, -1, 0.3).normalize();
        if (st > 2.2) this.setState('idle');
        break;
      }
      case 'victory': this._victory(st, (d) => { clubDir = d; }); break;
      case 'drink': {
        // bring the bottle up and tip it back
        const up = Math.min(1, st / 0.5) * (st > 2.6 ? Math.max(0, 1 - (st - 2.6) / 0.4) : 1);
        const tip = up * Math.min(1, Math.max(0, (st - 0.4) / 0.6));
        this.handTargets[0].set(-0.25, 0.85, 0.04);
        this.handTargets[1].set(0.25 - 0.19 * up, 0.86 + 0.7 * up, 0.04 + 0.1 * up);
        this._leftThumb = new THREE.Vector3(-0.2, 1 - tip * 1.6, 0.6 - tip * 0.3).normalize();
        headR.x = -0.45 * tip;
        torso.x = -0.08 * tip;
        clubDir = new THREE.Vector3(-0.1, -1, 0.3).normalize();
        if (st > 3.0) this.setState('idle');
        break;
      }
      case 'shotgun': {
        const chug = this._chugUpper(st);
        clubDir = this._chugClub;
        body.position.y = -0.03 * chug;
        legs[0].z = -0.1 * chug; legs[1].z = 0.1 * chug;
        this.pose.knee = 0.12 * chug;
        if (st > 3.4) this.setState('idle');
        break;
      }
      case 'puke': {
        // double over, hands on knees, heave a few times
        const bend = Math.min(1, st / 0.45) * (st > 3.2 ? Math.max(0, 1 - (st - 3.2) / 0.4) : 1);
        const heaves = [0.7, 1.5, 2.3];
        let hv = 0;
        heaves.forEach((h, i) => {
          if (st > h && st < h + 0.45) hv = Math.max(hv, Math.sin(((st - h) / 0.45) * Math.PI));
          if (st > h + 0.12 && (this._heaves || 0) <= i) { this._heaves = i + 1; if (this.onHeave) this.onHeave(i); }
        });
        torso.x = 0.95 * bend + 0.25 * hv;
        headR.x = -0.35 * bend - 0.35 * hv;
        body.position.y = -0.08 * bend;
        this.pose.knee = 0.35 * bend;
        legs[0].z = -0.12 * bend; legs[1].z = 0.12 * bend;
        legs[0].x = -0.15 * bend; legs[1].x = -0.15 * bend;
        this.handTargets[0].set(-0.17, 0.6 + 0.4 * (1 - bend), 0.3 * bend + 0.05);
        this.handTargets[1].set(0.17, 0.6 + 0.4 * (1 - bend), 0.3 * bend + 0.05);
        body.rotation.z += Math.sin(st * 30) * 0.015 * hv;
        clubDir = new THREE.Vector3(-0.1, -1, 0.3).normalize();
        if (st > 3.6) { this.setState('idle'); this.onHeave = null; }
        break;
      }
      case 'sit': {
        // riding in a cart: thighs along the seat with the knees a little high, shins straight down, feet flat on the floor
        legs[0].x = -1.9; legs[1].x = -1.9;
        legs[0].z = -0.05; legs[1].z = 0.05;
        this.pose.abs = { K: [1.9, 1.9], a: [this.driving ? 0.14 : 0, 0] }; // the driver's right foot rests on the pedal
        torso.x = -0.08;
        headR.y = Math.sin(t * 0.4) * 0.3;
        if (this.driving) {
          // hands ride the rim of the (tilted) steering wheel as it turns: centre 1.33 up / 0.43 ahead, radius 0.15
          this._steer = (this._steer || 0) + ((this.steerAngle || 0) * 4 - (this._steer || 0)) * Math.min(1, (this._dt || 1 / 60) * 10);
          const rim = (out, phi) => out.set(0.15 * Math.cos(phi), 1.33 + 0.15 * Math.sin(phi) * 0.825, 0.43 + 0.15 * Math.sin(phi) * 0.565);
          rim(this.handTargets[0], Math.PI - 0.35 - this._steer);
          rim(this.handTargets[1], 0.35 - this._steer);
          headR.y *= 0.3;
        } else {
          this.handTargets[0].set(-0.22, 1.05, 0.27);
          this.handTargets[1].set(0.22, this.hasBeer ? 1.2 : 1.05, 0.27);
        }
        clubDir = new THREE.Vector3(-0.1, -1, 0.35).normalize(); // the club rides down in the footwell
        break;
      }
      case 'dead': {
        // blacked out: topple over backwards and lie there
        const k = Math.min(1, st / 0.9);
        const fall = k * k;
        body.rotation.x += -1.5 * fall;
        body.position.y += 0.16 * fall + Math.sin(Math.min(1, st / 0.9) * Math.PI) * 0.1;
        headR.x = 0.3 * fall;
        headR.y = 0.6 * fall;
        this.pose.knee = 0.25 * (1 - fall) + 0.1;
        legs[0].z = -0.15 * fall; legs[1].z = 0.2 * fall;
        this.handTargets[0].set(-0.55 * fall - 0.25 * (1 - fall), 1.0 + 0.3 * fall, 0.1);
        this.handTargets[1].set(0.6 * fall + 0.25 * (1 - fall), 1.1 + 0.4 * fall, 0.1);
        clubDir = new THREE.Vector3(-1, 0.2, 0.2).normalize();
        break;
      }
      default: {
        // idle: weight shifts, breathing, looking around, club resting by the right foot
        const br = Math.sin(t * 1.6) * 0.008;
        body.position.y = br;
        torso.y = Math.sin(t * 0.5) * 0.06;
        // weight drifts from one foot to the other: the free leg softens at the knee, the hip dips on that side
        const ws = Math.sin(t * 0.37 + this.sipPhase * 0.7), fr = Math.max(0, -ws), fl = Math.max(0, ws);
        legs[0].x = -0.1 * fr; legs[1].x = -0.1 * fl;
        this.pose.abs = { K: [0.2 * fr, 0.2 * fl], a: [0, 0] };
        this.pose.pelvis.z = -0.03 * ws;
        torso.z = Math.sin(t * 0.31) * 0.02 + 0.035 * ws;
        headR.y = Math.sin(t * 0.37) * 0.35;
        headR.x = Math.sin(t * 0.23) * 0.08;
        this.handTargets[0].set(-0.26, 0.9, 0.16);
        this.handTargets[1].set(0.25, 0.85, 0.04);
        clubDir = new THREE.Vector3(-0.1, -1, 0.3).normalize();
        if (this.hasBeer) {
          // hold the beer up a little, with an occasional sip
          const cyc = (t + this.sipPhase) % 9;
          const sip = cyc < 1.8 ? Math.sin((cyc / 1.8) * Math.PI) : 0;
          this.handTargets[1].set(0.25 - 0.17 * sip, 0.98 + 0.55 * sip, 0.16 + 0.05 * sip);
          this._leftThumb = new THREE.Vector3(0, 1 - sip * 1.2, 0.5).normalize();
          headR.x += -0.25 * sip;
        }
      }
    }
    // shotgunning on the move (walking / in the cart): arms, head and chest only, the legs keep doing their thing
    if (this.chugT != null) {
      this.chugT += this._dt || 0;
      if (this.chugT > 3.4 || !['walk', 'sit', 'idle'].includes(this.state)) this.chugT = null;
      else {
        torso.set(0, 0, 0); headR.set(0, 0, 0);
        this._chugUpper(this.chugT);
        clubDir = this._chugClub;
      }
    }
    // drunk body language. Two layers: a slow background sway and slump (head nodding, shoulders down), and the balance model
    // (_balance): the whole body tips over the feet like an inverted pendulum, the hips slide and the chest swings back to catch
    // it, the head lags and rolls, the arms go out for balance and the planted feet stay planted while it all happens
    const L = this.drunk;
    const live = this.state !== 'dead' && this.state !== 'sit' && this.state !== 'puke';
    const mobile = this.state === 'walk' || this.state === 'idle';
    if (L > 0 && live) {
      const sw = Math.sin(t * 0.9) * 0.6 + Math.sin(t * 2.3 + 1) * 0.25, base = mobile ? 0.6 : 1; // (walking / standing: the balance model does most of it)
      body.rotation.z += sw * 0.045 * L * base;
      body.rotation.x += Math.sin(t * 0.7 + 2) * 0.025 * L;
      if (this.state !== 'swinging' && this.state !== 'address') body.position.x += Math.sin(t * 0.45) * 0.06 * L * base;
      torso.z += sw * 0.05 * L * base;
      torso.x += 0.06 * L;
      headR.x += 0.12 * L + Math.max(0, Math.sin(t * 0.37)) * 0.25 * L * L;
      headR.y += Math.sin(t * 0.8) * 0.12 * L;
    }
    // roam's lurch (mine only; it also moves me): fades unless roam keeps refreshing it
    if (performance.now() - (this.stumbleAt || 0) > 150) this.stumble = 0;
    const sb = this.stumble || 0;
    const bal = this._bal;
    const A = Math.max(-1.3, Math.min(1.3, (mobile && D > 0.04 ? bal.lat : 0) + sb)); // sideways balance error, + = toward +x (the golfer's left)
    if (mobile && (Math.abs(A) > 0.01 || D > 0.04)) {
      const walking = this.state === 'walk', k = walking ? 1 : 0.75;
      const a = Math.abs(A), sd = Math.sign(A);
      body.rotation.z += -sd * 0.3 * a * k;                  // the legs and hips tip one way...
      body.position.x += sd * 0.09 * a * k;                  // ...the hips slide that way...
      torso.z += sd * 0.2 * a * k;                           // ...and the chest swings back over them
      torso.x += 0.1 * a + bal.fwd * 0.2 * k;                // hunched, with a forward / backward rock
      body.rotation.x += bal.fwd * 0.05 * k;
      // the loose head lags behind and rolls the other way
      headR.z += (bal.head * 0.34 - sb * 0.1) * k;
      headR.x += bal.fwd * 0.18 + 0.05 * a;
      headR.y += Math.sin(this._balT * 1.3 + this.sipPhase) * 0.1 * D;
      // hiccup
      const hk = this._balT - bal.hicT;
      if (hk >= 0 && hk < 0.4) { const hv = Math.sin((hk / 0.4) * Math.PI); torso.x -= 0.09 * hv; headR.x -= 0.16 * hv; body.position.y += 0.012 * hv; }
      // feet: stay put while the body sways over them (a planted foot is counter-rotated by how far the hip has slid), wide
      // or crossed steps where a foot lands, and the outside foot takes a catch step on a big lurch
      const shift = body.position.x;
      for (let i = 0; i < 2; i++) {
        const out = i === 0 ? -1 : 1;                        // sign of "outward" for this leg's z
        const sp = this._swingPhase ? this._swingPhase[i] : -1, planted = sp < 0;
        // a planted foot is counter-rotated by how far the hip has slid; a swinging one is free until it comes in to land (no pop at the strike)
        legs[i].z += (-shift / 0.85) * (planted ? 1 : 1 - Math.sin(Math.PI * sp));
        if (walking) legs[i].z += out * bal.stepW[i] * 0.2;
        if (sd && (i === 1) === (sd > 0)) legs[i].z += out * a * a * 0.2 * (walking && planted ? 0.4 : 1); // outside leg
      }
      if (!walking) {
        // standing: soft, wobbling knees, and the legs shuffle as the weight moves
        const kn = 0.1 * D + 0.14 * a;
        legs[0].x -= kn * 0.5; legs[1].x -= kn * 0.5;
        const ab = this.pose.abs || (this.pose.abs = { K: [0, 0], a: [0, 0] });
        ab.K = [Math.max(ab.K[0], kn), Math.max(ab.K[1], kn)];
      }
      // arms: swing loose, and throw the arm opposite the lean up and out for balance (more on a real lurch)
      if (!this.chugging) {
        const hr = this.handTargets[0], hl = this.handTargets[1];
        const out = (walking ? 0.5 : 0.28) * a, up = (walking ? 0.55 : 0.3) * a;
        const lag = Math.sin(this._balT * 3.1) * 0.03 * D;
        if (sd > 0) { hr.x -= out; hr.y += up; hr.z += 0.1 * a; hl.x += 0.06 * a; hl.y -= 0.06 * a; }
        else if (sd < 0) { hl.x += out; hl.y += up; hl.z += 0.1 * a; hr.x -= 0.06 * a; hr.y -= 0.06 * a; }
        hr.y += lag; hl.y -= lag;
        hl.y += Math.max(-0.05, Math.min(0.05, -bal.latV * 0.015)); // the beer sloshes
      }
    }
    if (this.lids) {
      const blinkT = (t + this.sipPhase) % (4 - L * 1.5);
      const blink = blinkT < 0.12 ? Math.sin((blinkT / 0.12) * Math.PI) : 0;
      for (const lid of this.lids) lid.rotation.x = 0.3 + 0.75 * L + Math.sin(t * 0.5) * 0.08 * L + blink * (1.1 - 0.6 * L) + (this.state === 'dead' ? 1.2 : this.state === 'puke' ? 0.5 : 0);
    }
    if (this.beer) this.beer.visible = this.hasBeer && (this.state === 'idle' || this.state === 'drink' || this.state === 'walk' || this.state === 'sad' || this.state === 'sit') || this.chugging;
    this._applyRig(clubDir || new THREE.Vector3(0, -1, 0), gripBoth);
  }

  // ---- skeleton posing -------------------------------------------------
  _bodySpace(name, outPos, outQ, parentOnly = false) {
    // forward kinematics in the body's local space (bones carry no scale).
    // parentOnly: outQ is the parent's frame (excludes the bone's own rotation), as needed to set that rotation.
    const chain = [];
    for (let n = name; n; n = BONE_PARENT[n]) chain.unshift(this.bones[n]);
    outPos.set(0, 0, 0); outQ.identity();
    for (let i = 0; i < chain.length; i++) {
      const b = chain[i];
      outPos.add(b.position.clone().applyQuaternion(outQ));
      if (!(parentOnly && i === chain.length - 1)) outQ.multiply(b.quaternion);
    }
  }

  _applyRig(clubDir, gripBoth) {
    const B = this.bones, P = this.pose;
    const e = new THREE.Euler();
    // spine: bend at the hips first, then the back; twist builds up toward the shoulders
    B.hips.quaternion.setFromEuler(e.set(P.torso.x * 0.45 + P.pelvis.x, P.torso.y * 0.3 + P.pelvis.y, P.torso.z * 0.3 + P.pelvis.z));
    B.spine.quaternion.setFromEuler(e.set(P.torso.x * 0.3, P.torso.y * 0.3, P.torso.z * 0.35));
    B.chest.quaternion.setFromEuler(e.set(P.torso.x * 0.25, P.torso.y * 0.4, P.torso.z * 0.35));
    B.neck.quaternion.setFromEuler(e.set(P.head.x * 0.4 - P.torso.x * 0.25, P.head.y * 0.4, P.head.z * 0.4));
    B.head.quaternion.setFromEuler(e.set(P.head.x * 0.6 - P.torso.x * 0.2, P.head.y * 0.6, P.head.z * 0.6));
    // legs stay in body space whatever the pelvis does; knees flex with feet kept flat
    const hipsInv = B.hips.quaternion.clone().invert();
    ['L', 'R'].forEach((s, i) => {
      const L = P.legs[i === 0 ? 1 : 0]; // pose.legs[0] is the right leg, like the arms
      if (P.abs) {
        // each joint set directly: thigh pitch L.x, knee flexion K, and the foot's own pitch a (0 = flat on the ground)
        const K = P.abs.K[i === 0 ? 1 : 0] ?? 0, an = P.abs.a[i === 0 ? 1 : 0] ?? 0;
        B['thigh.' + s].quaternion.copy(hipsInv).multiply(qb.setFromEuler(e.set(L.x, L.y, L.z)));
        B['shin.' + s].quaternion.setFromEuler(e.set(K, 0, 0));
        B['foot.' + s].quaternion.setFromEuler(e.set(-(L.x + K) + an, 0, 0));
      } else {
        B['thigh.' + s].quaternion.copy(hipsInv).multiply(qb.setFromEuler(e.set(L.x - P.knee, L.y, L.z)));
        B['shin.' + s].quaternion.setFromEuler(e.set(P.knee * 2, 0, 0));
        B['foot.' + s].quaternion.setFromEuler(e.set(-P.knee, 0, 0));
      }
    });

    // arms: each hand closes around its grip point; solve the wrist position, then two-bone IK
    ['R', 'L'].forEach((side, i) => {
      const grip = this.handTargets[i];
      const holds = i === 0 || gripBoth;
      const X = new THREE.Vector3();
      if (holds) X.copy(clubDir); // thumbs point down the shaft
      else if (side === 'L' && this._leftThumb) X.copy(this._leftThumb);
      else X.set(0, 0, 1);
      const shPos = new THREE.Vector3(), shQ = new THREE.Quaternion();
      this._bodySpace('upperArm.' + side, shPos, shQ, true);
      let fore = grip.clone().sub(shPos).normalize();
      let wrist = grip.clone();
      let handQ = new THREE.Quaternion();
      const pole = new THREE.Vector3(side === 'R' ? -1 : 1, -0.6, -0.45).normalize();
      let sol = null;
      for (let it = 0; it < 2; it++) {
        handQ = handFrame(X, fore, side === 'R', this._thumb[side]);
        const gl = GRIP_LOCAL.clone();
        if (side === 'R') gl.x *= -1;
        wrist = grip.clone().sub(gl.applyQuaternion(handQ));
        sol = solveTwoBone(shPos, wrist, this.UA, this.FA, pole);
        fore = sol.wrist.clone().sub(sol.elbow).normalize();
      }
      // upper arm
      const upQ = alignFrames(this.restDir['upper' + side], new THREE.Vector3(0, 0, -1), sol.elbow.clone().sub(shPos).normalize(), sol.pole);
      B['upperArm.' + side].quaternion.copy(shQ.clone().invert()).multiply(upQ);
      const faQ = alignFrames(this.restDir['fore' + side], new THREE.Vector3(0, 0, -1), fore, sol.pole);
      B['foreArm.' + side].quaternion.copy(upQ.clone().invert()).multiply(faQ);
      handQ = handFrame(X, fore, side === 'R', this._thumb[side]);
      this._thumb[side] = new THREE.Vector3(1, 0, 0).applyQuaternion(handQ).multiplyScalar(side === 'R' ? -1 : 1);
      B['hand.' + side].quaternion.copy(faQ.clone().invert()).multiply(handQ);
    });
    this._limitRates();
    // club sits in the right hand
    const hp = new THREE.Vector3(), hq = new THREE.Quaternion();
    this._bodySpace('hand.R', hp, hq);
    const gl = GRIP_LOCAL.clone(); gl.x *= -1;
    const gripW = hp.add(gl.applyQuaternion(hq));
    this.club.position.copy(gripW).addScaledVector(clubDir, -0.1 * this.club.scale.y);
    // orient the club by carrying last frame's orientation along (no flips when it points up),
    // gently pulled back toward the canonical orientation while the club points down
    const cq = this.club.quaternion;
    if (!this._clubInit) { cq.setFromUnitVectors(DOWN, clubDir); this._clubInit = true; }
    else {
      const cur = DOWN.clone().applyQuaternion(cq);
      const target = new THREE.Quaternion().setFromUnitVectors(cur, clubDir).multiply(cq);
      if (clubDir.y < 0.3) target.slerp(new THREE.Quaternion().setFromUnitVectors(DOWN, clubDir), Math.min(1, this._dt * 6 * (0.3 - clubDir.y)));
      cq.rotateTowards(target, (this.state === 'swinging' ? 40 : 12) * Math.min(0.1, this._dt));
    }
  }

  // Limit how fast any joint can turn per second so a sudden pose change (new animation,
  // swing start) blends over a few frames instead of popping.
  _limitRates() {
    const bones = Object.values(this.bones);
    const maxStep = (this.state === 'swinging' ? 40 : 12) * Math.min(0.1, this._dt);
    if (!this._prevQ) this._prevQ = bones.map((b) => b.quaternion.clone());
    else bones.forEach((b, i) => {
      const p = this._prevQ[i];
      p.rotateTowards(b.quaternion, maxStep);
      b.quaternion.copy(p);
    });
  }

  _victory(st, setClub) {
    const kind = this.cosmetics.victory || 'jump';
    const body = this.body;
    const P = this.pose;
    const t = st;
    switch (kind) {
      case 'dance': {
        body.position.x = Math.sin(t * 6) * 0.06;
        P.torso.z = Math.sin(t * 6) * 0.15;
        P.torso.y = Math.sin(t * 3) * 0.4;
        const a = Math.sin(t * 6);
        this.handTargets[0].set(-0.42, 1.45 + a * 0.4, 0.2);
        this.handTargets[1].set(0.42, 1.45 - a * 0.4, 0.2);
        P.legs[0].x = -Math.max(0, a) * 0.4;
        P.legs[1].x = -Math.max(0, -a) * 0.4;
        P.knee = Math.abs(a) * 0.15;
        setClub(new THREE.Vector3(-0.5, 1, 0).normalize());
        break;
      }
      case 'spin': {
        body.rotation.y = t * 7;
        body.position.y = Math.abs(Math.sin(t * 3.5)) * 0.12;
        this.handTargets[0].set(-0.78, 1.42, 0);
        this.handTargets[1].set(0.78, 1.42, 0);
        setClub(new THREE.Vector3(-1, 0.1, 0).normalize());
        break;
      }
      case 'flex': {
        body.position.y = Math.abs(Math.sin(t * 4)) * 0.03;
        const p = Math.sin(t * 4) * 0.04;
        this.handTargets[0].set(-0.38, 1.6 + p, 0.02);
        this.handTargets[1].set(0.38, 1.6 + p, 0.02);
        P.torso.y = Math.sin(t * 2) * 0.25;
        P.knee = 0.1;
        setClub(new THREE.Vector3(0, 1, 0.2).normalize());
        break;
      }
      case 'twirl': {
        this.handTargets[0].set(-0.1, 1.98, 0.12);
        this.handTargets[1].set(0.3, 1.0, 0.1);
        const a = t * 12;
        setClub(new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).normalize());
        body.position.y = Math.abs(Math.sin(t * 6)) * 0.05;
        break;
      }
      case 'backflip': {
        const cyc = t % 2.2;
        if (cyc < 0.9) {
          const k = cyc / 0.9;
          body.position.y = Math.sin(k * Math.PI) * 1.2;
          body.rotation.x = -k * Math.PI * 2;
          P.knee = Math.sin(k * Math.PI) * 0.6;
          this.handTargets[0].set(-0.3, 1.3, 0.3);
          this.handTargets[1].set(0.3, 1.3, 0.3);
        } else {
          this.handTargets[0].set(-0.45, 1.98, 0.1);
          this.handTargets[1].set(0.45, 1.98, 0.1);
        }
        setClub(new THREE.Vector3(0.2, 1, 0).normalize());
        break;
      }
      default: {
        // jump + fist pump
        const j = Math.max(0, Math.sin(t * 6));
        body.position.y = j * 0.4;
        P.knee = (1 - j) * 0.3;
        this.handTargets[0].set(-0.3, 1.98 + j * 0.06, 0.1);
        this.handTargets[1].set(0.32, 1.3 + j * 0.5, 0.25);
        P.legs[0].x = -j * 0.3; P.legs[1].x = j * 0.15;
        setClub(new THREE.Vector3(0.1, 1, 0.1).normalize());
      }
    }
  }

  dispose() {
    this._disposeParts();
    this.root.parent?.remove(this.root);
  }
}

// rotation taking a rest frame (dir, pole) onto a target frame (dir, pole)
function alignFrames(d0, p0, d1, p1) {
  const a = frameQ(d0, p0), b = frameQ(d1, p1);
  return b.multiply(a.invert());
}
function frameQ(d, p) {
  const x = d.clone().normalize();
  const y = p.clone().addScaledVector(x, -p.dot(x));
  if (y.lengthSq() < 1e-8) y.set(0, 1, 0).addScaledVector(x, -x.y);
  y.normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(m4.makeBasis(x, y, z));
}
// hand mesh frame: +x thumb (down the shaft), +y back toward the forearm, +z out of the palm
// (the right hand mesh is mirrored in x, so its bone's +x must point opposite to the thumb)
function handFrame(thumb, forearmDir, mirrored, prevThumb) {
  const y = forearmDir.clone().multiplyScalar(-1);
  const t = thumb.clone();
  t.addScaledVector(y, -t.dot(y));
  // when the club lines up with the forearm the thumb direction is ill-defined: lean on last frame's
  if (prevThumb) {
    const w = 0.35 * Math.max(0, 1 - t.length() / 0.6);
    if (w > 0) t.addScaledVector(prevThumb.clone().addScaledVector(y, -prevThumb.dot(y)), w / Math.max(0.05, t.length() + w));
  }
  const x = mirrored ? t.multiplyScalar(-1) : t;
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(m4.makeBasis(x, y, z));
}
function solveTwoBone(a, target, l1, l2, poleHint) {
  const d = target.clone().sub(a);
  let len = d.length();
  const maxL = (l1 + l2) * 0.999, minL = Math.abs(l1 - l2) + 0.01;
  len = Math.min(maxL, Math.max(minL, len));
  const dn = d.normalize();
  const cosA = (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len);
  const along = l1 * cosA, h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const pole = poleHint.clone().addScaledVector(dn, -poleHint.dot(dn)).normalize();
  const elbow = a.clone().addScaledVector(dn, along).addScaledVector(pole, h);
  const wrist = a.clone().addScaledVector(dn, len);
  return { elbow, wrist, pole };
}
