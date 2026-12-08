// Main menu backdrop: your golfer, hammered, driving the golf cart home at night - weaving, tailgating,
// swinging out into the oncoming lane to get past slow cars and roadworks, then ducking back in.
// Built from the same road/houses/traffic as Driving mode, but light: fewer trees, no real lights.
import * as THREE from 'three';
import { Character } from './character.js';
import { buildCart, SEATS, SEAT_Y } from './roam.js';
import { animateCart } from './cartmesh.js';
import { buildScenery, placeTraffic, side, roadYaw, rng, glowSprite, beamMesh, LEN, LANE, HALF, NIGHT_SKY } from './race.js';

const CRUISE = 15; // m/s
const START = -60;

export class MenuDrive {
  constructor(world, cosmetics, color) {
    this.world = world;
    world.clearHole();
    world.field = null;
    // a moonlit night you can actually see into (the road and yards used to sink into pure black)
    world.applyTheme({ ...(world.course || {}), sky: { ...NIGHT_SKY, sunI: 1.7, hemiSky: '#6f88cf', hemiGround: '#34443c', hemiI: 1.0, fogD: 0.0032 } });
    const grp = (this.group = new THREE.Group());
    world.scene.add(grp);
    const seed = (Math.random() * 1e9) | 0;
    buildScenery(this, grp, rng(seed), seed, { trees: 110 });
    // the cart, with fake headlights (sprites, no real light = cheap)
    this.cart = buildCart('#f4f4ee', color);
    const hl = glowSprite('#fff2c4', 1.2, 0.9); hl.position.set(0, 0.7, 1.2); this.cart.add(hl);
    this.cart.add(beamMesh(2.6, 6, 6.5, 0.3));
    // one real warm light on the road in front of the cart, so the tarmac, kerbs and nearby houses pick up its glow
    const lamp = new THREE.PointLight('#ffd9a0', 22, 20, 1.6); lamp.position.set(0, 1.1, 3.2); this.cart.add(lamp);
    grp.add(this.cart);
    this.ch = new Character(cosmetics);
    this.ch.setDrunk(0.75, true);
    this.ch.driving = true;
    this.ch.setState('sit');
    grp.add(this.ch.root);
    this.t = 30 + Math.random() * 60; // traffic clock (start mid-flow)
    this.z = START; this.lat = -LANE; this.tLat = -LANE; this.sp = CRUISE; this.yaw = roadYaw(START);
    this.x = 0; this.y = 0;
    this._place(0);
  }

  /** Where a golfer can stand for the Customize screen: the sidewalk under the first street light. */
  standSpot() {
    const p = side(12, -(HALF + 1.6));
    return { x: p.x, z: p.z, yaw: Math.atan2(Math.cos(p.yaw), -Math.sin(p.yaw)) };
  }

  _blocked(z, lane, ahead) {
    // slow car in that lane ahead, or roadworks in it
    let car = null;
    for (const c of this.traffic) {
      if (c.off || c.lat !== lane) continue;
      const cz = c.cz;
      if (c.v > 0 && cz > z - 1 && cz < z + ahead && (!car || cz < car.cz)) car = c;
    }
    const works = this.works.some((w) => w.lane === lane && w.z1 > z - 4 && w.z0 < z + ahead * 0.8);
    return { car, works };
  }
  /** Is the oncoming lane free of roadworks alongside the stretch we need it for (past what's blocking us)? */
  _otherLaneFree(z) {
    const ours = this.works.filter((w) => w.lane === -LANE && w.z1 > z - 4 && w.z0 < z + 30);
    const from = z, to = Math.max(z + 20, ...ours.map((w) => w.z1 + 8));
    return !this.works.some((w) => w.lane === LANE && w.z1 > from && w.z0 < to);
  }
  _oncomingNear(z, range) {
    return this.traffic.some((c) => !c.off && c.v < 0 && c.cz > z - 6 && c.cz < z + range);
  }

