// In-match controller: turn flow, aiming & shooting input, trajectory playback, cameras, HUD, effects.
import * as THREE from 'three';
import { getField } from '/shared/field.js';
import { simulateShot, CLUBS, CLUB_ORDER, FRAME_DT, SURFACES } from '/shared/physics.js';
const TRIP_POWER = 1.15; // magic mushrooms: +15% distance while you're tripping
import { COURSE_MAP } from '/shared/courses.js';
import { mulligansFor } from '/shared/room.js';
import { Character } from './character.js';
import { Roam } from './roam.js';
import { Beer } from './beer.js';
import { Race } from './race.js';
import { Party } from './party.js';
import { Pickups } from './pickups.js';
import { Bets } from './bets.js';
import { Dares } from './dares.js';
import { makeTextSprite, makeBallPin, radialTexture } from './world.js';
import { TripWorld } from './trip.js';
import { CATALOG, PLAYER_COLORS, scoreName, fmtToPar } from './cosmetics.js';
import { gearOf, beerFx } from './shop.js';
import { progress, badgeOf } from './progress.js';

const WINDUP = 0.38;
const BALL_VIS_R = 0.09;
const CLUB_RANGE = { driver: 235, iron: 175, wedge: 100, putter: 25 };
// accuracy step: seconds for the needle to cross the whole meter, and half-width of the green zone
const SWEEP = { driver: 0.7, iron: 0.8, wedge: 0.9, putter: 1.05 };
const ZONE_W = { driver: 0.045, iron: 0.055, wedge: 0.065, putter: 0.08 };
const ZONE_C = 0.07;
const LIE_ACC = { rough: 0.8, deep: 0.6, waste: 0.75, beach: 0.75, sand: 0.7 };
const $ = (id) => document.getElementById(id);
// distances live in meters under the hood but are shown in yards
const YD = 1.09361;
const yd = (m) => { const v = m * YD; return v < 10 ? v.toFixed(1) : String(Math.round(v)); };

