// Procedural low-poly golfer characters with IK arms, golf swing and victory animations.
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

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
    default:
      g.fillStyle = darker; g.globalAlpha = 0.3; g.fillRect(56, 0, 16, 26); g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  patternCache.set(key, tex);
  return tex;
}

const SKIN = { ace: '#f1c7a5', bree: '#d9a066', cole: '#8d5a3b', robot: '#b9c4cf', bear: '#8a5a35', cat: '#f0a04b', alien: '#7fe36b' };
const HAIR = { ace: '#5b3a1e', bree: '#1d1410', cole: '#120c09' };

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0, ...opts });
}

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
  const m = mat(color);
  const dark = mat(new THREE.Color(color).multiplyScalar(0.6));
  switch (id) {
    case 'cap': {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.182, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), m);
      crown.position.y = 0.02;
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.015, 16, 1, false, -Math.PI / 2, Math.PI), m);
      brim.scale.set(1, 1, 1.25); brim.position.set(0, 0.03, 0.12);
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), dark); btn.position.y = 0.2;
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

function buildClubHead(type, mats) {
  const g = new THREE.Group();
  let head;
  switch (type) {
    case 'driver':
      head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 8), mats.head);
      head.scale.set(1.0, 0.65, 1.25); head.position.set(0, -0.01, 0.045);
      break;
    case 'putter':
      head = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.13), mats.head);
      head.position.set(0, -0.005, 0.04);
      break;
    case 'wedge':
      head = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.075, 0.08), mats.head);
      head.position.set(0, 0, 0.035); head.rotation.x = 0.5;
      break;
    default:
      head = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.055, 0.085), mats.head);
      head.position.set(0, 0, 0.038); head.rotation.x = 0.25;
  }
  head.castShadow = true;
  g.add(head);
  return g;
}