  update(dt) {
    this.t += dt;
    placeTraffic(this, this.t, true);
    for (const c of this.traffic) c.cz = c.off ? 1e6 : c.z; // (c.z is world z; the road runs along +z so it doubles as distance)
    const z = this.z;
    const mine = this._blocked(z, -LANE, 30);
    let target = CRUISE;
    const lt = this.tLat;
    const canDecide = this.t > (this.decideAt || 0); // once committed to a lane, stick with it a moment
    if (this.tLat < 0) {
      // in our lane: something slow or roadworks ahead? pull out if the other lane is clear, otherwise sit behind it
      if (mine.car || mine.works) {
        if (canDecide && !this._oncomingNear(z, 58) && this._otherLaneFree(z)) this.tLat = LANE;
        else if (mine.car) target = Math.min(target, mine.car.v + Math.max(0, mine.car.cz - z - 9) * 0.8);
        else {
          const wz = this.works.reduce((m, w) => (w.lane === -LANE && w.z1 > z ? Math.min(m, w.z0 - z) : m), 99);
          target = Math.min(target, Math.max(0, (wz - 6) * 0.8));
        }
      }
    } else {
      // overtaking: duck back in once we're past, or right now if something's coming
      // (look as far ahead as the pull-out check does, so we don't pop back in and straight out again)
      const back = this._blocked(z - 10, -LANE, 42);
      if (canDecide && !back.car && !back.works) this.tLat = -LANE;
      else if (this._oncomingNear(z, 32)) { this.tLat = -LANE; target = Math.min(target, 6); }
    }
    if (this.tLat !== lt) this.decideAt = this.t + 2.5;
    this.sp += Math.max(-9 * dt, Math.min(5 * dt, target - this.sp));
    // lane changes ease in and out (a spring on the sideways speed) instead of snapping
    const want = Math.max(-2.6, Math.min(2.6, (this.tLat - this.lat) * 1.4));
    this.latV = (this.latV || 0) + (want - (this.latV || 0)) * (1 - Math.exp(-dt * 3));
    this.lat += this.latV * dt;
    // gentle drunk wobble on top
    const wob = Math.sin(this.t * 0.9) * 0.35 + Math.sin(this.t * 2.1) * 0.08;
    this.z += this.sp * dt;
    if (this.z > LEN - 30) { this.z = START; this.lat = this.tLat = -LANE; this.latV = 0; this._jump = true; }
    this._place(dt, wob);
    this.ch.update(dt);
  }

  _place(dt, wob = 0) {
    const p = side(this.z, this.lat + wob);
    this.x = p.x; this.y = 0;
    // face where we're actually going (road direction + sideways drift), smoothed so it never whips round
    const latSpeed = (this.latV || 0) + (Math.cos(this.t * 0.9) * 0.9 * 0.35 + Math.cos(this.t * 2.1) * 2.1 * 0.08);
    const want = roadYaw(this.z) + Math.atan2(latSpeed, Math.max(2, this.sp));
    if (dt === 0 || this._jump) { this.yaw = want; this._jump = false; }
    else this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * (1 - Math.exp(-dt * 6));
    // the moon and stars ride along with the cart (left where buildScenery put them they sat at the world's origin: a 70 m white ball you drove up to at the start of every lap)
    this.moon.position.set(p.x - 900, 1400, p.z + 2200);
    this.stars.position.set(p.x, 0, p.z);
    this.cart.position.set(p.x, 0, p.z);
    this.cart.rotation.set(0, this.yaw, Math.sin(this.t * 1.3 + 0.8) * 0.03);
    this.zPos = p.z;
    for (const w of this.cart.userData.wheels || []) w.rotation.x += this.sp * dt * 2.2;
    this.ch.steerAngle = animateCart(this.cart, this.yaw, this.sp, dt);
    const [sx, sz] = SEATS.driver, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.ch.root.position.set(p.x + sz * sy + sx * cy, SEAT_Y + 0.05 - 0.97, p.z + sz * cy - sx * sy);
    this.ch.root.rotation.y = this.yaw;
  }

  /** Where the camera should look. */
  focus() { return new THREE.Vector3(this.x, 0.9, this.zPos); }
  /** Chase camera: behind and a little to the left, so the cart sits on the right of the screen (menu is on the left). */
  cam() {
    // camera follows the road's direction (not the cart's wobble) so it stays steady
    const f = this.focus(), a = roadYaw(this.z), fx = Math.sin(a), fz = Math.cos(a);
    return {
      pos: new THREE.Vector3(f.x - fx * 9 + fz * 3.2, 3.6, f.z - fz * 9 - fx * 3.2),
      look: new THREE.Vector3(f.x + fx * 6 + fz * 2.4, 1.2, f.z + fz * 6 - fx * 2.4),
    };
  }

  dispose() {
    this.ch.dispose();
    this.group.traverse((o) => { if (o.isMesh || o.isPoints) o.geometry.dispose(); });
    this.group.parent?.remove(this.group);
  }
}