// How far a putt of a given power rolls on flat ground of a surface (real physics, cached).
const puttCache = new Map();
function puttDistance(power, surface, mini) {
  const key = `${surface}|${mini}|${power.toFixed(3)}`;
  if (puttCache.has(key)) return puttCache.get(key);
  const big = 1e5;
  const flat = {
    kind: mini ? 'mini' : 'golf', trees: [], treesNear: () => [], obstacles: [], portals: [],
    height: () => 0, surface: () => surface, waterLevelAt: () => -99,
    normal: (x, z, o) => { o = o || {}; o.x = 0; o.y = 1; o.z = 0; return o; },
    solid: () => -10, regionSD: () => -1,
    pin: { x: big, y: 0, z: big }, playBounds: { minX: -big, maxX: big, minZ: -big, maxZ: big },
  };
  const r = simulateShot(flat, { start: [0, 0, 0], yaw: 0, club: 'putter', power, seed: 1 });
  const d = Math.hypot(r.final.pos[0], r.final.pos[2]);
  puttCache.set(key, d);
  return d;
}
const TRAIL_N = 150, TRAIL_STEP = 0.32; // trail points, and the most gap (metres) left between two of them
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// A golf ball's dimples, as a bump map: staggered rows of round dents, stretched towards the poles so they stay round on the sphere.
let DIMPLES = null;
function ballDimples() {
  if (DIMPLES) return DIMPLES;
  const W = 512, H = 256, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  const rows = 26, r = H / rows * 0.5 * 0.82;
  for (let j = 0; j < rows; j++) {
    const y = (j + 0.5) / rows * H, s = Math.max(Math.sin((j + 0.5) / rows * Math.PI), 0.12);
    const n = Math.max(6, Math.round(W * s / (r * 2.15))), step = W / n;
    for (let i = 0; i < n; i++) {
      const x = (i + (j % 2 ? 0.5 : 0)) * step, rx = r / s * Math.min(1, s * 1.4);
      const gr = g.createRadialGradient(x, y, 0, x, y, rx);
      gr.addColorStop(0, '#303030'); gr.addColorStop(0.7, '#a0a0a0'); gr.addColorStop(1, '#ffffff');
      g.save(); g.translate(x, y); g.scale(1, r / rx); g.translate(-x, -y); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill();
      if (x + rx > W) { g.translate(-W, 0); g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill(); }
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return (DIMPLES = t);
}
const damp = (k, dt) => 1 - Math.exp(-k * dt);

// Particle shapes. 'dot' is a crisp little round speck, 'fleck' a tumbling square-ish chip (dirt, sand, confetti),
// 'glow' a soft additive blob (fireworks, sparks) and 'dust' a soft puff that grows and thins out (smoke, dust).
const SHAPE = { dot: 0, fleck: 1, glow: 2, dust: 3 };
const PARTICLE_VS = `
  attribute vec4 aA;      // age (1 -> 0), size multiplier, shape, alpha multiplier
  attribute float aSeed;
  uniform float uSize; uniform float uScale;
  varying vec3 vCol; varying vec4 vA; varying float vSeed;
  #include <fog_pars_vertex>
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    float age = clamp(aA.x, 0.0, 1.0);
    float grow = step(2.5, aA.z);
    float k = mix(0.35 + 0.65 * sqrt(age), 0.8 + 1.7 * (1.0 - age), grow);
    gl_PointSize = max(uSize * aA.y * k * uScale / -mvPosition.z, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    vCol = color; vA = aA; vSeed = aSeed;
    #include <fog_vertex>
  }`;
const PARTICLE_FS = `
  varying vec3 vCol; varying vec4 vA; varying float vSeed;
  #include <fog_pars_fragment>
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float shape = vA.z;
    float a;
    vec3 col = vCol;
    if (shape < 0.5) {                       // dot: round, crisp edge, a touch of shading
      float d = length(p);
      a = 1.0 - smoothstep(0.78, 1.0, d);
      col *= 1.0 - 0.18 * smoothstep(0.0, 1.0, p.y * 0.5 + 0.5);
    } else if (shape < 1.5) {                // fleck: rotated chip with a squared-off corner or two
      float r = vSeed * 6.2831 + (1.0 - vA.x) * (2.0 + vSeed * 6.0);
      float c = cos(r), s = sin(r);
      vec2 q = mat2(c, -s, s, c) * p;
      q.x *= 0.65 + 0.5 * fract(vSeed * 7.0);
      float d = max(abs(q.x), abs(q.y));
      a = 1.0 - smoothstep(0.72, 0.92, d);
      col *= 0.82 + 0.3 * fract(vSeed * 13.0) + 0.12 * q.y;
    } else if (shape < 2.5) {                // glow: soft hot centre
      float d = length(p);
      a = pow(max(1.0 - d, 0.0), 1.6);
    } else {                                 // dust: very soft, thin
      float d = length(p);
      a = smoothstep(1.0, 0.0, d); a *= a * 0.55;
    }
    a *= vA.w * smoothstep(0.0, 0.3, vA.x);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export class Particles {
  constructor(scene, size, max = 1500, additive = false) {
    this.max = max;
    this.shape = additive ? 'glow' : 'dot';
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.life0 = new Float32Array(max);
    this.aA = new Float32Array(max * 4);
    this.seed = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.n = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aA', new THREE.BufferAttribute(this.aA, 4));
    g.setAttribute('aSeed', new THREE.BufferAttribute(this.seed, 1));
    this.geo = g;
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uSize: { value: size }, uScale: { value: 400 } }]),
      vertexShader: PARTICLE_VS, fragmentShader: PARTICLE_FS, vertexColors: true, fog: true,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    const sz = new THREE.Vector2();
    this.points.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(sz); mat.uniforms.uScale.value = sz.y * 0.5; };
    scene.add(this.points);
  }
  emit(p, count, { speed = 3, up = 3, colors = ['#ffffff'], life = 1.5, gravity = 9.8, drag = 0.5, spread = 1, shape = this.shape, size = 1, alpha = 1 } = {}) {
    const c = new THREE.Color();
    const sh = SHAPE[shape] ?? 0;
    for (let k = 0; k < count; k++) {
      const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.2 * spread; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.2 * spread;
      const a = Math.random() * Math.PI * 2, r = Math.random() * speed;
      this.vel[i * 3] = Math.cos(a) * r; this.vel[i * 3 + 1] = up * (0.5 + Math.random()); this.vel[i * 3 + 2] = Math.sin(a) * r;
      c.set(colors[Math.floor(Math.random() * colors.length)]);
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.life[i] = this.life0[i] = life * (0.6 + Math.random() * 0.6);
      this.grav[i] = gravity; this.drag[i] = drag;
      this.aA[i * 4] = 1; this.aA[i * 4 + 1] = size * (0.6 + Math.random() * 0.8); this.aA[i * 4 + 2] = sh; this.aA[i * 4 + 3] = alpha;
      this.seed[i] = Math.random();
    }
  }
  update(dt) {
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) continue;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 2] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt;
      for (let a = 0; a < 3; a++) this.pos[w * 3 + a] = this.pos[i * 3 + a] + this.vel[i * 3 + a] * dt, this.vel[w * 3 + a] = this.vel[i * 3 + a], this.col[w * 3 + a] = this.col[i * 3 + a];
      this.life[w] = this.life[i]; this.life0[w] = this.life0[i]; this.grav[w] = this.grav[i]; this.drag[w] = this.drag[i];
      this.aA[w * 4] = this.life[i] / this.life0[i]; this.aA[w * 4 + 1] = this.aA[i * 4 + 1]; this.aA[w * 4 + 2] = this.aA[i * 4 + 2]; this.aA[w * 4 + 3] = this.aA[i * 4 + 3];
      this.seed[w] = this.seed[i];
      w++;
    }
    this.n = w;
    this.geo.setDrawRange(0, w);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.aA.needsUpdate = true;
    this.geo.attributes.aSeed.needsUpdate = true;
  }
  dispose() { this.points.parent?.remove(this.points); this.geo.dispose(); this.points.material.dispose(); }
}

export class Game {
  constructor(app, net) {
    this.app = app;
    this.net = net;
    this.myId = net.playerId;
    this.world = app.world;
    this.camera = app.camera;
    this.scene = app.world.scene;
    this.queue = [];
    this.holdUntil = 0;
    this.playback = null;
    this.balls = new Map();
    this.chars = new Map();
    this.remoteAim = {};
    this.emotes = [];
    this.aim = { yaw: 0, club: 'driver', spin: 0, power: 0, charging: false, phase: 0 };
    this.keys = {};
    this.camMode = 'aim';
    this.camPos = new THREE.Vector3(0, 30, -30);
    this.camLook = new THREE.Vector3();
    this.zoom = 1;
    this.overview = false;
    this.shake = 0;
    this.holeKey = null;
    this.paused = false;
    this.lastAimSent = 0;
    this.finished = false;
    this.particles = new Particles(this.scene, 0.22, 2500);
    this.fireworks = new Particles(this.scene, 3.5, 1500, true);
    this._buildAimVisuals();
    this.roam = new Roam(this);
    this.beer = new Beer(this);
    this.pickups = new Pickups(this);
    this.bets = new Bets(this);
    this.dares = new Dares(this);
    this.unsubs = [
      net.on('move', (m) => this.roam.onMove(m)),
      net.on('cart', (m) => this.roam.onCart(m)),
      net.on('act', (m) => {
        if (m.act === 'tip' || m.act === 'knock' || m.act === 'slip' || m.act === 'slap') { this.roam.onAct(m); return; }
        if ((m.act === 'drink' || m.act === 'puke') && this.snap && m.n != null) { (this.snap.beers ||= {})[m.playerId] = m.n; this._refreshHud(); }
        this.beer.onAct(m);
      }),
      net.on('raceMove', (m) => this.race?.onMove(m)),
      net.on('partyProg', (m) => this.party?.onProg(m)),
      net.on('match', (m) => this.queue.push(m)),
      net.on('shot', (m) => this.queue.push(m)),
      net.on('aim', (m) => { this.remoteAim[m.playerId] = { ...m, t: performance.now() }; }),
      net.on('chat', (m) => this.addChat(m)),
      net.on('emote', (m) => this.showEmote(m.playerId, m.emote)),
    ];
    this._bindInput();
    $('hud').classList.remove('hidden');
    $('hud-chat-log').innerHTML = '';
  }

  // ---------------------------------------------------------------- setup helpers
  _buildAimVisuals() {
    // The shot guide, three parts: a glowing ribbon tracing the flight (a clean line, not a row of dots, so from behind the
    // ball it reads as a thin streak into the sky), a path of chevrons painted on the grass underneath it that marches toward
    // the target (this is the part that reads from behind the ball), and a proper landing reticle.
    const N = 64;
    this.arcN = N;
    const arcGeo = this.arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    arcGeo.setAttribute('aTan', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
    arcGeo.setAttribute('aD', new THREE.BufferAttribute(new Float32Array(N * 2), 1));
    arcGeo.setAttribute('aI', new THREE.BufferAttribute(Float32Array.from({ length: N * 2 }, (_, i) => i >> 1), 1));
    arcGeo.setAttribute('aSide', new THREE.BufferAttribute(Float32Array.from({ length: N * 2 }, (_, i) => (i & 1 ? 1 : -1)), 1));
    const ind = [];
    for (let i = 0; i < N - 1; i++) { const q = i * 2; ind.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    arcGeo.setIndex(ind);
    const arcMat = new THREE.ShaderMaterial({
      uniforms: { uN: { value: N }, uRes: { value: new THREE.Vector2(1280, 720) }, uWidth: { value: 3 }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#fff1c9') } },
      vertexShader: `attribute vec3 aTan; attribute float aSide; attribute float aI; attribute float aD;
        uniform float uN; uniform vec2 uRes; uniform float uWidth; varying float vT; varying float vSide; varying float vD;
        void main(){
          vT = aI / max(uN - 1.0, 1.0); vSide = aSide; vD = aD;
          vec4 p0 = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          vec4 p1 = projectionMatrix * modelViewMatrix * vec4(position + aTan, 1.0);
          vec2 d = (p1.xy / p1.w - p0.xy / p0.w) * uRes;
          d = length(d) > 1e-4 ? normalize(d) : vec2(0.0, 1.0);
          vec2 off = vec2(-d.y, d.x) * aSide * uWidth * mix(1.0, 0.45, vT) / uRes * 2.0;
          gl_Position = p0 + vec4(off * p0.w, 0.0, 0.0);
        }`,
      fragmentShader: `uniform vec3 uColor; uniform float uTime; varying float vT; varying float vSide; varying float vD;
        void main(){
          float edge = 1.0 - smoothstep(0.0, 1.0, abs(vSide));
          edge *= edge;                                                       // soft glow, no hard rim
          float pulse = pow(0.5 + 0.5 * sin(vD * 0.2 - uTime * 6.0), 6.0);   // packets of light running toward the target
          float a = edge * (0.12 + 0.6 * pulse) * mix(1.0, 0.6, vT) * (1.0 - smoothstep(0.88, 1.0, vT));
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.5 * pulse), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.arc = new THREE.Mesh(arcGeo, arcMat);
    const rs = new THREE.Vector2();
    this.arc.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(rs); arcMat.uniforms.uRes.value.copy(rs); arcMat.uniforms.uWidth.value = Math.max(3, rs.y / 170); };
    this.arc.frustumCulled = false;
    this.arc.renderOrder = 5;
    // chevrons on the ground
    const M = 72;
    this.trackN = M;
    const trGeo = this.trackGeo = new THREE.BufferGeometry();
    trGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(M * 2 * 3), 3));
    trGeo.setAttribute('aD', new THREE.BufferAttribute(new Float32Array(M * 2), 1));
    trGeo.setAttribute('aU', new THREE.BufferAttribute(Float32Array.from({ length: M * 2 }, (_, i) => (i & 1 ? 1 : -1)), 1));
    const tind = [];
    for (let i = 0; i < M - 1; i++) { const q = i * 2; tind.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    trGeo.setIndex(tind);
    this.track = new THREE.Mesh(trGeo, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uLen: { value: 50 }, uFreq: { value: 0.24 }, uLead: { value: 5 }, uColor: { value: new THREE.Color('#fff1c9') } },
      vertexShader: 'attribute float aD; attribute float aU; varying float vD; varying float vU; void main(){ vD = aD; vU = aU; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uLen; uniform float uFreq; uniform float uLead; varying float vD; varying float vU;
        void main(){
          float u = abs(vU);
          float ph = fract(vD * uFreq + u * 0.28 - uTime * 0.7);                  // V-shaped bands, point of the V leading
          float outer = smoothstep(0.0, 0.06, ph) * (1.0 - smoothstep(0.3, 0.38, ph));
          float inner = smoothstep(0.05, 0.11, ph) * (1.0 - smoothstep(0.24, 0.3, ph));
          float lead = smoothstep(uLead * 0.1, uLead, vD);
          float tail = 1.0 - smoothstep(uLen * 0.5, uLen * 0.98, vD);
          float side = 1.0 - smoothstep(0.78, 1.0, u);
          float a = outer * side * lead * tail * 0.9;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(vec3(0.05, 0.12, 0.05), uColor, inner), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }));
    this.track.frustumCulled = false;
    this.track.renderOrder = 4;
    // landing reticle: outer ring, a slowly turning dashed ring, compass ticks and a centre dot, tinted by what it lands on
    this.landRing = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#fff1c9') } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uColor; uniform float uTime; varying vec2 vP;
        void main(){
          float r = length(vP), ang = atan(vP.y, vP.x);
          float ring = 1.0 - smoothstep(0.0, 0.05, abs(r - 0.93) - 0.03);
          float dash = smoothstep(0.3, 0.5, 0.5 + 0.5 * sin(ang * 14.0 + uTime * 1.8));
          float ring2 = (1.0 - smoothstep(0.0, 0.04, abs(r - 0.72) - 0.018)) * dash;
          float ticks = step(0.5, r) * step(r, 0.84) * (1.0 - smoothstep(0.03, 0.07, min(abs(vP.x), abs(vP.y))));
          float fill = (1.0 - smoothstep(0.0, 0.93, r)) * 0.16;
          float dot = 1.0 - smoothstep(0.05, 0.09, r);
          float a = max(max(ring, ring2 * 0.85), max(ticks * 0.8, max(fill, dot)));
          a *= 1.0 - smoothstep(0.96, 1.0, r);
          if (a < 0.01) discard;
          vec3 c = mix(vec3(0.05, 0.1, 0.05), uColor, smoothstep(0.0, 0.5, a + 0.25));
          gl_FragColor = vec4(c, a * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    this.landRing.renderOrder = 5;
    this.scene.add(this.arc, this.track, this.landRing);
    this.arc.visible = this.track.visible = this.landRing.visible = false;
  }

  _bindInput() {
    const canvas = this.app.renderer.domElement;
    this.onKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') { e.target.blur(); this._closeChat(); }
        return;
      }
      if (e.code === 'Tab') { e.preventDefault(); this.showScorecard(true); return; }
      if (this.paused) { if (e.code === 'Escape') { const ui = this.app.ui; if (ui.settingsInGame && ui.current === 'scr-settings') ui.back(); else ui.closePause(); } return; }
      if (e.code === 'Escape') {
        if (this._swinging()) { this._cancelSwing(); return; }
        // Esc closes an open bet / dare popup first, instead of opening the menu on top of it
        for (const pop of [this.bets, this.dares]) if (pop?.panel && !pop.panel.classList.contains('hidden')) { pop.toggle(false); return; }
        this.app.ui.openPause(); return;
      }
      if (e.code === 'Enter') { this._openChat(); e.preventDefault(); return; }
      if (this.party && (e.code === 'Space' || e.code === 'KeyB')) { e.preventDefault(); if (!e.repeat) this.party.press(); return; } // the drinking game
      if (e.code === 'KeyB' && !e.repeat) { this.beer.drink(); return; }
      if (e.code === 'KeyH' && !e.repeat) { this.beer.bong(); return; }
      if (e.code === 'KeyZ' && !e.repeat) { this.beer.zyn(); return; }
      if (e.code === 'KeyM' && !e.repeat) { this.beer.shroom(); return; }
      if (e.code === 'KeyL' && !e.repeat) { this.beer.fireball(); return; }
      if (e.code === 'KeyP' && !e.repeat) { this.beer.pedialyte(); return; }
      if (e.code === 'KeyX' && !e.repeat) { this.beer.gag(); return; }
      if (e.code === 'KeyU' && !e.repeat) { this.unstuck(); return; }
      if (e.code === 'KeyK' && !e.repeat) { this.bets.toggle(); return; }
      if (e.code === 'KeyJ' && !e.repeat) { this.dares.toggle(); return; }
      if (e.code === 'KeyF' && !e.repeat) { this.roam.interact(); return; }
      if (e.code === 'KeyT' && !e.repeat && (this.snap?.mode === 'practice' || this.snap?.order.length === 1)) this.roam.teleport();
      this.keys[e.code] = true;
      if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) this._startCharge(); }
      const mine = this.isMyTurn();
      if (mine && !this._swinging()) {
        if (e.code === 'KeyQ') this._cycleClub(-1);
        if (e.code === 'KeyE') this._cycleClub(1);
        const idx = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
        if (idx >= 0) this._setClub(CLUB_ORDER[idx]);
        if (e.code === 'KeyW') this._setSpin(this.aim.spin + 1);
        if (e.code === 'KeyS') this._setSpin(this.aim.spin - 1);
      }
      if (e.code === 'KeyV') this.overview = !this.overview;
      if (e.code === 'KeyG') this._toggleReadGreen();
      const em = ['Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'].indexOf(e.code);
      if (em >= 0) this.sendEmote(['👍', '😂', '😮', '🔥', '👏'][em]);
      if (this.snap?.mode === 'practice') {
        if (e.code === 'KeyR' && mine) this.net.send({ t: 'resetBall' });
        if (e.code === 'KeyN') this.net.send({ t: 'skipHole' });
      }
    };
    this.onKeyUp = (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Tab') this.showScorecard(false);
      if (e.code === 'Space') this._release();
    };
    this.onPointerDown = (e) => {
      if (this.paused) return;
      if (e.button === 0) this._startCharge();
      if (e.button === 2) { this.dragging = true; this.dragX = e.clientX; if (this._swinging()) this._cancelSwing(); }
    };
    this.onPointerMove = (e) => {
      if (this.dragging && this.isMyTurn() && !this._swinging()) {
        const dx = e.clientX - this.dragX;
        this.dragX = e.clientX;
        this.aim.yaw -= dx * 0.0035 * this.app.settings.sensitivity * (this.field?.kind === 'mini' ? 0.7 : 1);
      }
    };
    this.onPointerUp = (e) => {
      if (e.button === 0) this._release();
      if (e.button === 2) this.dragging = false;
    };
    this.onWheel = (e) => { this.zoom = THREE.MathUtils.clamp(this.zoom * (e.deltaY > 0 ? 1.1 : 0.9), 0.55, 2.6); };
    this.onContext = (e) => e.preventDefault();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    // tabbing away while holding W/A/S/D never sends the key-up: forget held keys so you don't keep driving off
    this.onBlur = () => { for (const k in this.keys) this.keys[k] = false; this.dragging = false; };
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    canvas.addEventListener('contextmenu', this.onContext);
    // HUD buttons
    this.hudClicks = [];
    const bind = (el, fn) => { el.addEventListener('click', fn); this.hudClicks.push([el, fn]); };
    document.querySelectorAll('#hud-clubs [data-club]').forEach((el) => bind(el, () => { if (this.isMyTurn() && !this._swinging()) this._setClub(el.dataset.club); }));
    document.querySelectorAll('#hud-emotes [data-emote]').forEach((el) => bind(el, () => this.sendEmote(el.dataset.emote)));
    bind($('hud-menu-btn'), () => this.app.ui.openPause());
    bind($('hud-spin'), () => { if (this.isMyTurn()) this._setSpin(this.aim.spin >= 1 ? -1 : this.aim.spin + 1); });
    bind($('hud-read'), () => this._toggleReadGreen());
    bind($('hud-beerbtn'), () => this.beer.drink());
    const input = $('hud-chat-input');
    this.onChatKey = (e) => {
      if (e.key === 'Enter') {
        const text = input.value.trim();
        if (text) this.net.send({ t: 'chat', text });
        input.value = '';
        input.blur();
        this._closeChat();
        e.preventDefault();
      }
    };
    input.addEventListener('keydown', this.onChatKey);
  }

  _openChat() { $('hud-chat').classList.add('open'); $('hud-chat-input').focus(); }
  _closeChat() { $('hud-chat').classList.remove('open'); }

  isMyTurn() {
    return this.snap && this.snap.state === 'playing' && this.snap.turn === this.myId && !this.playback && !this.shotSent && performance.now() >= this.holdUntil && !this.finished;
  }

  playerColor(pid) {
    const idx = this.snap ? this.snap.players.findIndex((p) => p.id === pid) : 0;
    return PLAYER_COLORS[Math.max(0, idx) % PLAYER_COLORS.length];
  }
  playerName(pid) { return this.snap?.players.find((p) => p.id === pid)?.name || 'Player'; }

  // ---------------------------------------------------------------- message flow
  _pump() {
    // way behind (a backlog of updates, e.g. back from a hidden tab): skip the pauses between them
    if (this.queue.length > 3 && !this.playback) this.holdUntil = Math.min(this.holdUntil, performance.now());
    while (this.queue.length && !this.playback && performance.now() >= this.holdUntil && !this.finished) {
      const m = this.queue.shift();
      if (m.t === 'shot') this._startPlayback(m.playerId, m.shot);
      else this._onMatch(m);
    }
  }

  _onMatch(msg) {
    const ev = msg.event || {};
    this.snap = msg.match;
    const cur = this.snap.schedule[this.snap.holeNum];
    const key = cur ? cur.courseId + ':' + cur.hole + ':' + this.snap.holeNum : null;
    if (key && key !== this.holeKey && ev.type !== 'matchEnd') this._loadHole(ev.type === 'holeStart');
    this._syncPlayers();
    switch (ev.type) {
      case 'holeStart':
        $('hole-summary').classList.add('hidden');
        this.party?.dispose(); this.party = null;
        break;
      case 'partyStart':
        this.party?.dispose();
        this.party = new Party(this);
        break;
      case 'partyEnd':
        if (!this.party && this.snap.party) this.party = new Party(this);
        this.party?.end();
        break;
      case 'turn':
        this._beginTurn(ev.playerId);
        break;
      case 'shotResult': {
        this._placeBalls();
        const name = ev.playerId === this.myId ? 'You' : this.playerName(ev.playerId);
        if (ev.penalty === 'water') this.flash(`${name === 'You' ? 'Splash!' : name + ' found the water'} +1 penalty`, 'bad');
        else if (ev.penalty === 'ob') this.flash(`${name === 'You' ? 'Out of bounds!' : name + ' went out of bounds'} +1 penalty`, 'bad');
        if (ev.pickedUp) this.flash(`${name} picked up (max strokes)`, 'bad');
        if (ev.gimme) { this.flash(`🦯 Gimme stick! ${name === 'You' ? 'You tap' : name + ' taps'} it in from ${ev.gimme} ft (+1 stroke)`, 'good'); this.app.audio.cup?.(); }
        break;
      }
      case 'timeout':
        this._placeBalls();
        if (ev.playerId === this.myId) { this._cancelSwing(); this.flash('Shot clock expired! +1 stroke', 'bad'); }
        break;
      case 'holeEnd':
        this._showHoleSummary();
        this.beer?.holeOver();
        break;
      case 'raceStart':
        if (!this.race) this.race = new Race(this);
        this.app.fade(false);
        break;
      case 'raceEnd':
        if (!this.race) this.race = new Race(this);
        this.race.showResults(ev.results);
        break;
      case 'matchEnd':
        this.race?.dispose();
        this.race = null;
        this.finished = true;
        this._teardownHud();
        this.app.showResults(ev.standings, this.snap, this.myId, this.net);
        return;
      case 'reset':
        this._placeBalls();
        break;
      case 'roam':
        this.turn = null;
        this._placeBalls();
        break;
      case 'resync':
        if (this.snap.state === 'race' && !this.race && this.snap.race) { this.race = new Race(this); break; }
        this._placeBalls();
        if (this.snap.turn) this._beginTurn(this.snap.turn);
        break;
      default:
        this._placeBalls();
    }
    this._refreshHud();
  }

  _loadHole(intro) {
    const cur = this.snap.schedule[this.snap.holeNum];
    this.holeKey = cur.courseId + ':' + cur.hole + ':' + this.snap.holeNum;
    this.app.fade(true);
    const field = (this.field = getField(cur.courseId, cur.hole));
    this.course = COURSE_MAP[cur.courseId];
    this.world.build(field);
    this.world.flagRotate?.(this.snap.wind);
    this.app.audio.setAmbient(this.course.ambient);
    for (const [, b] of this.balls) { b.mesh.parent?.remove(b.mesh); b.trail.parent?.remove(b.trail); }
    this.balls.clear();
    for (const [, c] of this.chars) c.dispose();
    this.chars.clear();
    for (const e of this.emotes) e.sprite.parent?.remove(e.sprite);
    this.emotes = [];
    this.scene.add(this.arc, this.track, this.landRing);
    this._disposeGreenRead();
    this._syncPlayers();
    this._placeBalls();
    this._buildMinimap();
    this.turn = null;
    this.roam.reset();
    const def = field.hole;
    const len = Math.round(field.kind === 'mini' ? field.length : Math.hypot(field.pin.x - field.tee.x, field.pin.z - field.tee.z) * 0.4 + field.length * 0.6);
    $('hole-card-num').textContent = `Hole ${this.snap.holeNum + 1}`;
    $('hole-card-name').textContent = def.name;
    $('hole-card-info').textContent = `Par ${def.par} • ${Math.round(len * YD)} yd • ${this.course.name}`;
    const card = $('hole-card');
    const driving = this.snap.mode === 'race';
    card.classList.remove('show');
    if (!driving) { void card.offsetWidth; card.classList.add('show'); }
    // camera intro flyover
    this.camMode = 'intro';
    this.introT = 0;
    this.introDur = field.kind === 'mini' ? 2.6 : 3.6;
    this.holdUntil = performance.now() + (intro ? this.introDur * 1000 : 0);
    if (!intro || driving) { this.camMode = 'aim'; this.holdUntil = 0; }
    // Driving mode: the golf hole is only scaffolding - stay faded out until the road is built (raceStart)
    if (driving) setTimeout(() => { if (!this.race) this.app.fade(false); }, 4000);
    else setTimeout(() => this.app.fade(false), 60);
  }

  _syncPlayers() {
    if (!this.snap || !this.field) return;
    for (const p of this.snap.players) {
      if (!this.snap.order.includes(p.id)) continue;
      let ch = this.chars.get(p.id);
      const key = JSON.stringify(p.cosmetics);
      if (ch && ch._key !== key) { ch.dispose(); this.chars.delete(p.id); ch = null; }
      if (!ch) {
        ch = new Character(p.cosmetics);
        ch._key = key;
        // small name tags over your friends; none over yourself (it sat in the middle of your screen)
        const tag = makeTextSprite(`${badgeOf(p.cosmetics)} ${p.name}`.trim(), { color: '#fff', bg: 'rgba(10,16,30,0.5)', border: this.playerColor(p.id), size: 34, scale: 0.024 });
        tag.position.y = 2.3;
        tag.visible = p.id !== this.myId;
        ch.root.add(tag);
        ch.tag = tag;
        this.scene.add(ch.root);
        this.chars.set(p.id, ch);
      }
      ch.connected = p.connected;
      ch.tag.material.opacity = p.connected ? 1 : 0.4;
      if (!this.balls.has(p.id)) this._makeBall(p.id, p.cosmetics);
    }
    for (const [pid, ch] of this.chars) if (!this.snap.order.includes(pid)) { ch.dispose(); this.chars.delete(pid); const b = this.balls.get(pid); if (b) { b.mesh.parent?.remove(b.mesh); this.balls.delete(pid); } }
  }

  _makeBall(pid, cos) {
    const skin = CATALOG.ball.find((b) => b.id === cos.ball) || CATALOG.ball[0];
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_VIS_R, 28, 20), new THREE.MeshStandardMaterial({ color: skin.color, roughness: 0.32, bumpMap: ballDimples(), bumpScale: 1.1, emissive: skin.glow ? skin.color : '#000000', emissiveIntensity: skin.glow ? 0.7 : 0 }));
    mesh.castShadow = true;
    const marker = makeBallPin(this.playerColor(pid));
    marker.position.y = 0.45;
    mesh.add(marker);
    const N = TRAIL_N;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    tg.setAttribute('aI', new THREE.BufferAttribute(Float32Array.from({ length: N }, (_, k) => k), 1));
    // a comet tail: fat and bright at the ball, thinning to nothing behind it
    const trailMat = new THREE.ShaderMaterial({
      uniforms: { uN: { value: 1 }, uScale: { value: 400 }, uColor: { value: new THREE.Color(skin.trail) } },
      vertexShader: 'attribute float aI; uniform float uN; uniform float uScale; varying float vT; void main(){ vT = aI / max(uN - 1.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = max(mix(0.03, 0.42, vT * vT) * uScale / -mv.z, 1.0); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform vec3 uColor; varying float vT;
        void main() {
          float d = length(gl_PointCoord * 2.0 - 1.0);
          float a = pow(max(1.0 - d, 0.0), 1.4) * smoothstep(0.0, 0.5, vT) * 0.55;
          if (a < 0.01) discard;
          vec3 c = mix(uColor, vec3(1.0), 0.35 * vT * (1.0 - d));
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const tsz = new THREE.Vector2();
    const trail = new THREE.Points(tg, trailMat);
    trail.onBeforeRender = (renderer) => { renderer.getDrawingBufferSize(tsz); trailMat.uniforms.uScale.value = tsz.y * 0.5; };
    trail.frustumCulled = false;
    trail.visible = false;
    this.scene.add(mesh, trail);
    this.balls.set(pid, { mesh, trail, trailPts: [], marker, skin });
  }

  _ballPhysPos(pid) {
    const b = this.snap?.balls[pid];
    if (b && b.pos) return v3(b.pos);
    const f = this.field;
    return new THREE.Vector3(f.tee.x, f.tee.y, f.tee.z);
  }

  _placeBalls() {
    if (!this.snap || !this.field) return;
    for (const pid of this.snap.order) {
      const b = this.balls.get(pid);
      const sb = this.snap.balls[pid];
      if (!b || !sb) continue;
      if (this.playback && this.playback.pid === pid) continue;
      const p = this._ballPhysPos(pid);
      b.mesh.position.set(p.x, p.y + BALL_VIS_R + (sb.pos ? 0 : this.field.kind === 'mini' ? 0.02 : 0.05), p.z); // (on the tee peg; mini-golf balls sit on the mat)
      b.mesh.visible = !sb.holed && (!!sb.pos || this.snap.turn === pid) && !sb.done;
      b.trail.visible = false;
    }
  }

  _beginTurn(pid) {
    this.turn = pid;
    this.shotSent = false;
    this.turnShotDone = null;
    this.camMode = 'aim';
    this.overview = false;
    this._placeBalls();
    const pos = this._ballPhysPos(pid);
    const surf = this.snap.balls[pid]?.pos ? this.field.surface(pos.x, pos.z) : 'tee';
    const club = this._autoClub(pos, surf);
    const yaw = this._autoYaw(pos, club);
    if (pid === this.myId) {
      const me = this.roam.pos[this.myId];
      if (this.snap.roam && me && this.snap.balls[pid]?.pos && Math.hypot(me.x - pos.x, me.z - pos.z) > 15) this.flash('Everyone was waiting on you — moved you to your ball ⏩', 'bad');
      this.roam.leaveCart();
      Object.assign(this.aim, { club, yaw, spin: 0, power: 0, charging: false, phase: 0, stage: 'idle' });
      this.app.audio.turnChime();
      this.banner('Your turn!', 'mine');
    } else {
      this.remoteAim[pid] = { yaw, club, power: 0, charging: false, spin: 0 };
      if (!this.roam.meRoaming()) this.banner(`${this.playerName(pid)} is up`, "");
    }
    this.camYawSmooth = yaw;
    const ch = this.chars.get(pid);
    if (ch) { ch.setClub(club); ch.setState('address'); ch.setBackswing(0); }
  }

  _autoClub(pos, surf) {
    if (this.field.kind === 'mini') return 'putter';
    const f = this.field;
    const d = Math.hypot(f.pin.x - pos.x, f.pin.z - pos.z);
    if (surf === 'green') return 'putter';
    if (surf === 'fringe' && d < 18) return 'putter';
    if (d > 200) return surf === 'sand' ? 'iron' : 'driver';
    if (d > 110) return 'iron';
    return 'wedge';
  }

  // Start roughly toward the target but deliberately off-line, so every shot has to be aimed.
  _autoYaw(pos, club) {
    const t = this.field.aimTarget(pos.x, pos.z, CLUB_RANGE[club]);
    const base = Math.atan2(t.x - pos.x, t.z - pos.z);
    if (this.field.kind === 'mini' && club === 'putter' && Math.hypot(this.field.pin.x - pos.x, this.field.pin.z - pos.z) < 0.6) return base;
    const deg = club === 'putter' ? 7 + Math.random() * 13 : 10 + Math.random() * 18;
    return base + (Math.random() < 0.5 ? -1 : 1) * deg * Math.PI / 180;
  }

  _setClub(c) {
    if (c === this.aim.club || this.field.kind === 'mini') return;
    if (this.dares?.clubLocked(c)) { this.flash('🏒 Dared: putter only for this shot', 'bad'); return; }
    this.aim.club = c;
    this.app.audio.clubSwitch();
    this.chars.get(this.myId)?.setClub(c);
    this._refreshHud();
  }
  _cycleClub(d) {
    if (this.field.kind === 'mini') return;
    const i = CLUB_ORDER.indexOf(this.aim.club);
    this._setClub(CLUB_ORDER[(i + d + CLUB_ORDER.length) % CLUB_ORDER.length]);
  }
  _setSpin(s) {
    if (this.aim.club === 'putter') return;
    this.aim.spin = THREE.MathUtils.clamp(s, -1, 1);
    this.app.audio.click();
    this._refreshHud();
  }

  _swinging() { return this.aim.charging || this.aim.stage === 'accuracy'; }

  /** 🆘 Unstuck (Menu, or U): clears whatever got jammed and puts you back by your ball / on the road,
   *  then asks the server for a fresh copy of the match. Safe to press any time. */
  unstuck() {
    const now = performance.now();
    if (now - (this._unstuckAt || 0) < 3000) { this.flash('Hang on, still sorting you out…', ''); return; }
    this._unstuckAt = now;
    this.app.ui.closePause?.();
    for (const k of Object.keys(this.keys)) this.keys[k] = false;
    if (this._swinging()) this._cancelSwing();
    this.holdUntil = 0;
    // a ball that never finished rolling on this screen
    if (this.playback && (this.playback.t || 0) > 60) this._finishPlayback();
    if (!this.beer?.dead) document.getElementById('blackout')?.classList.remove('on');
    let moved = false;
    if (this.race) moved = this.race.unstuck();
    else if (this.roam?.enabled()) moved = this.roam.unstuck();
    this.net.send({ t: 'resync' });
    this.flash(moved ? (this.race ? '🆘 Unstuck — back on the road' : '🆘 Unstuck — back by your ball') : '🆘 Unstuck — reloaded the match', 'good');
  }

  _cancelSwing() {
    this.aim.charging = false;
    this.aim.stage = 'idle';
    this.aim.power = 0;
  }

  _startCharge() {
    if (!this.isMyTurn() || this.paused || this.beer?.gagging()) return;
    if (this.aim.stage === 'accuracy') { this._strike(); return; }
    if (this.aim.charging) return;
    this.aim.charging = true;
    this.aim.stage = 'power';
    this.aim.phase = 0;
    this.aim.power = 0;
  }

  _release() {
    if (!this.aim.charging) return;
    this.aim.charging = false;
    if (this.aim.power < 0.025 || !this.isMyTurn()) { this._cancelSwing(); return; }
    // releasing swings straight away (no hook/slice timing step)
    this.aim.stage = 'idle';
    this._shoot(this.aim.power, 0);
  }

  // ---- distance help: carry (or putt roll) for each power, from the ball's current spot
  _distTable() {
    const f = this.field, club = this.aim.club;
    const pos = this._ballPhysPos(this.myId);
    const posKey = `${pos.x.toFixed(1)},${pos.z.toFixed(1)}`;
    const key = `${club}|${this.aim.spin}|${posKey}|${this.courage().toFixed(2)}`;
    const now = performance.now();
    const old = this._dist;
    if (old && old.key === key && (Math.abs(old.yaw - this.aim.yaw) < 0.02 || now - old.at < 300)) return old;
    const surf = this.snap.balls[this.myId]?.pos ? f.surface(pos.x, pos.z) : 'tee';
    const puttSurf = f.kind === 'mini' ? 'carpet' : surf === 'green' || surf === 'fringe' ? surf : 'fairway';
    const carry = (c, p) => {
      if (p <= 0) return 0;
      if (c === 'putter') return puttDistance(p, puttSurf, f.kind === 'mini');
      const r = simulateShot(f, { start: [pos.x, pos.y, pos.z], yaw: this.aim.yaw, club: c, power: p, spin: c === club ? this.aim.spin : 0, preview: true, boost: this.courage() });
      return Math.hypot(r.land[0] - pos.x, r.land[2] - pos.z);
    };
    const d = [];
    for (let i = 0; i <= 10; i++) d.push(carry(club, i / 10));
    for (let i = 1; i <= 10; i++) d[i] = Math.max(d[i], d[i - 1] + 0.01); // keep it monotonic
    if (!old || old.posKey !== posKey || !this._clubMax) {
      this._clubMax = {};
      for (const c of CLUB_ORDER) if (f.kind !== 'mini' || c === 'putter') this._clubMax[c] = c === club ? d[10] : carry(c, 1);
      this._clubMaxVer = (this._clubMaxVer || 0) + 1;
    }
    this._clubMax[club] = d[10];
    this._dist = { key, posKey, yaw: this.aim.yaw, at: now, d, ver: (old?.ver || 0) + 1 };
    return this._dist;
  }

  _distAt(t, p) {
    const x = Math.max(0, Math.min(1, p)) * 10, i = Math.min(9, Math.floor(x));
    return t.d[i] + (t.d[i + 1] - t.d[i]) * (x - i);
  }

  _powerFor(t, dist) {
    if (dist > t.d[10]) return null;
    for (let i = 0; i < 10; i++) if (dist <= t.d[i + 1]) return (i + (dist - t.d[i]) / (t.d[i + 1] - t.d[i])) / 10;
    return 1;
  }

  _updateMeterScale(mine) {
    const scale = $('pw-scale'), ticks = $('pw-ticks'), zone = $('pw-zone'), pin = $('pw-pin'), needle = $('pw-needle');
    if (!mine) {
      if (this._scaleVer !== -1) { scale.innerHTML = ticks.innerHTML = ''; this._scaleVer = -1; }
      zone.style.display = 'none'; pin.classList.add('hidden'); needle.classList.add('hidden');
      return;
    }
    const t = this._distTable();
    const f = this.field;
    const pos = this._ballPhysPos(this.myId);
    const toPin = Math.hypot(f.pin.x - pos.x, f.pin.z - pos.z);
    const pinKey = `${t.ver}|${Math.round(toPin * 2)}`;
    if (this._scaleVer !== pinKey) {
      this._scaleVer = pinKey;
      const maxD = t.d[10] * YD; // the scale is labelled in yards
      const step = [1, 2, 5, 10, 25, 50, 100].find((s) => maxD / s <= 6) || 100;
      const pp = this._powerFor(t, toPin);
      const pinPct = pp == null ? 100 : pp * 100;
      let lbl = '', tk = '';
      for (let v = step; v < maxD - step * 0.3; v += step) {
        const pct = this._powerFor(t, v / YD) * 100;
        tk += `<i style="left:${pct}%"></i>`;
        if (Math.abs(pct - pinPct) > 9) lbl += `<span style="left:${pct}%">${v}</span>`;
      }
      const pinTxt = yd(toPin);
      lbl += pp == null
        ? `<span class="pin-lbl" style="left:auto;right:0;transform:none">⚑ ${pinTxt} yd ▶</span>`
        : `<span class="pin-lbl" style="left:${Math.min(94, Math.max(6, pinPct))}%">⚑ ${pinTxt}</span>`;
      scale.innerHTML = lbl;
      ticks.innerHTML = tk;
      pin.classList.toggle('hidden', pp == null);
      if (pp != null) pin.style.left = `${pinPct}%`;
    }
    zone.style.display = 'none';
    const acc = this.aim.stage === 'accuracy';
    needle.classList.toggle('hidden', !acc);
    if (acc) needle.style.left = `${Math.max(0, this.aim.needle) * 100}%`;
    if (this._clubMaxShown !== this._clubMaxVer) {
      this._clubMaxShown = this._clubMaxVer;
      document.querySelectorAll('#hud-clubs [data-dist]').forEach((el) => {
        const v = this._clubMax[el.dataset.dist];
        el.textContent = v ? `${yd(v)}yd` : '';
      });
    }
  }

  _moveNeedle() {
    this.aim.needle = this.aim.needleStart - (performance.now() - this.aim.accT) / 1000 / SWEEP[this.aim.club];
  }

  _zoneWidth() {
    const pos = this._ballPhysPos(this.myId);
    const surf = this.snap.balls[this.myId]?.pos ? this.field.surface(pos.x, pos.z) : 'tee';
    return ZONE_W[this.aim.club] * (this.aim.club === 'putter' ? 1 : LIE_ACC[surf] || 1);
  }

  // second press: how far the needle is from the green zone decides hook / slice
  _strike() {
    if (this.aim.stage !== 'accuracy') return;
    this._moveNeedle(); // judged at the moment of the tap, not the last frame
    this.aim.stage = 'idle';
    const w = this._zoneWidth();
    const e = (this.aim.needle - ZONE_C) / w; // > 0 early, < 0 late
    const a = Math.abs(e);
    const mag = a <= 1 ? a * 0.12 : Math.min(1, 0.12 + (a - 1) * 0.22);
    const side = (e > 0 ? -1 : 1) * mag; // early pulls/hooks left, late pushes/slices right
    const putt = this.aim.club === 'putter';
    if (a <= 0.35) this.flash('Perfect strike!', 'good');
    else if (a > 1) {
      const dir = putt ? (side < 0 ? 'Pulled left' : 'Pushed right') : (side < 0 ? 'hook' : 'slice');
      this.flash(putt ? dir : `${mag > 0.5 ? 'Big' : 'Slight'} ${dir}!`, mag > 0.5 ? 'bad' : '');
    }
    this._shoot(this.aim.power, side);
  }

  _shoot(power, side = 0) {
    const pos = this._ballPhysPos(this.myId);
    const t0 = this.net.serverNow() / 1000 + WINDUP;
    const putt = this.aim.club === 'putter';
    const res = simulateShot(this.field, {
      start: [pos.x, pos.y, pos.z], yaw: this.aim.yaw - side * (putt ? 0.03 : 0.045), club: this.aim.club, power, spin: this.aim.spin,
      side, wind: this.snap.wind, t0, seed: (Math.random() * 1e9) | 0, boost: this.courage(),
    });
    const shot = { frames: res.frames, events: res.events, final: res.final, club: this.aim.club, power: Math.round(power * 1000) / 1000, yaw: this.aim.yaw, spin: this.aim.spin, t0, windup: WINDUP, carry: Math.round(res.carry) };
    this.shotSent = true;
    this.net.send({ t: 'shot', shot });
    this._startPlayback(this.myId, shot);
  }

  // ---------------------------------------------------------------- playback
  _startPlayback(pid, shot) {
    const b = this.balls.get(pid);
    const ch = this.chars.get(pid);
    const start = this._ballPhysPos(pid);
    this.turnShotDone = pid;
    this.playback = { pid, shot, t: 0, ev: 0, impact: false, n: shot.frames.length / 3, start, celebrated: false, hidden: false, lastPos: start.clone() };
    this.playback.endT = (shot.windup || WINDUP) + (this.playback.n - 1) * FRAME_DT;
    if (b) { b.mesh.visible = true; b.trailPts = []; b.trail.visible = true; }
    if (ch) {
      this._placeCharAtBall(ch, start, shot.yaw);
      ch.setClub(shot.club);
      ch.setState('address');
      ch.setBackswing(shot.power);
      ch.swing = -shot.power * (shot.club === 'putter' ? 0.75 : 2.5);
      ch.playSwing(shot.power, null, shot.windup || WINDUP);
    }
    this.camMode = 'shot';
    this.flightCamT = 0;
    this.arc.visible = this.track.visible = this.landRing.visible = false;
    this.app.audio.swing(shot.power);
    const fin = shot.final.pos;
    this.playback.greenCam = this.field.kind !== 'mini' && !shot.final.penalty && Math.hypot(fin[0] - this.field.pin.x, fin[2] - this.field.pin.z) < 22 && shot.club !== 'putter';
  }

  _updatePlayback(dt) {
    const pb = this.playback;
    if (!pb) return;
    pb.t += dt;
    const sh = pb.shot;
    // Keep up with the real clock: on a slow computer (or after the tab was in the background) frames are
    // capped, so the ball used to fly in slow motion and everyone sat waiting for it ("the game froze").
    if (sh.t0 && this.net?.serverNow) {
      const behind = (this.net.serverNow() / 1000 - sh.t0 + (sh.windup || WINDUP)) - pb.t;
      if (behind > 6) pb.t += behind - 1; // way behind: skip ahead
      else if (behind > 0.4) pb.t += Math.min(behind - 0.4, dt * 2); // a bit behind: play faster until caught up
    }
    const wind = sh.windup || WINDUP;
    const b = this.balls.get(pb.pid);
    const fr = sh.frames;
    const field = this.field;
    if (pb.t >= wind && !pb.impact) {
      pb.impact = true;
      this.app.audio.hit(sh.club, sh.power);
      const surf = field.surface(pb.start.x, pb.start.z);
      if (sh.club !== 'putter') {
        const dry = surf === 'sand' || surf === 'beach' || surf === 'waste';
        const cols = dry ? ['#ecdcae', '#d8c08a', '#c9ad73'] : ['#5a3d24', '#6e4a2c', '#6bbf4a', '#4a8f34'];
        this.particles.emit(pb.start, dry ? 34 : 16, { speed: 2, up: dry ? 4 : 3.2, colors: cols, life: 1, shape: 'fleck', gravity: 11, size: dry ? 0.7 : 1 });
        this.particles.emit(pb.start, dry ? 8 : 5, { speed: 1.2, up: 0.7, colors: dry ? ['#e4d3a3'] : ['#a99b7a'], life: 1.1, gravity: -0.2, drag: 1.6, shape: 'dust', size: 3.2, alpha: 0.7 });
        if (sh.power > 0.92 && this.app.settings.cameraShake) this.shake = 0.25;
      }
    }
    if (pb.t >= wind) {
      const ft = Math.min(pb.n - 1, (pb.t - wind) / FRAME_DT);
      const i = Math.floor(ft), k = ft - i;
      const j = Math.min(pb.n - 1, i + 1);
      const x = fr[i * 3] + (fr[j * 3] - fr[i * 3]) * k;
      const y = fr[i * 3 + 1] + (fr[j * 3 + 1] - fr[i * 3 + 1]) * k;
      const z = fr[i * 3 + 2] + (fr[j * 3 + 2] - fr[i * 3 + 2]) * k;
      const pos = new THREE.Vector3(x, y, z);
      const vel = pos.clone().sub(pb.lastPos).divideScalar(Math.max(dt, 1e-3));
      pb.vel = pb.vel ? pb.vel.lerp(vel, 0.3) : vel;
      pb.lastPos.copy(pos);
      pb.pos = pos;
      if (b && !pb.hidden) {
        b.mesh.position.set(x, y + BALL_VIS_R, z);
        const tp = b.trailPts, ty = y + BALL_VIS_R;
        if (tp.length >= 3) { // fill the gap since the last point so a fast ball leaves a smooth tail, not a row of dots
          const px = tp[tp.length - 3], py = tp[tp.length - 2], pz = tp[tp.length - 1];
          const steps = Math.min(12, Math.ceil(Math.hypot(x - px, ty - py, z - pz) / TRAIL_STEP));
          for (let s = 1; s < steps; s++) { const u = s / steps; tp.push(px + (x - px) * u, py + (ty - py) * u, pz + (z - pz) * u); }
        }
        tp.push(x, ty, z);
        if (tp.length > TRAIL_N * 3) tp.splice(0, tp.length - TRAIL_N * 3);
        const arr = b.trail.geometry.attributes.position.array;
        arr.set(b.trailPts);
        b.trail.geometry.setDrawRange(0, b.trailPts.length / 3);
        b.trail.material.uniforms.uN.value = b.trailPts.length / 3;
        b.trail.geometry.attributes.position.needsUpdate = true;
      }
      const gh = field.height(x, z);
      const onGround = y - gh < 0.15;
      this.app.audio.setRoll(onGround ? pb.vel.length() : 0);
      // events
      const et = pb.t - wind;
      while (pb.ev < sh.events.length && sh.events[pb.ev][0] <= et) {
        this._playEvent(sh.events[pb.ev], pos, pb);
        pb.ev++;
      }
    }
    if (pb.t >= pb.endT + (sh.final.holed ? 0.3 : 0.5)) this._finishPlayback();
  }

  _playEvent([, type, val], pos, pb) {
    const a = this.app.audio;
    switch (type) {
      case 'bounce': a.bounce(val, 'grass'); break;
      case 'sand': a.bounce(val, 'sand'); this.particles.emit(pos, 20, { colors: ['#eedfb3', '#d8c08a', '#c9ad73'], speed: 1.5, up: 2.5, life: 0.9, shape: 'fleck', size: 0.7, gravity: 11 }); this.particles.emit(pos, 5, { colors: ['#e4d3a3'], speed: 0.8, up: 0.5, life: 1, gravity: -0.2, drag: 1.6, shape: 'dust', size: 3, alpha: 0.7 }); break;
      case 'splash':
        a.splash();
        this.particles.emit(new THREE.Vector3(pos.x, this.field.waterLevelAt(pos.x, pos.z) + 0.05, pos.z), 60, { colors: ['#ffffff', '#d6f3ff', '#9fdcff'], speed: 2.5, up: 6, life: 1.2, size: 0.8 });
        this._ripple(pos.x, this.field.waterLevelAt(pos.x, pos.z), pos.z);
        pb.hidden = true;
        this.balls.get(pb.pid).mesh.visible = false;
        setTimeout(() => a.groan(), 300);
        break;
      case 'wood': a.wood(val); break;
      case 'leaves': a.leaves(); this.particles.emit(pos, 18, { colors: ['#3f8a2e', '#5aa83c', '#8cc04a', '#b9a23c'], speed: 2, up: 1, life: 1.6, gravity: 2, shape: 'fleck', size: 1.2 }); break;
      case 'pole': a.pole(); this.flash('Off the pin!', ''); break;
      case 'lip': a.lip(); setTimeout(() => a.ooh(), 150); this.flash('Lipped out!', 'bad'); break;
      case 'wall': a.wall(val); break;
      case 'bumper': a.bumper(); this.world.pulseBumperNear(pos.x, pos.z); break;
      case 'portal': a.portal(); this.particles.emit(pos, 40, { colors: ['#ff8a1f', '#3fa9ff', '#ffffff'], speed: 2, up: 2, life: 0.8, gravity: 0, shape: 'glow', size: 1.4 }); break;
      case 'cup': this._celebrateHole(pb); break;
      default: break;
    }
  }

  // rings that spread out across the water where the ball went in
  _ripple(x, y, z) {
    this.ripples = this.ripples || [];
    if (!this._rippleGeo) this._rippleGeo = new THREE.RingGeometry(0.9, 1, 48);
    for (let k = 0; k < 3; k++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, fog: true });
      const mesh = new THREE.Mesh(this._rippleGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y + 0.04, z);
      mesh.scale.setScalar(0.01);
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.ripples.push({ mesh, t: -k * 0.28, life: 1.7 });
    }
  }

  _updateRipples(dt) {
    if (!this.ripples?.length) return;
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.t += dt;
      if (r.t < 0) continue;
      const u = r.t / r.life;
      if (u >= 1) { r.mesh.parent?.remove(r.mesh); r.mesh.material.dispose(); this.ripples.splice(i, 1); continue; }
      r.mesh.scale.setScalar(0.25 + 3.4 * (1 - (1 - u) * (1 - u)));
      r.mesh.material.opacity = 0.55 * (1 - u) * Math.min(1, u * 12);
    }
  }

  _celebrateHole(pb) {
    if (pb.celebrated) return;
    pb.celebrated = true;
    this.celebPid = pb.pid;
    const a = this.app.audio;
    a.cup();
    const prev = this.snap.balls[pb.pid]?.strokes || 0;
    const strokes = prev + 1;
    const par = this.snap.par;
    const name = scoreName(strokes, par);
    const rel = strokes - par;
    const who = pb.pid === this.myId ? '' : this.playerName(pb.pid) + ': ';
    if (pb.pid === this.myId && this.snap.mode !== 'practice') {
      if (strokes === 1) { progress.unlock('ace'); progress.season('aces'); if ((this.beer?.total || 0) >= 5) progress.unlock('drunk-ace'); }
      if (rel <= -2) progress.unlock('eagle');
      if (rel <= -1) progress.unlock('birdie');
    }
    if (this.snap.mode !== 'practice') {
      const nm = this.playerName(pb.pid);
      if (strokes === 1) this.hl(100, `🎯 HOLE IN ONE by ${nm}!`, { frames: 12 });
      else if (rel <= -2) this.hl(65, `🦅 ${nm} made an eagle`, { frames: 10 });
      else if (rel === -1 && this.field.kind !== 'mini') this.hl(30, `🐦 ${nm} made a birdie`, { frames: 8 });
    }
    const pin = new THREE.Vector3(this.field.pin.x, this.field.pin.y + 0.3, this.field.pin.z);
    const confetti = ['#ff5a5f', '#ffd23f', '#3aa0ff', '#4cd964', '#b36bff', '#ffffff'];
    if (strokes === 1) {
      this.bigText('HOLE IN ONE!', 'epic', who);
      a.fanfare(true); setTimeout(() => a.cheer(1), 200);
      this.particles.emit(pin, 300, { colors: confetti, speed: 5, up: 9, life: 3, gravity: 4, drag: 1.2, shape: 'fleck', size: 1.2 });
      for (let k = 0; k < 8; k++) setTimeout(() => this._firework(), 300 + k * 350);
    } else if (rel <= -1) {
      this.bigText(name, rel <= -2 ? 'epic' : 'great', who);
      a.fanfare(rel <= -2); setTimeout(() => a.cheer(rel <= -2 ? 1 : 0.7), 150);
      this.particles.emit(pin, 160, { colors: confetti, speed: 4, up: 7, life: 2.5, gravity: 4, drag: 1.2, shape: 'fleck', size: 1.2 });
      if (rel <= -2) for (let k = 0; k < 4; k++) setTimeout(() => this._firework(), 300 + k * 400);
    } else {
      this.bigText(name, rel === 0 ? 'good' : 'meh', who);
      a.cheer(rel === 0 ? 0.45 : 0.2);
      this.particles.emit(pin, 50, { colors: confetti, speed: 2.5, up: 5, life: 2, gravity: 5, drag: 1, shape: 'fleck', size: 1.2 });
    }
    this.camMode = 'celebrate';
    this.celebT = 0;
    const ch = this.chars.get(pb.pid);
    if (ch) setTimeout(() => ch.setState(rel <= 0 ? 'celebrate' : 'sad'), 300);
    this.holdUntil = Math.max(this.holdUntil, performance.now() + 2600);
  }

  _firework() {
    const f = this.field;
    const p = new THREE.Vector3(f.pin.x + (Math.random() - 0.5) * 40, f.pin.y + 25 + Math.random() * 20, f.pin.z + (Math.random() - 0.5) * 40);
    const hue = Math.random();
    const cols = [new THREE.Color().setHSL(hue, 1, 0.6).getStyle(), new THREE.Color().setHSL((hue + 0.1) % 1, 1, 0.7).getStyle(), '#ffffff'];
    this.fireworks.emit(p, 90, { colors: cols, speed: 14, up: 0.5, life: 1.6, gravity: 3, drag: 1.6, spread: 0 });
    this.app.audio.firework();
  }

  _finishPlayback() {
    const pb = this.playback;
    this.playback = null;
    this.app.audio.setRoll(0);
    const fin = pb.shot.final;
    // call out a ball that checked up and sucked back
    if (pb.shot.club !== 'putter' && !fin.holed && !fin.penalty) {
      const fr = pb.shot.frames, sx = fr[0], sz = fr[2], dx = Math.sin(pb.shot.yaw), dz = Math.cos(pb.shot.yaw);
      let mx = 0;
      for (let i = 0; i < fr.length; i += 3) mx = Math.max(mx, (fr[i] - sx) * dx + (fr[i + 2] - sz) * dz);
      const back = mx - ((fin.pos[0] - sx) * dx + (fin.pos[2] - sz) * dz);
      if (back > 1) this.flash(`⟲ Spun back ${(back * YD).toFixed(1)} yd!`, 'good');
    }
    const b = this.balls.get(pb.pid);
    if (b) {
      b.trail.visible = false;
      if (fin.holed) b.mesh.visible = false;
    }
    if (!fin.holed && !fin.penalty) {
      const d = Math.hypot(fin.pos[0] - this.field.pin.x, fin.pos[2] - this.field.pin.z);
      if (d < 1.2 && pb.shot.club !== 'putter') this.app.audio.ooh();
      else if (d < 0.8) this.app.audio.ooh();
      const dist = Math.hypot(fin.pos[0] - pb.start.x, fin.pos[2] - pb.start.z);
      if (pb.shot.club === 'driver' && dist > 250) { this.flash(`Monster drive! ${Math.round(dist * YD)} yd`, 'good'); this.app.audio.cheer(0.35); }
      else if (pb.pid === this.myId && this.field.kind !== 'mini') this.flash(`${Math.round(dist * YD)} yd • ${SURFACES[fin.surface]?.label || fin.surface}`, '');
      if (fin.surface === 'sand' && pb.pid === this.myId) this.flash('In the bunker!', 'bad');
    }
    const ch = this.chars.get(pb.pid);
    if (ch && ch.state === 'swinging') ch.setState('idle');
    if (this.camMode !== 'celebrate') this.holdUntil = Math.max(this.holdUntil, performance.now() + 500);
  }

  // ---------------------------------------------------------------- characters placement
  _placeCharAtBall(ch, ball, yaw) {
    const fx = -Math.cos(yaw), fz = Math.sin(yaw);
    // (stand so the head sits just behind the ball with its sole on the grass: the ball is oversized, so the face has to
    // meet it ~8cm before its centre; the sideways offsets are tuned to each club's shaft length)
    const t = ch.clubType;
    const off = t === 'putter' ? 0.77 : t === 'driver' ? 0.785 : t === 'wedge' ? 0.765 : 0.76;
    const back = t === 'putter' ? 0.085 : t === 'driver' ? 0.115 : t === 'wedge' ? 0.14 : 0.138;
    const x = ball.x - fx * off - Math.sin(yaw) * back, z = ball.z - fz * off - Math.cos(yaw) * back;
    ch.root.position.set(x, this.field.height(x, z), z);
    ch.root.rotation.y = yaw - Math.PI / 2; ch.root.rotation.z = 0;
  }

  _updateCharacters(dt) {
    if (!this.snap || !this.field) return;
    const f = this.field;
    const order = this.snap.order;
    const teeDir = f.pointAt(1);
    const waiting = order.filter((pid) => !this.snap.balls[pid]?.pos && this.turn !== pid && !this.snap.balls[pid]?.done);
    order.forEach((pid) => {
      const ch = this.chars.get(pid);
      const sb = this.snap.balls[pid];
      if (!ch || !sb) return;
      const L = this.sway(pid);
      if (ch.drunk !== L || ch.hasBeer !== !!this.snap.beer) ch.setDrunk(L, !!this.snap.beer);
      ch.update(dt);
      // during the tee shots only the golfer on the tee is shown (the rest would be piled up beside it)
      const teeing = this.snap.roam && !this.roam.teeDone() && this.snap.state === 'playing';
      // (once you've hit your tee shot you disappear too: you're just watching now)
      ch.root.visible = !teeing || (this.playback && this.playback.pid === pid) || (pid === this.turn && !sb.pos && this.turnShotDone !== pid); // (re-teeing after a penalty counts too: strokes > 0 but still on the tee)
      const pb = this.playback;
      if (pb && pb.pid === pid) return; // swing in progress, stay put
      if (this.turn === pid && this.snap.state === 'playing' && !sb.done && this.turnShotDone !== pid) {
        const aim = pid === this.myId ? this.aim : this.remoteAim[pid] || { yaw: 0, club: 'driver', power: 0 };
        if (pid !== this.myId) {
          ch._yaw = ch._yaw == null ? aim.yaw : lerpAngle(ch._yaw, aim.yaw, damp(10, dt));
        } else ch._yaw = aim.yaw;
        ch.setClub(aim.club);
        if (ch.state !== 'address' && ch.state !== 'swinging' && ch.state !== 'puke') ch.setState('address'); // (gagging at the ball)
        ch.setBackswing(aim.charging ? aim.power : 0);
        this._placeCharAtBall(ch, this._ballPhysPos(pid), ch._yaw);
        this.roam.noteAt(pid, ch.root.position.x, ch.root.position.z, ch._yaw);
        return;
      }
      ch._yaw = null;
      if (ch.state === 'address' || ch.state === 'swinging') ch.setState('idle');
      if (this.roam.placeChar(pid, ch, sb)) return;
      let x, z, face;
      const mini = f.kind === 'mini';
      if (sb.done) {
        const idx = order.indexOf(pid);
        const a = (idx / Math.max(1, order.length)) * Math.PI * 2 + 0.6;
        const r = mini ? 2.6 : Math.max(f.hole.green ? f.hole.green[0] : 4, 6) + 2;
        x = f.pin.x + Math.cos(a) * r; z = f.pin.z + Math.sin(a) * r;
        face = Math.atan2(f.pin.x - x, f.pin.z - z);
      } else if (!sb.pos) {
        const k = waiting.indexOf(pid);
        const lat = -((mini ? f.laneHalf + 1.4 : 4.5) + k * 1.4);
        const back = mini ? -0.5 : 2.5;
        x = f.tee.x - teeDir.dx * back + teeDir.nx * lat; z = f.tee.z - teeDir.dz * back + teeDir.nz * lat;
        face = Math.atan2(f.tee.x - x, f.tee.z - z);
      } else {
        const bp = sb.pos;
        const to = Math.atan2(f.pin.x - bp[0], f.pin.z - bp[2]);
        const side = mini ? 0.7 : 1.6;
        x = bp[0] + Math.cos(to) * side - Math.sin(to) * 0.6;
        z = bp[2] - Math.sin(to) * side - Math.cos(to) * 0.6;
        face = to;
      }
      // face direction: character local +z is forward
      ch.root.position.set(x, f.height(x, z), z);
      ch.root.rotation.y = face; ch.root.rotation.z = 0;
    });
  }

  // ---------------------------------------------------------------- camera
  _updateCamera(dt) {
    const f = this.field;
    if (!f) return;
    const cam = this.camera;
    const mini = f.kind === 'mini';
    let desired = null, look = null, k = 4;
    const pid = this.playback ? this.playback.pid : this.turn;
    if (this.camMode === 'intro') {
      this.introT += dt;
      const u = Math.min(1, this.introT / this.introDur);
      const e = u * u * (3 - 2 * u);
      if (mini) {
        const c = new THREE.Vector3((f.bounds.minX + f.bounds.maxX) / 2, 0, (f.bounds.minZ + f.bounds.maxZ) / 2);
        const span = Math.max(f.bounds.maxX - f.bounds.minX, f.bounds.maxZ - f.bounds.minZ);
        const a = -Math.PI / 2 + e * 1.2;
        desired = c.clone().add(new THREE.Vector3(Math.cos(a) * span * 0.6, span * 0.75, Math.sin(a) * span * 0.6));
        look = c;
      } else {
        const s = e * f.length;
        const p = f.pointAt(Math.max(0, s - 40));
        const ahead = f.pointAt(Math.min(f.length, s + 60));
        desired = new THREE.Vector3(p.x, f.height(p.x, p.z) + 32 - e * 8, p.z);
        look = new THREE.Vector3(ahead.x, f.height(ahead.x, ahead.z), ahead.z);
        if (u > 0.85) look.lerp(new THREE.Vector3(f.pin.x, f.pin.y, f.pin.z), (u - 0.85) / 0.15);
      }
      k = this.introT < 0.05 ? 1000 : 6;
      if (u >= 1 && performance.now() >= this.holdUntil - 50) this.camMode = 'aim';
    } else if (this.camMode === 'celebrate' && !(this.roam.meRoaming() && this.celebPid !== this.myId)) {
      this.celebT += dt;
      const r = mini ? 3 : 7;
      const a = this.celebT * 0.5 + (this.celebA ??= Math.random() * 6);
      desired = new THREE.Vector3(f.pin.x + Math.cos(a) * r, f.pin.y + (mini ? 1.8 : 3), f.pin.z + Math.sin(a) * r);
      look = new THREE.Vector3(f.pin.x, f.pin.y + 0.5, f.pin.z);
      k = 2.5;
      if (this.celebT > 2.8 && !this.playback) { this.camMode = 'aim'; this.celebA = null; }
    } else if (this.camMode === 'shot' && this.playback && !(this.playback.pid !== this.myId && this.roam.meRoaming())) {
      const pb = this.playback;
      this.flightCamT += dt;
      const bp = pb.pos || pb.start;
      const sh = pb.shot;
      const yaw = sh.yaw;
      const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const remaining = pb.endT - pb.t;
      if (pb.greenCam && remaining < 2.6 && !pb.hidden) {
        const fin = sh.final.pos;
        const inc = new THREE.Vector3(fin[0] - pb.start.x, 0, fin[2] - pb.start.z).normalize();
        const side = new THREE.Vector3(-inc.z, 0, inc.x);
        desired = new THREE.Vector3(f.pin.x, f.pin.y, f.pin.z).addScaledVector(inc, 9).addScaledVector(side, 4).add(new THREE.Vector3(0, 3, 0));
        look = bp.clone();
        k = 2.2;
      } else if (sh.club === 'putter' || mini) {
        desired = bp.clone().addScaledVector(dir, -(mini ? 4.2 : 4.5) * this.zoom).add(new THREE.Vector3(0, (mini ? 2.8 : 2.2) * this.zoom, 0));
        look = bp.clone().addScaledVector(dir, 2);
        k = 3;
      } else {
        const hv = pb.vel ? new THREE.Vector3(pb.vel.x, 0, pb.vel.z) : dir.clone();
        const hs = hv.length();
        const fdir = hs > 2 ? hv.normalize() : dir;
        const dist = 9 + Math.min(14, hs * 0.18);
        desired = bp.clone().addScaledVector(fdir, -dist).add(new THREE.Vector3(0, 3.5 + Math.min(6, hs * 0.05), 0));
        look = bp.clone();
        k = this.flightCamT < 0.5 ? 0.6 : 2.6;
      }
    } else if (this.roam.meRoaming() && (!pid || this.turn !== this.myId)) {
      const c = this.roam.camera(dt);
      desired = c.desired; look = c.look; k = c.k;
    } else if (pid) {
      // aiming (mine or spectating)
      const aim = pid === this.myId ? this.aim : this.remoteAim[pid] || { yaw: 0, club: 'driver' };
      this.camYawSmooth = lerpAngle(this.camYawSmooth ?? aim.yaw, aim.yaw, damp(12, dt));
      const yaw = this.camYawSmooth;
      const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const bp = this._ballPhysPos(pid);
      const putt = aim.club === 'putter';
      if (this.overview && !mini) {
        const d = putt ? 12 : Math.min(CLUB_RANGE[aim.club] * 0.75, Math.hypot(f.pin.x - bp.x, f.pin.z - bp.z));
        const c = bp.clone().addScaledVector(dir, d);
        c.y = f.height(c.x, c.z);
        desired = c.clone().addScaledVector(dir, -d * 0.55).add(new THREE.Vector3(0, putt ? 14 : d * 0.75 + 20, 0));
        look = c;
        k = 3;
      } else if (this.overview && mini) {
        const c = new THREE.Vector3((f.bounds.minX + f.bounds.maxX) / 2, 0, (f.bounds.minZ + f.bounds.maxZ) / 2);
        desired = c.clone().add(new THREE.Vector3(0, 16, -4));
        look = c;
      } else {
        const z = this.zoom * (this.aim.charging && pid === this.myId ? 0.92 : 1);
        const back = (mini ? 5.2 : putt ? 4.6 : 6.5) * z;
        const up = (mini ? 3.0 : putt ? 2.0 : 2.4) * z;
        desired = bp.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, up, 0));
        look = bp.clone().addScaledVector(dir, mini ? 2.5 : putt ? 3 : 10).add(new THREE.Vector3(0, mini ? 0 : 1.0, 0));
        k = 6;
      }
    } else {
      // idle: look at the hole from the tee
      const p = f.pointAt(0);
      desired = new THREE.Vector3(f.tee.x - p.dx * 8, f.tee.y + 4, f.tee.z - p.dz * 8);
      look = new THREE.Vector3(f.pin.x, f.pin.y, f.pin.z);
      k = 2;
    }
    const a = Math.min(1, damp(k, dt));
    this.camPos.lerp(desired, a);
    this.camLook.lerp(look, Math.min(1, damp(k * 1.4, dt)));
    const minY = f.height(this.camPos.x, this.camPos.z) + (mini ? 0.5 : 1.0);
    if (this.camPos.y < minY) this.camPos.y = minY;
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.6;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.6;
    }
    cam.lookAt(this.camLook);
    const L = this.sway();
    if (L > 0 && this.camMode !== 'intro') {
      const tt = performance.now() / 1000;
      cam.rotateZ((Math.sin(tt * 0.7) * 0.6 + Math.sin(tt * 1.9) * 0.4) * 0.035 * L);
      cam.rotateX(Math.sin(tt * 0.9 + 1) * 0.012 * L);
      // walking drunk: the view tips with every lurch
      const st = this.roam?.stum;
      if (st && this.roam.meRoaming() && !this.roam.cartOf(this.myId)) cam.rotateZ(-st.lean * 0.035 * Math.min(1.5, L));
    }
    const fp = this.playback?.pos || (pid ? this._ballPhysPos(pid) : new THREE.Vector3(f.tee.x, f.tee.y, f.tee.z));
    this.world.setFocus(fp.x, fp.y, fp.z);
  }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    this._pump();
    if (!this.field || this.finished) return; // (the round just ended and the game was torn down)
    if (this.race) {
      if (this.trip3d) this._tripWorld(dt); // (the drive home is never a trip: this just puts the colours back)
      this.race.update(dt);
      this.particles.update(dt);
      this._raceDrunkFx();
      return this.net.serverNow() / 1000;
    }
    const mine = this.isMyTurn();
    // aim input
    if (mine && !this.paused) {
      const rate = (this.field.kind === 'mini' ? 0.9 : 1.1) * this.app.settings.sensitivity * (this.keys.ShiftLeft || this.keys.ShiftRight ? 0.2 : 1);
      if (!this._swinging()) {
        if (this.keys.KeyA || this.keys.ArrowLeft) this.aim.yaw += rate * dt;
        if (this.keys.KeyD || this.keys.ArrowRight) this.aim.yaw -= rate * dt;
      }
      const L = this.sway();
      const tt = performance.now() / 1000;
      if (L > 0) {
        // the aim slowly drifts on its own; keep correcting it
        const drift = Math.sin(tt * 0.53) * 0.6 + Math.sin(tt * 1.37 + 1) * 0.4;
        this.aim.yaw += drift * (this.aim.club === 'putter' ? 0.06 : 0.11) * L * dt * (this.aim.charging ? 0.5 : 1);
      }
      if (this.aim.charging) {
        this.aim.phase += (dt / 1.15) * (1 + 0.45 * L * Math.sin(tt * 3.1));
        if (this.aim.phase >= 2) this.aim.phase -= 2;
        this.aim.power = this.aim.phase < 1 ? this.aim.phase : 2 - this.aim.phase;
        if (L > 0) this.aim.power = Math.max(0, Math.min(1, this.aim.power + Math.sin(tt * 11.3) * 0.02 * L));
      }
      if (this.aim.stage === 'accuracy') {
        this._moveNeedle();
        if (this.aim.needle < -0.03) this._strike();
      }
      const now = performance.now();
      if (this.net.online && now - this.lastAimSent > 110) {
        this.lastAimSent = now;
        this.net.send({ t: 'aim', yaw: Math.round(this.aim.yaw * 1000) / 1000, club: this.aim.club, power: Math.round(this.aim.power * 100) / 100, charging: this.aim.charging, spin: this.aim.spin });
      }
    } else if (this._swinging() && !this.paused) {
      this._cancelSwing();
    }
    this._updatePlayback(dt);
    // safety net: the server says it's someone's turn but we never got the 'turn' event for it
    // (e.g. it arrived folded into another update) -> start the turn anyway so they can hit
    if (this.snap?.state === 'playing' && this.snap.turn && this.snap.turn !== this.turn && !this.playback && !this.queue.length && !this.race) this._beginTurn(this.snap.turn);
    this.roam.update(dt);
    this.pickups.update(dt);
    this.bets.update();
    this.dares.update();
    this.beer.update();
    this._updateGreenRead();
    this._updateCharacters(dt);
    this._updateAimVisuals(mine);
    this._updateCamera(dt);
    if (this.party) {
      if (this.snap?.state !== 'party') { this.party.dispose(); this.party = null; } else this.party.update(dt);
    } else if (this.snap?.state === 'party' && this.snap.party && !this.party) this.party = new Party(this); // (refreshed mid-party)
    this._tripWorld(dt);
    this.particles.update(dt);
    this.fireworks.update(dt);
    this._updateRipples(dt);
    // emotes
    const now = performance.now();
    this.emotes = this.emotes.filter((e) => {
      const age = (now - e.t) / 1000;
      e.sprite.position.y = 2.9 + age * 0.3;
      e.sprite.material.opacity = Math.min(1, 3 - age);
      if (age > 3) { e.sprite.parent?.remove(e.sprite); return false; }
      return true;
    });
    // HUD per-frame: the map, clubs and meter only when you're up at your ball
    const atBall = mine || (this.turn === this.myId && this.snap?.state === 'playing' && !this.turnShotDone) || (this.playback && this.playback.pid === this.myId);
    const hud = $('hud');
    if (hud.classList.contains('aiming') !== !!atBall) {
      hud.classList.toggle('aiming', !!atBall);
    }
    this._updateHudFrame();
    this._updateBeerHud();
    this.beer?.gagPrompt?.();
    if (!this._mmT || now - this._mmT > 70) { this._mmT = now; this._drawMinimap(); }
    const obsTime = this.playback && this.playback.shot.t0 ? this.playback.shot.t0 + (this.playback.t - (this.playback.shot.windup || WINDUP)) : this.net.serverNow() / 1000;
    return obsTime;
  }

  _updateAimVisuals(mine) {
    const show = mine && this.app.settings.aimGuide && !this.overview;
    if (!show) { this.arc.visible = this.track.visible = this.landRing.visible = false; return; }
    const f = this.field;
    const pos = this._ballPhysPos(this.myId);
    const club = this.aim.club;
    const power = this._swinging() ? Math.max(0.02, this.aim.power) : 1;
    const now = performance.now() / 1000;
    const dir = new THREE.Vector3(Math.sin(this.aim.yaw), 0, Math.cos(this.aim.yaw));
    const N = this.arcN, M = this.trackN;
    const gx = [], gz = []; // the ground path the shot will follow
    const putt = club === 'putter';
    if (putt) {
      const surf = f.surface(pos.x, pos.z);
      const est = puttDistance(this._swinging() ? Math.max(0.02, this.aim.power) : 0.25, f.kind === 'mini' ? 'carpet' : surf === 'green' || surf === 'fringe' ? surf : 'fairway', f.kind === 'mini');
      const len = Math.min(est, f.kind === 'mini' ? 30 : 40);
      for (let i = 0; i < M; i++) { const d = (i / (M - 1)) * len; gx.push(pos.x + dir.x * d); gz.push(pos.z + dir.z * d); }
      this.arc.visible = false;
      this.landRing.visible = false;
      this.estText = `≈ ${(est * YD).toFixed(1)} yd roll`;
    } else {
      const res = simulateShot(f, { start: [pos.x, pos.y, pos.z], yaw: this.aim.yaw, club, power, spin: this.aim.spin, preview: true });
      const a = res.arc, cnt = Math.max(2, Math.min(N, Math.floor(a.length / 3)));
      const P = this.arcGeo.attributes.position.array, T = this.arcGeo.attributes.aTan.array, D = this.arcGeo.attributes.aD.array;
      const at = (k) => Math.min(a.length / 3 - 1, Math.max(0, Math.round(k * (a.length / 3 - 1) / (cnt - 1))));
      let dist = 0, px = 0, py = 0, pz = 0;
      for (let i = 0; i < cnt; i++) {
        const j = at(i) * 3, jn = at(Math.min(cnt - 1, i + 1)) * 3, jp = at(Math.max(0, i - 1)) * 3;
        const x = a[j], y = a[j + 1], z = a[j + 2];
        if (i) dist += Math.hypot(x - px, y - py, z - pz);
        px = x; py = y; pz = z;
        let tx = a[jn] - a[jp], ty = a[jn + 1] - a[jp + 1], tz = a[jn + 2] - a[jp + 2];
        const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
        for (let s2 = 0; s2 < 2; s2++) { const q = (i * 2 + s2) * 3; P[q] = x; P[q + 1] = y; P[q + 2] = z; T[q] = tx; T[q + 1] = ty; T[q + 2] = tz; D[i * 2 + s2] = dist; }
        gx.push(x); gz.push(z);
      }
      // (a ribbon that's a single repeated point would draw nothing; the draw range keeps only the real samples)
      this.arcGeo.setDrawRange(0, (cnt - 1) * 6);
      this.arc.material.uniforms.uN.value = cnt;
      this.arc.material.uniforms.uTime.value = now;
      for (const k of ['position', 'aTan', 'aD']) this.arcGeo.attributes[k].needsUpdate = true;
      this.arc.visible = true;
      const L = res.land;
      const surf = f.surface(L[0], L[2]);
      this.landRing.material.uniforms.uColor.value.set(surf === 'water' || surf === 'ob' ? '#ff7a66' : surf === 'sand' ? '#ffd27a' : surf === 'green' ? '#b6ff9e' : '#fff1c9');
      this.landRing.material.uniforms.uTime.value = now;
      this.landRing.position.set(L[0], L[1] + 0.08, L[2]);
      const carry = Math.hypot(L[0] - pos.x, L[2] - pos.z);
      const s = Math.max(1.2, carry * 0.03) * (1 + Math.sin(now * 5) * 0.05);
      this.landRing.scale.setScalar(s);
      this.landRing.visible = true;
      this.estText = `Carry ≈ ${Math.round(carry * YD)} yd`;
    }
    // chevron path on the grass, following the ground track (resampled to M points)
    const TP = this.trackGeo.attributes.position.array, TD = this.trackGeo.attributes.aD.array;
    const n = gx.length;
    let d = 0, tlen = 0;
    for (let i = 1; i < n; i++) tlen += Math.hypot(gx[i] - gx[i - 1], gz[i] - gz[i - 1]);
    for (let i = 0; i < M; i++) {
      const k = i * (n - 1) / (M - 1), i0 = Math.floor(k), i1 = Math.min(n - 1, i0 + 1), fr = k - i0;
      const x = gx[i0] + (gx[i1] - gx[i0]) * fr, z = gz[i0] + (gz[i1] - gz[i0]) * fr;
      if (i) d += Math.hypot(x - this._tpx, z - this._tpz);
      this._tpx = x; this._tpz = z;
      const ia = Math.max(0, i0 - 1), ib = Math.min(n - 1, i1 + 1);
      let dx = gx[ib] - gx[ia], dz = gz[ib] - gz[ia]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      const hw = putt ? Math.min(0.3, 0.1 + 0.014 * d) : Math.min(0.85, 0.17 + 0.0045 * d); // widens with distance so it still reads far away
      for (let s2 = 0; s2 < 2; s2++) {
        const sg = s2 ? 1 : -1, wx = x - dz * hw * sg, wz = z + dx * hw * sg;
        const q = (i * 2 + s2) * 3;
        TP[q] = wx; TP[q + 1] = Math.max(f.height(wx, wz), f.waterLevelAt(wx, wz)) + 0.09; TP[q + 2] = wz;
        TD[i * 2 + s2] = d;
      }
    }
    this.trackGeo.attributes.position.needsUpdate = true; this.trackGeo.attributes.aD.needsUpdate = true;
    this.track.material.uniforms.uTime.value = now;
    this.track.material.uniforms.uLen.value = Math.max(putt ? 1 : 4, d);
    this.track.material.uniforms.uFreq.value = putt ? 1.1 : 0.24; // tighter chevrons for a putt
    this.track.material.uniforms.uLead.value = putt ? 1.2 : 5;
    this.track.visible = true;
  }

  // ---------------------------------------------------------------- HUD
  banner(text, cls) {
    const el = $('hud-turn');
    el.textContent = text;
    el.className = 'hud-turn show ' + (cls || '');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => el.classList.remove('show'), 2200);
  }

  flash(text, cls) {
    const box = $('hud-flash');
    const d = document.createElement('div');
    d.className = 'flash ' + (cls || '');
    d.textContent = text;
    box.appendChild(d);
    setTimeout(() => d.remove(), 3200);
  }

  bigText(text, cls, who = '', top = '') {
    const el = $('hud-big');
    el.innerHTML = (top ? `<div class="who top">${escapeHtml(top)}</div>` : '') + `<div class="who">${escapeHtml(who.replace(/: $/, ''))}</div><div class="txt">${escapeHtml(text)}</div>`;
    el.className = 'hud-big show ' + cls;
    clearTimeout(this._bigT);
    this._bigT = setTimeout(() => (el.className = 'hud-big'), 2600);
  }

  addChat(m) {
    const log = $('hud-chat-log');
    const d = document.createElement('div');
    d.className = 'chat-line' + (m.system ? ' sys' : '');
    if (m.system) d.textContent = m.text;
    else d.innerHTML = `<b style="color:${this.playerColor(m.playerId)}">${escapeHtml(m.name)}</b> ${escapeHtml(m.text)}`;
    log.appendChild(d);
    while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => d.classList.add('fade'), 9000);
  }

  sendEmote(em) {
    const now = performance.now();
    if (this._lastEmote && now - this._lastEmote < 900) return;
    this._lastEmote = now;
    this.net.send({ t: 'emote', emote: em });
    if (!this.net.online) this.showEmote(this.myId, em);
  }

  showEmote(pid, em) {
    const ch = this.chars.get(pid);
    if (!ch) return;
    const sp = makeTextSprite(em, { bg: 'rgba(255,255,255,0.92)', size: 56, scale: 0.06 });
    sp.position.y = 2.9;
    ch.root.add(sp);
    this.emotes.push({ sprite: sp, t: performance.now() });
    this.app.audio.click();
  }

  _refreshHud() {
    if (!this.snap || !this.field) return;
    const s = this.snap, f = this.field;
    $('hud-hole').textContent = `Hole ${s.holeNum + 1}/${s.schedule.length}`;
    $('hud-course').textContent = `${this.course.name} — ${f.hole.name}`;
    $('hud-par').textContent = `Par ${s.par}`;
    const me = s.balls[this.myId];
    $('hud-stroke').textContent = me ? (me.holed ? `Holed in ${me.strokes}` : `Stroke ${me.strokes + 1}`) : 'Spectating';
    // clubs
    document.querySelectorAll('#hud-clubs [data-club]').forEach((el) => {
      el.classList.toggle('active', el.dataset.club === (this.isMyTurn() || this.turn === this.myId ? this.aim.club : this.remoteAim[this.turn]?.club));
      el.classList.toggle('disabled', f.kind === 'mini' && el.dataset.club !== 'putter');
    });
    const spinNames = { '-1': 'Topspin ⟳', 0: 'Normal', 1: 'Backspin ⟲' };
    $('hud-spin').textContent = `Spin: ${spinNames[this.aim.spin]}`;
    // leaderboard
    const rows = s.order.map((pid) => {
      let tot = 0, par = 0;
      s.scores[pid]?.forEach((sc, i) => { if (sc != null) { tot += sc; const e = s.schedule[i]; par += COURSE_MAP[e.courseId].holes[e.hole].par; } });
      tot -= mulligansFor(s.beers?.[pid]);
      const b = s.balls[pid];
      const curRel = b ? (b.done ? 0 : 0) : 0;
      return { pid, toPar: tot - par + curRel, strokes: b?.strokes || 0, holed: b?.holed, done: b?.done, total: tot };
    });
    rows.sort((a, b) => a.toPar - b.toPar);
    $('hud-board').innerHTML = rows.map((r) => {
      const p = s.players.find((q) => q.id === r.pid);
      const turn = s.turn === r.pid;
      return `<div class="row ${turn ? 'turn' : ''} ${r.pid === this.myId ? 'me' : ''} ${p && !p.connected ? 'dc' : ''}">
        <span class="dot" style="background:${this.playerColor(r.pid)}"></span>
        <span class="nm">${escapeHtml(p?.name || '?')}</span>
        <span class="hs">${r.holed ? '⛳ ' + r.strokes : r.done ? '✖ ' + r.strokes : r.strokes ? r.strokes : '–'}</span>
        <span class="tp ${r.toPar < 0 ? 'neg' : r.toPar > 0 ? 'pos' : ''}">${fmtToPar(r.toPar)}</span>
        <span class="br">🍺${s.beers?.[r.pid] || 0}</span></div>`;
    }).join('');
    $('hud-practice').classList.toggle('hidden', s.mode !== 'practice');
  }

  _updateHudFrame() {
    const s = this.snap;
    if (!s || !this.field) return;
    const mine = this.isMyTurn();
    const pid = this.turn;
    const f = this.field;
    const aim = pid === this.myId ? this.aim : this.remoteAim[pid];
    const showMeter = !!(aim && pid && s.state === 'playing' && !this.playback);
    const pm = $('hud-power');
    pm.classList.toggle('hidden', !showMeter);
    if (showMeter) {
      $('hud-power-fill').style.width = `${(aim.power || 0) * 100}%`;
      pm.classList.toggle('mine', mine);
      this._updateMeterScale(mine);
      $('hud-power-pct').textContent = mine && this._dist
        ? `${Math.round(this._distAt(this._dist, aim.power || 0) * YD)} yd`
        : `${Math.round((aim.power || 0) * 100)}%`;
    }
    $('hud-shot').classList.toggle('dim', !mine);
    // distance to pin & lie
    if (pid) {
      const bp = this._ballPhysPos(pid);
      const d = Math.hypot(f.pin.x - bp.x, f.pin.z - bp.z);
      const elev = f.pin.y - bp.y;
      $('hud-topin').textContent = `${yd(d)} yd to pin${Math.abs(elev) > 1.5 && f.kind !== 'mini' ? ` (${elev > 0 ? '▲' : '▼'}${Math.abs(Math.round(elev * YD))} yd)` : ''}`;
      const surf = s.balls[pid]?.pos ? f.surface(bp.x, bp.z) : 'tee';
      const S = SURFACES[surf];
      const club = aim?.club || 'driver';
      $('hud-lie').textContent = `Lie: ${S?.label || surf}${S && S.lie < 1 && club !== 'putter' ? ` (${Math.round(S.lie * 100)}% power)` : ''}`;
      const cg = Math.round((this.courage() - 1) * 100);
      { const t = mine ? (this.estText || '') + (cg > 0 && club !== 'putter' ? ` • 🍺 +${cg}% courage` : '') : `${this.playerName(pid)}: ${CLUBS[club]?.name || ''}`; const e = $('hud-est'); if (e._t !== t) { e._t = t; e.textContent = t; } }
    }
    // shot clock
    const clk = $('hud-clock');
    if (s.turnEndsAt && !this.playback && s.state === 'playing') {
      const rem = Math.max(0, (s.turnEndsAt - this.net.serverNow()) / 1000);
      clk.classList.remove('hidden');
      clk.textContent = `⏱ ${Math.ceil(rem)}`;
      clk.classList.toggle('urgent', rem < 10);
      if (mine && rem < 5.5 && Math.ceil(rem) !== this._lastTick) { this._lastTick = Math.ceil(rem); this.app.audio.tick(); }
    } else clk.classList.add('hidden');
    document.querySelectorAll('#hud-clubs [data-club]').forEach((el) => el.classList.toggle('active', el.dataset.club === (aim?.club || '')));
  }

  // ---------------------------------------------------------------- Beer Golf
  /** 0 = sober .. 1 = wasted. Everyone drinks one beer per finished hole. */
  /** Liquid Courage: the drunker you are, the further you hit. +12% as the buzz builds over the first few beers,
   *  then +0.4% for every beer after that, with no cap (about +30% at 50 beers, +50% at 100). */
  courage() {
    if (this.beer?.hungover()) return 0.88; // hungover: no Liquid Courage, just a weak, feeble swing
    const k = beerFx(this.gear()).courage, beers = this.snap?.beers?.[this.myId] || 0;
    const trip = this.beer?.trip ? TRIP_POWER : 1; // magic mushrooms: you're one with the ball
    return (1 + 0.12 * Math.min(1, this.beerLevel() * k) + 0.004 * k * Math.max(0, beers - 5)) * trip;
  }
  /** Someone's Pro Shop gear (beer, cart). Mine comes straight from my profile. */
  gear(pid = this.myId) {
    if (pid === this.myId) return gearOf(this.app.profile.cosmetics);
    return gearOf(this.snap?.players?.find((p) => p.id === pid)?.cosmetics);
  }
  /** How much the drink shows in my hands and eyes (a zyn steadies you; doesn't cost you Liquid Courage). */
  sway(pid = this.myId) {
    if (pid !== this.myId) return this.beerLevel(pid);
    // past 20 beers it keeps stacking beyond the normal max (up to 1.8 at 50)
    if (this.beer?.steady) return 0; // just gagged it all up at the ball: rock steady for this shot
    // by beer count (see beer.stage()): slight for the first 10, more by 20, and so on up to 1.8 at the blackout
    const wob = this.beer ? this.beer.stage().wobble : this.beerLevel(pid);
    return (wob + (this.beer?.hungover() ? 0.35 : 0)) * (this.beer?.zynFactor ?? 1) * (this.beer?.trip ? 0.5 : 1); // hungover: shaky hands; tripping: weirdly zen
  }

  beerLevel(pid = this.myId) {
    const s = this.snap;
    if (!s) return 0;
    // only the beers you actually slam count (no automatic beer between holes any more)
    return Math.min(1, this.beer ? this.beer.level(pid) : 0);
  }

  /** Driving home drunk: always some tunnel vision and muffled hearing, more the drunker you are. */
  /** A moment for the end-of-round highlight reel. */
  hl(score, caption, opts) { try { this.app.highlights?.moment(score, caption, opts); } catch {} }

  /** Beer goggles: past 40 (your weight's) beers, every so often you see double. Drawn over the 3D view. */
  goggles() {
    // Beer goggles: past 20 beers you see double now and then. Drawn on the GPU by the drunk pass (post.js) along
    // with the blur and colour; this just works out how strong it is and where the second image sits.
    const b = this.beer, now = performance.now();
    const look = { ...((!this.race && this._drunkLook) || { blur: 0, sat: 1, bright: 1, contrast: 1 }) }; // (the drive home: no blur)
    let ghost = 0, gx = 0, gy = 0;
    const can = !!b && !b.dead && !b.died && b.goggled() && !this.race; // (never on the drive home: you need to see the road)
    if (!can) this._gog = null;
    else {
      const gs = (this._gog ||= { on: false, until: now + 1500 });
      if (now >= gs.until) {
        gs.on = !gs.on;
        const lv = Math.max(0, b.stage().double); // from 30 beers: regular spells; near the blackout it hardly stops
        gs.until = now + (gs.on ? 3500 + 6000 * lv + Math.random() * 2500 : Math.max(1200, 7000 - 6000 * lv) + Math.random() * 3000);
        gs.t0 = now;
      }
      const left = gs.until - now, since = now - gs.t0;
      const fade = gs.on ? Math.min(1, since / 700, left / 700) : 0;
      if (fade > 0) {
        const lv = Math.max(0, b.stage().double), t = now / 1000, amp = (0.012 + 0.036 * lv) * fade;
        ghost = (0.3 + 0.25 * lv) * fade;
        gx = Math.sin(t * 1.6) * amp + amp * 0.6; gy = -Math.cos(t * 1.1) * amp * 0.35;
      }
    }
    // driving: a little double vision in short spells (lighter than on the course: you still need to see the road)
    const me = this.race?.me;
    if (this.race && me && !me.crash && !me.home) {
      const lv = Math.max(0, Math.min(1, this.race.level ? this.race.level() : 0.5));
      const rs = (this._rgog ||= { on: false, until: now + 3000 });
      if (now >= rs.until) {
        rs.on = !rs.on;
        rs.until = now + (rs.on ? 1800 + 1800 * lv + Math.random() * 1200 : 3500 - 1500 * lv + Math.random() * 3500);
        rs.t0 = now;
      }
      const fade = rs.on ? Math.min(1, (now - rs.t0) / 500, (rs.until - now) / 500) : 0;
      if (fade > 0) {
        const t = now / 1000, amp = (0.008 + 0.012 * lv) * fade;
        ghost = (0.22 + 0.13 * lv) * fade;
        gx = Math.sin(t * 1.4) * amp + amp * 0.6; gy = -Math.cos(t * 1.05) * amp * 0.3;
      }
    } else this._rgog = null;
    // magic mushrooms: colours go wild and the world breathes and drifts (the course only, never the drive home)
    const tr = !this.race && b && !b.dead && !b.died && b.trip;
    if (tr) {
      const t = (now - tr.t0) / 1000, k = Math.min(1, t / 4); // it creeps up on you over a few seconds
      look.sat = (look.sat ?? 1) + k * (0.9 + 0.5 * Math.sin(t * 0.7));
      look.contrast = (look.contrast ?? 1) * (1 + k * 0.12 * Math.sin(t * 0.45));
      look.bright = (look.bright ?? 1) * (1 + k * 0.06 * Math.sin(t * 1.3));
      const amp = k * (0.006 + 0.004 * Math.sin(t * 0.3));
      ghost = Math.max(ghost, k * (0.28 + 0.12 * Math.sin(t * 0.9)));
      gx += Math.sin(t * 0.8) * amp; gy += Math.cos(t * 0.6) * amp;
      look.trip = k;
    }
    const any = look.blur > 0.05 || look.sat < 0.999 || look.bright !== 1 || look.contrast !== 1 || (look.tint || 0) > 0.01 || (look.trip || 0) > 0.001 || ghost > 0.001;
    this.drunkFx = any ? { ...look, ghost, gx, gy } : null;
  }

  /** Magic mushrooms: the hallucinations out in the world (trip.js), made when the trip starts and put away when it ends. */
  _tripWorld(dt) {
    const b = this.beer, tr = !this.race && b && !b.dead && !b.died && b.trip;
    if (!tr) { if (this.trip3d) { this.trip3d.dispose(); this.trip3d = null; } return; }
    if (!this.trip3d && !tr.noWorld) { try { this.trip3d = new TripWorld(this); } catch (e) { console.warn('trip world off', e); tr.noWorld = true; return; } }
    this.trip3d?.update(dt, Math.min(1, (performance.now() - tr.t0) / 4000));
  }

  _raceDrunkFx() {
    const lv = this.race.level ? this.race.level() : 0.5;
    // mild on the drive home: a light tunnel vision at the edges, no blur and no double vision (you need to see the road)
    const w = Math.round(Math.min(0.3, 0.12 + 0.18 * lv) * 50) / 50;
    if (w === this._raceW) return;
    this._raceW = w; this._wasted = null; // (the golf hud re-applies its own look if play goes back to golf)
    $('wasted-fx').style.opacity = String(w);
    this.app.renderer.domElement.style.filter = '';
    this.app.audio.setMuffle(w);
  }

  _updateBeerHud() {
    const s = this.snap;
    const el = $('hud-beer');
    const on = !!(s && s.beer);
    el.classList.toggle('hidden', !on);
    // the drunk ladder by beer count (beer.stage()): yellow tint and tunnel vision from 10, double vision from 30, blur, muffled ears
    const st = this.beer?.stage() || { tunnel: 0, tint: 0, blur: 0 }, hung = !!this.beer?.hungover();
    $('beer-fx').style.opacity = String(Math.min(0.85, st.tint * 0.9)); // warm amber glow at the edges
    const w = Math.round(st.tunnel * 50) / 50;
    const key = w + '|' + Math.round(st.tint * 50) + '|' + Math.round(st.blur * 20);
    if (key !== this._wasted || hung !== this._hung) {
      this._wasted = key; this._hung = hung;
      $('wasted-fx').style.opacity = String(w);
      $('hangover-fx').classList.toggle('on', hung); // throbbing headache glare
      // blur + washed out when wasted, too bright when hungover: drawn by the GPU drunk pass (post.js), not a CSS filter
      const look = { blur: st.blur, sat: 1 - st.blur * 0.12, bright: 1, contrast: 1, tint: st.tint };
      if (hung) { look.bright *= 1.22; look.contrast *= 0.86; look.sat *= 0.8; } // everything's too bright
      this._drunkLook = look;
      this.app.renderer.domElement.style.filter = '';
      this.app.audio.setMuffle(Math.max(w * 0.8, hung ? 0.25 : 0));
    }
    // came back into a match you'd already died in
    if (s?.dead?.[this.myId] && this.beer && !this.beer.died) { this.beer.died = this.beer.dead = true; }
    if (!on) return;
    const beers = s.beers?.[this.myId] || 0;
    const u = this.beer?.units || 0; // (your weight's beers: the same ladder as the effects)
    const word = u <= 0 ? 'Sober' : u < 10 ? 'Buzzed' : u < 20 ? 'Tipsy' : u < 30 ? 'Wobbly' : u < 40 ? 'Seeing double' : 'Hammered';
    { const t = `🍺 × ${beers} • ${word}`; if (el._t !== t) { el._t = t; el.textContent = t; } }
  }

  // ---------------------------------------------------------------- read the green
  _toggleReadGreen() {
    if (!this.field) return;
    this.readGreen = !this.readGreen;
    if (this.readGreen && !this.greenRead) this._buildGreenRead();
    if (this.greenRead) this.greenRead.mesh.visible = this.readGreen;
    $('hud-read').classList.toggle('on', !!this.readGreen);
  }

  _disposeGreenRead() {
    if (this.greenRead) {
      this.greenRead.mesh.parent?.remove(this.greenRead.mesh);
      this.greenRead.mesh.geometry.dispose();
      this.greenRead.mesh.material.dispose();
    }
    this.greenRead = null;
    this.readGreen = false;
    $('hud-read')?.classList.remove('on');
  }

  // arrows across the putting surface pointing downhill; longer/redder = steeper. They creep downhill.
  _buildGreenRead() {
    const f = this.field;
    const mini = f.kind === 'mini';
    const step = mini ? 0.55 : 1.3;
    const cx = mini ? f.pin.x : f.greenC.x, cz = mini ? f.pin.z : f.greenC.z;
    const R = mini ? 7 : Math.max(f.hole.green[0], f.hole.green[1]) + 3;
    const pts = [];
    const e = 0.3;
    for (let x = cx - R; x <= cx + R; x += step) for (let z = cz - R; z <= cz + R; z += step) {
      const surf = f.surface(x, z);
      if (!(surf === 'green' || surf === 'fringe' || surf === 'carpet')) continue;
      if (Math.hypot(x - f.pin.x, z - f.pin.z) < 0.35) continue;
      const gx = (f.height(x + e, z) - f.height(x - e, z)) / (2 * e), gz = (f.height(x, z + e) - f.height(x, z - e)) / (2 * e);
      const sl = Math.hypot(gx, gz);
      pts.push({ x, z, dx: -gx / (sl || 1), dz: -gz / (sl || 1), sl, ph: Math.random() });
    }
    // flat arrow pointing +z, lying on the ground
    const shape = new THREE.Shape();
    shape.moveTo(-0.06, -0.3); shape.lineTo(0.06, -0.3); shape.lineTo(0.06, 0.02); shape.lineTo(0.16, 0.02); shape.lineTo(0, 0.3); shape.lineTo(-0.16, 0.02); shape.lineTo(-0.06, 0.02); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2); // tip (+y in the shape) now points to +z
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, pts.length));
    mesh.count = pts.length;
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    const col = new THREE.Color(), flat = new THREE.Color('#ffffff'), mid = new THREE.Color('#ffd23f'), steep = new THREE.Color('#ff3b3b');
    pts.forEach((p, i) => {
      const k = Math.min(1, p.sl / 0.07);
      col.copy(flat).lerp(mid, Math.min(1, k * 2)).lerp(steep, Math.max(0, k * 2 - 1));
      mesh.setColorAt(i, col);
    });
    this.scene.add(mesh);
    this.greenRead = { mesh, pts, step, mini };
  }

  _updateGreenRead() {
    const g = this.greenRead;
    const mine = this.isMyTurn();
    const putting = mine && this.aim.club === 'putter';
    $('hud-read').classList.toggle('hidden', !putting);
    if (!g || !this.readGreen) return;
    if (!putting && !this.overview) { g.mesh.visible = false; return; }
    g.mesh.visible = true;
    const f = this.field, t = performance.now() / 1000;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    g.pts.forEach((p, i) => {
      const k = Math.min(1, p.sl / 0.07);
      const flow = ((t * (0.25 + k * 0.6) + p.ph) % 1) - 0.5;
      const x = p.x + p.dx * flow * g.step * 0.5, z = p.z + p.dz * flow * g.step * 0.5;
      pos.set(x, f.height(x, z) + 0.03, z);
      q.setFromAxisAngle(up, Math.atan2(p.dx, p.dz));
      const len = (0.45 + 1.0 * k) * (g.mini ? 0.55 : 1.15);
      sc.set(len * 0.8, 1, len);
      m4.compose(pos, q, sc);
      g.mesh.setMatrixAt(i, m4);
    });
    g.mesh.instanceMatrix.needsUpdate = true;
  }

  // Wii-style course map in the bottom-right: the whole hole, shaded hills, trees,
  // every ball, and your aim line with the landing spot and distance.
  _buildMinimap(region = null) {
    const f = this.field;
    const cv = $('minimap');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.max(120, cv.clientWidth || 260), chh = Math.max(160, cv.clientHeight || 390);
    cv.width = Math.round(cw * dpr); cv.height = Math.round(chh * dpr);
    this._mmCss = cw + 'x' + chh;
    const W = cv.width, H = cv.height;
    const phi = Math.atan2(f.pin.x - f.tee.x, f.pin.z - f.tee.z);
    const d = { x: Math.sin(phi), z: Math.cos(phi) }, r = { x: -Math.cos(phi), z: Math.sin(phi) };
    let pts = f.path.map(([x, z]) => [x, z]);
    if (f.circles) for (const c of f.circles) pts.push([c[0] + c[2], c[1]], [c[0] - c[2], c[1]], [c[0], c[1] + c[2]], [c[0], c[1] - c[2]]);
    if (region) pts = [[region.x + region.r, region.z], [region.x - region.r, region.z], [region.x, region.z + region.r], [region.x, region.z - region.r]];
    let minA = Infinity, maxA = -Infinity, minL = Infinity, maxL = -Infinity;
    for (const [x, z] of pts) {
      const a = (x - f.tee.x) * d.x + (z - f.tee.z) * d.z, l = (x - f.tee.x) * r.x + (z - f.tee.z) * r.z;
      minA = Math.min(minA, a); maxA = Math.max(maxA, a); minL = Math.min(minL, l); maxL = Math.max(maxL, l);
    }
    const mini = f.kind === 'mini';
    const marg = region ? 1 : mini ? 2.5 : 30;
    minA -= marg; maxA += marg; minL -= marg; maxL += marg;
    const scale = Math.min((H - 16 * dpr) / (maxA - minA), (W - 16 * dpr) / (maxL - minL));
    const cA = (minA + maxA) / 2, cL = (minL + maxL) / 2;
    this.mm = {
      dpr, scale,
      toMap: (x, z) => {
        const a = (x - f.tee.x) * d.x + (z - f.tee.z) * d.z, l = (x - f.tee.x) * r.x + (z - f.tee.z) * r.z;
        return [W / 2 + (l - cL) * scale, H / 2 - (a - cA) * scale];
      },
      fromMap: (u, v) => {
        const l = (u - W / 2) / scale + cL, a = -(v - H / 2) / scale + cA;
        return [f.tee.x + d.x * a + r.x * l, f.tee.z + d.z * a + r.z * l];
      },
    };
    const c = this.course.colors;
    const colorOf = {
      green: c.green, fringe: c.green, fairway: c.fairway, tee: c.tee, rough: c.rough, sand: c.sand, beach: c.beach, water: this.course.water.shallow,
      deep: c.deep, waste: c.deep, ob: '#2a2f38', carpet: c.carpet || c.fairway, wall: c.ground || '#6abf4b',
    };
    const rgbOf = {};
    for (const k in colorOf) { const col = new THREE.Color(colorOf[k]).getRGB({}, THREE.SRGBColorSpace); rgbOf[k] = [col.r * 255, col.g * 255, col.b * 255]; }
    // sample on a coarse grid, then scale up with smoothing so edges come out soft
    const cell = 2.5 * dpr;
    const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
    const small = document.createElement('canvas');
    small.width = gw; small.height = gh;
    const sg = small.getContext('2d');
    const img = sg.createImageData(gw, gh);
    const hs = f.height.bind(f);
    const e = region ? 0.5 : 1.5; // m, slope sample step
    const stripeW = mini ? 0.6 : region ? 1.5 : 7;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      const [x, z] = this.mm.fromMap((i + 0.5) * cell, (j + 0.5) * cell);
      const surf = f.surface(x, z);
      const rgb = rgbOf[surf] || [51, 51, 51];
      let k = 1;
      if (surf !== 'water' && surf !== 'ob') {
        // hill shading, light from the upper left of the map
        const h0 = hs(x, z);
        const dl = (hs(x + r.x * e, z + r.z * e) - h0) / e, da = (hs(x + d.x * e, z + d.z * e) - h0) / e;
        k = 1 + Math.max(-0.28, Math.min(0.28, (-dl + da) * (region ? 4 : 0.9)));
        if (surf === 'fairway' || surf === 'green' || surf === 'tee' || surf === 'carpet') {
          const a = (x - f.tee.x) * d.x + (z - f.tee.z) * d.z;
          k *= Math.floor(a / stripeW) % 2 ? 1.06 : 0.97; // mowing stripes
        }
      } else if (surf === 'water') {
        k = 0.92 + 0.08 * Math.sin(x * 0.4 + z * 0.3);
      }
      const o = (j * gw + i) * 4;
      img.data[o] = Math.min(255, rgb[0] * k); img.data[o + 1] = Math.min(255, rgb[1] * k); img.data[o + 2] = Math.min(255, rgb[2] * k); img.data[o + 3] = 255;
    }
    sg.putImageData(img, 0, 0);
    const bg = document.createElement('canvas');
    bg.width = W; bg.height = H;
    const g = bg.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(small, 0, 0, W, H);
    // trees: shadow + rounded canopy
    if (f.trees && f.trees.length) {
      const list = [];
      for (const t of f.trees) {
        const [u, v] = this.mm.toMap(t.x, t.z);
        if (u < -10 || v < -10 || u > W + 10 || v > H + 10) continue;
        list.push([u, v, Math.max(1.6 * dpr, (t.canopyR || 2) * scale * 0.9)]);
      }
      g.fillStyle = 'rgba(0,0,0,0.28)';
      for (const [u, v, rr] of list) { g.beginPath(); g.arc(u + rr * 0.35, v + rr * 0.35, rr, 0, 7); g.fill(); }
      const tc = new THREE.Color(c.rough).multiplyScalar(0.7);
      for (const [u, v, rr] of list) {
        const gr = g.createRadialGradient(u - rr * 0.3, v - rr * 0.3, rr * 0.1, u, v, rr);
        gr.addColorStop(0, '#' + tc.clone().multiplyScalar(1.6).getHexString());
        gr.addColorStop(1, '#' + tc.getHexString());
        g.fillStyle = gr; g.beginPath(); g.arc(u, v, rr, 0, 7); g.fill();
      }
    }
    // tee box marker
    const [tu, tv] = this.mm.toMap(f.tee.x, f.tee.z);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(tu - 4 * dpr, tv, 2 * dpr, 0, 7); g.arc(tu + 4 * dpr, tv, 2 * dpr, 0, 7); g.fill();
    // soft vignette
    const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.4, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.14)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    this.mmBg = bg;
    this.mmRegion = region;
    if (region && region.r < 34) {
      // contour hints on the zoomed green: little downhill ticks
      const step = 1.6;
      g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.2 * dpr;
      for (let x = region.x - region.r; x <= region.x + region.r; x += step) for (let z = region.z - region.r; z <= region.z + region.r; z += step) {
        if (f.surface(x, z) !== 'green') continue;
        const gx = (f.height(x + 0.3, z) - f.height(x - 0.3, z)) / 0.6, gz = (f.height(x, z + 0.3) - f.height(x, z - 0.3)) / 0.6;
        const sl = Math.hypot(gx, gz);
        if (sl < 0.004) continue;
        const L = Math.min(1, sl / 0.07) * step * 0.45;
        const [u0, v0] = this.mm.toMap(x, z), [u1, v1] = this.mm.toMap(x - gx / sl * L, z - gz / sl * L);
        g.beginPath(); g.moveTo(u0, v0); g.lineTo(u1, v1); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.beginPath(); g.arc(u1, v1, 1.6 * dpr, 0, 7); g.fill();
      }
    }
  }

  // full-hole map normally; zoom in on the green when the player up is putting (golf courses)
  _mapRegionFor() {
    const f = this.field;
    if (!f || f.kind === 'mini' || !this.turn || this.playback) return this.mmRegion || null;
    const sb = this.snap.balls[this.turn];
    if (!sb?.pos) return null;
    const p = this._ballPhysPos(this.turn);
    const s = f.surface(p.x, p.z);
    const d = Math.hypot(p.x - f.pin.x, p.z - f.pin.z);
    const aim = this.turn === this.myId ? this.aim : this.remoteAim[this.turn];
    const club = aim?.club;
    if ((s === 'green' || s === 'fringe') && d <= 40) {
      const r = Math.max(Math.max(f.hole.green[0], f.hole.green[1]) + 2, d + 3);
      return { x: (p.x + f.pin.x) / 2 * 0.3 + f.greenC.x * 0.7, z: (p.z + f.pin.z) / 2 * 0.3 + f.greenC.z * 0.7, r };
    }
    // approach shots and chips: frame the ball and the green so you can aim precisely
    if (d <= 115 && club && club !== 'driver') {
      const gr = Math.max(f.hole.green[0], f.hole.green[1]);
      const r = Math.max(gr + 6, d * 0.55 + 8);
      // centre between the ball and the green (biased toward the green)
      const k = 0.58;
      return { x: p.x + (f.pin.x - p.x) * k, z: p.z + (f.pin.z - p.z) * k, r: Math.round(r / 3) * 3 };
    }
    return null;
  }

  _drawMinimap() {
    if (!this.mmBg || !this.snap) return;
    const cv = $('minimap');
    const want = this._mapRegionFor();
    const sameRegion = (a, b) => (!a && !b) || (a && b && Math.abs(a.x - b.x) < 2 && Math.abs(a.z - b.z) < 2 && Math.abs(a.r - b.r) < 2);
    if ((this._mmCss !== (cv.clientWidth + 'x' + cv.clientHeight) && cv.clientWidth > 0) || !sameRegion(want, this.mmRegion)) this._buildMinimap(want);
    const g = cv.getContext('2d');
    const dpr = this.mm.dpr;
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(this.mmBg, 0, 0);
    const f = this.field;
    const font = (px) => `700 ${Math.round(px * dpr)}px 'Barlow Condensed', Barlow, sans-serif`;
    const label = (text, u, v, col = '#fff') => {
      g.font = font(13);
      const w = g.measureText(text).width + 10 * dpr, h = 18 * dpr;
      const x = Math.min(cv.width - w - 3 * dpr, Math.max(3 * dpr, u - w / 2)), y = Math.min(cv.height - h - 3 * dpr, Math.max(3 * dpr, v - h / 2));
      g.fillStyle = 'rgba(10,20,14,0.78)';
      g.beginPath(); g.roundRect(x, y, w, h, 6 * dpr); g.fill();
      g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(text, x + w / 2, y + h / 2 + 1);
    };
    // pin
    const [pu, pv] = this.mm.toMap(f.pin.x, f.pin.z);
    // aim line, landing circle and distance
    const pid = this.turn;
    if (pid && !this.playback) {
      const mine = pid === this.myId;
      const aim = mine ? this.aim : this.remoteAim[pid];
      if (aim) {
        const bp = this._ballPhysPos(pid);
        let len = CLUB_RANGE[aim.club] * (aim.charging ? Math.max(0.1, aim.power) : 1);
        if (mine && this._dist) len = aim.power > 0 ? this._distAt(this._dist, aim.power) : this._dist.d[10];
        const lx = bp.x + Math.sin(aim.yaw) * len, lz = bp.z + Math.cos(aim.yaw) * len;
        const [u0, v0] = this.mm.toMap(bp.x, bp.z);
        const [u1, v1] = this.mm.toMap(lx, lz);
        // remaining distance from the landing spot to the pin
        g.strokeStyle = 'rgba(255,255,255,0.45)'; g.setLineDash([2 * dpr, 4 * dpr]); g.lineWidth = 1.5 * dpr;
        g.beginPath(); g.moveTo(u1, v1); g.lineTo(pu, pv); g.stroke();
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.setLineDash([]); g.lineWidth = 5 * dpr;
        g.beginPath(); g.moveTo(u0, v0); g.lineTo(u1, v1); g.stroke();
        g.strokeStyle = '#ffe14d'; g.lineWidth = 2.5 * dpr;
        g.beginPath(); g.moveTo(u0, v0); g.lineTo(u1, v1); g.stroke();
        // big aim arrow from the ball, pointing where you're aiming
        {
          const ang = Math.atan2(v1 - v0, u1 - u0);
          const al = Math.min(Math.hypot(u1 - u0, v1 - v0) * 0.45, 46 * dpr), aw = 11 * dpr;
          const tx = u0 + Math.cos(ang) * (al + 8 * dpr), ty = v0 + Math.sin(ang) * (al + 8 * dpr);
          const bx = u0 + Math.cos(ang) * 8 * dpr, by = v0 + Math.sin(ang) * 8 * dpr;
          const nx = -Math.sin(ang), ny = Math.cos(ang);
          const hx = tx - Math.cos(ang) * aw * 1.5, hy = ty - Math.sin(ang) * aw * 1.5;
          g.beginPath();
          g.moveTo(bx + nx * aw * 0.4, by + ny * aw * 0.4); g.lineTo(hx + nx * aw * 0.4, hy + ny * aw * 0.4);
          g.lineTo(hx + nx * aw, hy + ny * aw); g.lineTo(tx, ty); g.lineTo(hx - nx * aw, hy - ny * aw);
          g.lineTo(hx - nx * aw * 0.4, hy - ny * aw * 0.4); g.lineTo(bx - nx * aw * 0.4, by - ny * aw * 0.4); g.closePath();
          g.fillStyle = mine ? '#ff5a3c' : this.playerColor(pid); g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr;
          g.fill(); g.stroke();
        }
        const rad = Math.max(5 * dpr, (aim.club === 'putter' ? 0.6 : len * 0.07) * this.mm.scale);
        g.fillStyle = 'rgba(255,225,77,0.25)'; g.strokeStyle = '#ffe14d'; g.lineWidth = 2 * dpr;
        g.beginPath(); g.arc(u1, v1, rad, 0, 7); g.fill(); g.stroke();
        g.beginPath(); g.moveTo(u1 - 4 * dpr, v1); g.lineTo(u1 + 4 * dpr, v1); g.moveTo(u1, v1 - 4 * dpr); g.lineTo(u1, v1 + 4 * dpr); g.stroke();
        label(`${Math.round(len * YD)} yd`, u1 + (u1 > cv.width * 0.6 ? -1 : 1) * (rad + 26 * dpr), v1, '#ffe14d');
        const rest = Math.hypot(f.pin.x - lx, f.pin.z - lz);
        if (rest > 3 && Math.hypot(pu - u1, pv - v1) > 90 * dpr) label(`${Math.round(rest * YD)} yd`, (u1 + pu) / 2, (v1 + pv) / 2, '#fff');
      }
    }
    this.pickups.drawMinimap(g, this.mm.toMap, dpr);
    this.roam.drawMinimap(g, this.mm.toMap, dpr, (id) => this.playerColor(id));
    // flag
    const fh = 18 * dpr;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(pu, pv, 4 * dpr, 2.5 * dpr, 0, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.fillRect(pu - 1 * dpr, pv - fh, 2 * dpr, fh);
    g.fillStyle = '#e8323c'; g.beginPath(); g.moveTo(pu + 1 * dpr, pv - fh); g.lineTo(pu + 12 * dpr, pv - fh + 5 * dpr); g.lineTo(pu + 1 * dpr, pv - fh + 10 * dpr); g.fill();
    // balls
    for (const id of this.snap.order) {
      const sb = this.snap.balls[id];
      if (!sb || sb.holed) continue;
      let p;
      if (this.playback && this.playback.pid === id && this.playback.pos) p = this.playback.pos;
      else if (sb.pos) p = v3(sb.pos);
      else if (this.turn === id) p = new THREE.Vector3(f.tee.x, 0, f.tee.z);
      else continue;
      const [u, v] = this.mm.toMap(p.x, p.z);
      const big = id === this.turn;
      g.fillStyle = this.playerColor(id);
      g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(u, v, (big ? 6.5 : 5) * dpr, 0, 7); g.fill(); g.stroke();
    }
  }

  _showHoleSummary() {
    const s = this.snap;
    const el = $('hole-summary');
    const rows = s.order.map((pid) => ({ pid, sc: s.scores[pid][s.holeNum] })).sort((a, b) => a.sc - b.sc);
    const next = s.holeNum + 1 < s.schedule.length;
    el.innerHTML = `<h2>Hole ${s.holeNum + 1} complete</h2><div class="hs-sub">Par ${s.par}</div>` + rows.map((r) => {
      const p = s.players.find((q) => q.id === r.pid);
      const b = s.balls[r.pid];
      const label = b && !b.holed ? 'Picked up' : scoreName(r.sc, s.par);
      const rel = r.sc - s.par;
      return `<div class="hs-row ${r.pid === this.myId ? 'me' : ''}"><span class="dot" style="background:${this.playerColor(r.pid)}"></span><span class="nm">${escapeHtml(p?.name || '?')}</span><span class="lbl ${rel < 0 ? 'neg' : rel > 0 ? 'pos' : ''}">${label}</span><span class="sc">${r.sc}</span></div>`;
    }).join('') + `<div class="hs-next">${next ? 'Next hole starting…' : 'Final results coming up…'}</div>`;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 3400);
  }

  showScorecard(show) {
    const el = $('scorecard');
    if (!show || !this.snap) { el.classList.add('hidden'); return; }
    el.innerHTML = renderScorecard(this.snap, this.myId, (pid) => this.playerColor(pid));
    el.classList.remove('hidden');
  }

  _teardownHud() {
    $('beer-fx').style.opacity = '0';
    $('wasted-fx').style.opacity = '0';
    $('hangover-fx')?.classList.remove('on');
    { const gf = $('goggles-fx'); if (gf) gf.style.opacity = '0'; }
    this.app.renderer.domElement.style.filter = '';
    this.app.audio.setMuffle(0);
    this._disposeGreenRead();
    $('hud').classList.add('hidden');
    $('hole-summary').classList.add('hidden');
    $('scorecard').classList.add('hidden');
  }

  dispose() {
    this.finished = true;
    this.party?.dispose(); this.party = null;
    for (const u of this.unsubs) u();
    const canvas = this.app.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onContext);
    for (const [el, fn] of this.hudClicks) el.removeEventListener('click', fn);
    $('hud-chat-input').removeEventListener('keydown', this.onChatKey);
    for (const [, c] of this.chars) c.dispose();
    for (const [, b] of this.balls) { b.mesh.parent?.remove(b.mesh); b.trail.parent?.remove(b.trail); }
    this.roam.dispose();
    this.pickups.dispose();
    this.bets.dispose();
    this.dares?.dispose();
    this.beer.dispose();
    this.trip3d?.dispose(); this.trip3d = null;
    this.race?.dispose();
    this.scene.remove(this.arc, this.track, this.landRing);
    this.particles.dispose();
    for (const r of this.ripples || []) { r.mesh.parent?.remove(r.mesh); r.mesh.material.dispose(); }
    this.ripples = [];
    this.fireworks.dispose();
    this.app.audio.setRoll(0);
    this._teardownHud();
  }
}