export class Character {
  constructor(cosmetics = {}) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.state = 'idle';
    this.t = Math.random() * 10;
    this.swing = 0; // current swing angle
    this.swingTarget = 0;
    this.stateT = 0;
    this.clubType = 'driver';
    this.setCosmetics(cosmetics);
  }

  setCosmetics(c) {
    this.cosmetics = { ...c };
    // clear old
    while (this.body.children.length) {
      const ch = this.body.children.pop();
      ch.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); } });
    }
    const kind = c.character || 'ace';
    const skinC = SKIN[kind] || SKIN.ace;
    const skin = mat(skinC, kind === 'robot' ? { metalness: 0.7, roughness: 0.3 } : {});
    const shirt = mat('#ffffff', { map: patternTexture(c.pattern || 'solid', c.shirt || '#3a7bff') });
    const pants = mat(c.pants || '#f4f1e8');
    const shoes = mat('#f7f7f7');
    const dark = mat('#1a1a1a');

    // legs
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.11, 0.92, 0);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.62, 4, 10), pants);
      m.position.y = -0.42;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.24), shoes);
      shoe.position.set(0, -0.87, 0.04);
      leg.add(m, shoe);
      this.body.add(leg);
      this.legs.push(leg);
    }
    // hips
    const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.1, 4, 12), pants);
    hips.rotation.z = Math.PI / 2; hips.scale.set(1, 1.15, 0.85); hips.position.y = 0.95;
    this.body.add(hips);
    // torso
    this.torso = new THREE.Group();
    this.torso.position.set(0, 0.95, 0);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.3, 4, 14), shirt);
    chest.position.y = 0.3; chest.scale.z = 0.8;
    if (kind === 'bear') chest.scale.set(1.15, 1, 0.95);
    this.torso.add(chest);
    // collar
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 6, 14), mat(c.pattern === 'tuxedo' ? '#ffffff' : c.shirt || '#3a7bff'));
    collar.rotation.x = Math.PI / 2; collar.position.y = 0.58;
    this.torso.add(collar);
    // head
    this.head = new THREE.Group();
    this.head.position.set(0, 0.76, 0);
    this.torso.add(this.head);
    this._buildHead(kind, skin, dark);
    this.shoulders = [new THREE.Vector3(-0.25, 0.48, 0), new THREE.Vector3(0.25, 0.48, 0)];
    this.body.add(this.torso);

    // arms (IK single segment)
    const sleeve = kind === 'robot' ? skin : mat(c.pattern === 'tuxedo' ? '#16181d' : c.shirt || '#3a7bff');
    this.arms = [];
    for (let i = 0; i < 2; i++) {
      const arm = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.05, 1, 8).translate(0, 0.5, 0), sleeve);
      const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.045, 1, 8).translate(0, 0.5, 0), skin);
      upper.castShadow = fore.castShadow = true;
      arm.add(upper, fore);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), kind === 'robot' ? skin : (kind === 'bear' || kind === 'cat' || kind === 'alien') ? skin : skin);
      hand.castShadow = true;
      arm.userData = { upper, fore, hand };
      this.body.add(arm, hand);
      this.arms.push(arm);
    }
    this.handTargets = [new THREE.Vector3(-0.3, 0.85, 0.05), new THREE.Vector3(0.3, 0.85, 0.05)];

    // club
    this.club = new THREE.Group();
    const cm = clubMaterials(c.club);
    this.clubMats = cm;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.008, 0.95, 6).translate(0, -0.475, 0), cm.shaft);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.017, 0.22, 8).translate(0, -0.06, 0), cm.grip);
    shaft.castShadow = true;
    this.club.add(shaft, grip);
    if (cm.stripe) {
      for (let i = 0; i < 6; i++) {
        const st = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.004, 4, 8), mat(cm.stripe));
        st.rotation.x = Math.PI / 2; st.position.y = -0.25 - i * 0.12; this.club.add(st);
      }
    }
    this.clubHeadHolder = new THREE.Group();
    this.clubHeadHolder.position.y = -0.95;
    this.club.add(this.clubHeadHolder);
    this.body.add(this.club);
    this.setClub(this.clubType, true);

    // hat
    if (this.hat) this.hat.parent?.remove(this.hat);
    this.hat = buildHat(c.hat || 'none', c.hatColor || '#ffffff');
    this.hat.position.y = kind === 'alien' ? 0.25 : kind === 'robot' ? 0.16 : 0.12;
    this.head.add(this.hat);

    this.body.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.updatePose(0);
  }

  _buildHead(kind, skin, dark) {
    const h = this.head;
    const add = (geo, m, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
      h.add(mesh);
      return mesh;
    };
    const eye = new THREE.SphereGeometry(0.025, 8, 6);
    switch (kind) {
      case 'robot': {
        add(new THREE.BoxGeometry(0.3, 0.27, 0.27), skin, 0, 0, 0);
        add(new THREE.BoxGeometry(0.24, 0.07, 0.02), new THREE.MeshBasicMaterial({ color: '#36f0ff' }), 0, 0.02, 0.14);
        add(new THREE.CylinderGeometry(0.008, 0.008, 0.12), dark, 0.08, 0.19, 0);
        add(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff4040' }), 0.08, 0.26, 0);
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10).rotateZ(Math.PI / 2), dark, 0.16, 0, 0);
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 10).rotateZ(Math.PI / 2), dark, -0.16, 0, 0);
        break;
      }
      case 'bear': {
        add(new THREE.SphereGeometry(0.19, 16, 12), skin, 0, 0, 0);
        for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.065, 10, 8), skin, s * 0.14, 0.15, -0.02);
        add(new THREE.SphereGeometry(0.08, 10, 8), mat('#d9b48a'), 0, -0.04, 0.15, 1, 0.8, 0.8);
        add(new THREE.SphereGeometry(0.03, 8, 6), dark, 0, -0.01, 0.215);
        for (const s of [-1, 1]) add(eye, dark, s * 0.07, 0.05, 0.16);
        break;
      }
      case 'cat': {
        add(new THREE.SphereGeometry(0.18, 16, 12), skin, 0, 0, 0, 1.05, 0.95, 1);
        for (const s of [-1, 1]) {
          const ear = add(new THREE.ConeGeometry(0.06, 0.12, 4), skin, s * 0.11, 0.17, 0);
          ear.rotation.z = -s * 0.3;
        }
        add(new THREE.SphereGeometry(0.07, 10, 8), mat('#fff3e6'), 0, -0.05, 0.14, 1.2, 0.8, 0.7);
        add(new THREE.SphereGeometry(0.018, 6, 5), mat('#ff7aa8'), 0, -0.02, 0.19);
        for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.03, 8, 6), mat('#2f8f3a'), s * 0.07, 0.04, 0.15);
        break;
      }
      case 'alien': {
        add(new THREE.SphereGeometry(0.2, 16, 12), skin, 0, 0.03, 0, 1, 1.2, 1);
        for (const s of [-1, 1]) {
          const e = add(new THREE.SphereGeometry(0.06, 10, 8), mat('#0b0b12', { roughness: 0.1 }), s * 0.085, 0.03, 0.15, 0.8, 1.2, 0.5);
          e.rotation.z = s * 0.4;
          add(new THREE.CylinderGeometry(0.008, 0.008, 0.16), skin, s * 0.08, 0.3, 0).rotation.z = -s * 0.3;
          add(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: '#d6ff5a' }), s * 0.105, 0.38, 0);
        }
        break;
      }
      default: {
        add(new THREE.SphereGeometry(0.17, 16, 12), skin, 0, 0, 0);
        const hair = mat(HAIR[kind] || HAIR.ace);
        add(new THREE.SphereGeometry(0.178, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, 0, 0.005, -0.01);
        if (kind === 'bree') add(new THREE.SphereGeometry(0.07, 10, 8), hair, 0, -0.02, -0.18, 1, 1.4, 1);
        for (const s of [-1, 1]) add(eye, dark, s * 0.06, 0.02, 0.15);
        add(new THREE.SphereGeometry(0.025, 8, 6), skin, 0, -0.02, 0.17);
        const smile = add(new THREE.TorusGeometry(0.04, 0.008, 4, 10, Math.PI), dark, 0, -0.06, 0.15);
        smile.rotation.z = Math.PI;
        for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.035, 8, 6), skin, s * 0.17, 0, 0);
      }
    }
  }

  setClub(type, force) {
    if (!force && type === this.clubType) return;
    this.clubType = type;
    this.clubHeadHolder.clear();
    this.clubHeadHolder.add(buildClubHead(type, this.clubMats));
    const len = type === 'putter' ? 0.85 : type === 'driver' ? 1.05 : 0.95;
    this.club.scale.setScalar(len / 0.95);
  }

  /** States: idle, address, celebrate, sad, walk, victory */
  setState(s) {
    if (this.state !== s) { this.state = s; this.stateT = 0; }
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
    this.updatePose(dt);
    if (this.hat.userData.spinner) this.hat.userData.spinner.rotation.y += dt * (this.state === 'idle' ? 6 : 16);
    if (this.hat.userData.bob) this.hat.userData.bob.position.y = 0.2 + Math.sin(this.t * 2.5) * 0.02;
  }

  updatePose() {
    const t = this.t, st = this.stateT;
    const body = this.body, torso = this.torso;
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    torso.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (const l of this.legs) l.rotation.set(0, 0, 0);
    const putt = this.clubType === 'putter';
    let clubDir = null;
    let gripBoth = false;

    const C = tmpV.set(0, putt ? 1.22 : 1.3, 0.0);
    const r0 = tmpV2.set(0, -1.27, 0.72).normalize();
    const swingPose = (theta) => {
      // hands on arc in swing plane spanned by r0 and target axis X
      const reach = 0.53;
      const rd = new THREE.Vector3().copy(r0).multiplyScalar(Math.cos(theta)).addScaledVector(X, Math.sin(theta));
      const hands = C.clone().addScaledVector(rd, reach);
      const cock = theta < 0 ? theta * 0.55 : theta * 0.3;
      const ca = theta + cock;
      clubDir = new THREE.Vector3().copy(r0).multiplyScalar(Math.cos(ca)).addScaledVector(X, Math.sin(ca)).normalize();
      torso.rotation.x = putt ? 0.45 : 0.36;
      torso.rotation.y = theta * 0.28;
      this.head.rotation.x = 0.35;
      this.head.rotation.y = -theta * 0.2;
      this.legs[0].rotation.x = -0.12; this.legs[1].rotation.x = -0.12;
      this.legs[0].rotation.z = -0.06; this.legs[1].rotation.z = 0.06;
      body.position.y = -0.03;
      this.handTargets[0].copy(hands);
      this.handTargets[1].copy(hands).addScaledVector(clubDir, -0.06);
      gripBoth = true;
    };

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
        const s = Math.sin(t * 9);
        this.legs[0].rotation.x = s * 0.5; this.legs[1].rotation.x = -s * 0.5;
        body.position.y = Math.abs(Math.cos(t * 9)) * 0.05;
        this.handTargets[0].set(-0.3, 0.88, s * 0.2);
        this.handTargets[1].set(0.3, 0.88, -s * 0.2);
        clubDir = new THREE.Vector3(0.1, -0.2, 1).normalize();
        break;
      }
      case 'celebrate': {
        const j = Math.max(0, Math.sin(st * 7));
        body.position.y = j * 0.25;
        this.handTargets[0].set(-0.35, 2.0 + Math.sin(st * 14) * 0.05, 0.1);
        this.handTargets[1].set(0.35, 2.0 + Math.cos(st * 14) * 0.05, 0.1);
        clubDir = new THREE.Vector3(0.3, 1, 0).normalize();
        break;
      }
      case 'sad': {
        torso.rotation.x = 0.25;
        this.head.rotation.x = 0.5;
        this.handTargets[0].set(-0.12, 1.55, 0.25);
        this.handTargets[1].set(0.12, 1.55, 0.25);
        clubDir = new THREE.Vector3(0, -1, 0.3).normalize();
        if (st > 2.2) this.setState('idle');
        break;
      }
      case 'victory': this._victory(st, (d) => { clubDir = d; }); break;
      default: {
        // idle
        const br = Math.sin(t * 1.6) * 0.012;
        body.position.y = br;
        torso.rotation.y = Math.sin(t * 0.5) * 0.08;
        this.head.rotation.y = Math.sin(t * 0.37) * 0.3;
        this.handTargets[0].set(-0.3, 0.86, 0.12);
        this.handTargets[1].set(0.29, 0.84, 0.05);
        clubDir = new THREE.Vector3(-0.12, -1, 0.35).normalize();
      }
    }

    torso.updateMatrix();
    body.updateMatrix();
    for (let i = 0; i < 2; i++) {
      const sh = this.shoulders[i].clone().applyMatrix4(torso.matrix);
      const hand = this.handTargets[i];
      // two-bone arm: elbow bends outward/down
      const d = hand.clone().sub(sh);
      const len = d.length();
      const upperL = 0.33, foreL = 0.31;
      const mid = sh.clone().add(hand).multiplyScalar(0.5);
      const bend = Math.sqrt(Math.max(0, upperL * upperL - (len / 2) * (len / 2)));
      const side = new THREE.Vector3(i === 0 ? -1 : 1, -0.6, -0.4).normalize();
      side.addScaledVector(d.clone().normalize(), -side.dot(d.clone().normalize())).normalize();
      const elbow = mid.addScaledVector(side, bend);
      const { upper, fore, hand: hm } = this.arms[i].userData;
      placeSegment(upper, sh, elbow);
      placeSegment(fore, elbow, hand);
      hm.position.copy(hand);
    }
    // club in right hand (index 0 = right hand on -x side)
    if (gripBoth) this.club.position.copy(this.handTargets[0]);
    else this.club.position.copy(this.handTargets[0]);
    if (clubDir) this.club.quaternion.setFromUnitVectors(DOWN, clubDir);
  }

  _victory(st, setClub) {
    const kind = this.cosmetics.victory || 'jump';
    const body = this.body;
    const t = st;
    switch (kind) {
      case 'dance': {
        body.position.x = Math.sin(t * 6) * 0.08;
        body.rotation.z = Math.sin(t * 6) * 0.12;
        this.torso.rotation.y = Math.sin(t * 3) * 0.4;
        const a = Math.sin(t * 6);
        this.handTargets[0].set(-0.45, 1.4 + a * 0.5, 0.2);
        this.handTargets[1].set(0.45, 1.4 - a * 0.5, 0.2);
        this.legs[0].rotation.x = Math.max(0, a) * 0.5;
        this.legs[1].rotation.x = Math.max(0, -a) * 0.5;
        setClub(new THREE.Vector3(-0.5, 1, 0).normalize());
        break;
      }
      case 'spin': {
        body.rotation.y = t * 7;
        body.position.y = Math.abs(Math.sin(t * 3.5)) * 0.15;
        this.handTargets[0].set(-0.85, 1.42, 0);
        this.handTargets[1].set(0.85, 1.42, 0);
        setClub(new THREE.Vector3(-1, 0.1, 0).normalize());
        break;
      }
      case 'flex': {
        body.position.y = Math.abs(Math.sin(t * 4)) * 0.04;
        const p = Math.sin(t * 4) * 0.05;
        this.handTargets[0].set(-0.42, 1.62 + p, 0.05);
        this.handTargets[1].set(0.42, 1.62 + p, 0.05);
        this.torso.rotation.y = Math.sin(t * 2) * 0.25;
        setClub(new THREE.Vector3(0, 1, 0.2).normalize());
        break;
      }
      case 'twirl': {
        this.handTargets[0].set(-0.1, 2.05, 0.15);
        this.handTargets[1].set(0.35, 1.0, 0.1);
        const a = t * 12;
        setClub(new THREE.Vector3(Math.cos(a), 0.15, Math.sin(a)).normalize());
        body.position.y = Math.abs(Math.sin(t * 6)) * 0.06;
        break;
      }
      case 'backflip': {
        const cyc = t % 2.2;
        if (cyc < 0.9) {
          const k = cyc / 0.9;
          body.position.y = Math.sin(k * Math.PI) * 1.3;
          body.rotation.x = -k * Math.PI * 2;
          this.handTargets[0].set(-0.3, 1.3, 0.3);
          this.handTargets[1].set(0.3, 1.3, 0.3);
        } else {
          this.handTargets[0].set(-0.5, 2.0, 0.1);
          this.handTargets[1].set(0.5, 2.0, 0.1);
        }
        setClub(new THREE.Vector3(0.2, 1, 0).normalize());
        break;
      }
      default: {
        // jump + fist pump
        const j = Math.max(0, Math.sin(t * 6));
        body.position.y = j * 0.45;
        this.handTargets[0].set(-0.32, 2.05 + j * 0.1, 0.1);
        this.handTargets[1].set(0.35, 1.25 + j * 0.6, 0.25);
        this.legs[0].rotation.x = j * 0.4; this.legs[1].rotation.x = -j * 0.2;
        setClub(new THREE.Vector3(0.1, 1, 0.1).normalize());
      }
    }
  }

  dispose() {
    this.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    this.root.parent?.remove(this.root);
  }
}

function placeSegment(mesh, a, b) {
  const d = tmpV.copy(b).sub(a);
  const len = d.length() || 0.001;
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
  mesh.scale.set(1, len, 1);
}