export function renderScorecard(snap, myId, colorOf) {
  const sched = snap.schedule;
  const pars = sched.map((e) => COURSE_MAP[e.courseId].holes[e.hole].par);
  const head = `<tr><th>Hole</th>${sched.map((_, i) => `<th class="${i === snap.holeNum ? 'cur' : ''}">${i + 1}</th>`).join('')}<th>Tot</th><th>±</th><th>🍺</th></tr>`;
  const parRow = `<tr class="par"><td>Par</td>${pars.map((p) => `<td>${p}</td>`).join('')}<td>${pars.reduce((a, b) => a + b, 0)}</td><td></td><td></td></tr>`;
  const rows = snap.order.map((pid) => {
    const p = snap.players.find((q) => q.id === pid);
    let tot = 0, par = 0;
    const cells = sched.map((_, i) => {
      const sc = snap.scores[pid]?.[i];
      if (sc == null) return `<td class="${i === snap.holeNum ? 'cur' : ''}">${i === snap.holeNum && snap.balls[pid] ? `<i>${snap.balls[pid].strokes || ''}</i>` : ''}</td>`;
      tot += sc; par += pars[i];
      const d = sc - pars[i];
      const cls = sc === 1 ? 'ace' : d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'dbl';
      return `<td><span class="sc ${cls}">${sc}</span></td>`;
    }).join('');
    const mull = mulligansFor(snap.beers?.[pid]);
    if (par) tot -= mull; // (no total yet before the first hole is finished)
    const tp = tot - par;
    return `<tr class="${pid === myId ? 'me' : ''}"><td class="nm"><span class="dot" style="background:${colorOf(pid)}"></span>${escapeHtml(p?.name || 'Player')}</td>${cells}<td><b>${tot || '-'}</b></td><td class="${tp < 0 ? 'neg' : tp > 0 ? 'pos' : ''}">${fmtToPar(tp)}</td><td class="beers">${snap.beers?.[pid] || 0}${mull ? ` <small>(−${mull})</small>` : ''}</td></tr>`;
  }).join('');
  const cname = [...new Set(sched.map((e) => COURSE_MAP[e.courseId].name))].join(' • ');
  return `<div class="sc-card"><div class="sc-title">Scorecard <small>${escapeHtml(cname)}</small></div><div class="sc-scroll"><table>${head}${parRow}${rows}</table></div><div class="sc-legend"><span class="sc ace">1</span> Ace <span class="sc eagle">2</span> Eagle <span class="sc birdie">3</span> Birdie <span class="sc bogey">5</span> Bogey</div></div>`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
