// Main menu backdrop: your golfer, hammered, driving the golf cart home at night - weaving, tailgating,
// swinging out into the oncoming lane to get past slow cars and roadworks, then ducking back in.
// Built from the same road/houses/traffic as Driving mode, but light: fewer trees, no real lights.
import * as THREE from 'three';
import { Character } from './character.js';
import { buildCart, SEATS, SEAT_Y } from './roam.js';
import { buildScenery, placeTraffic, side, roadYaw, rng, glowSprite, beamMesh, LEN, LANE, HALF, NIGHT_SKY } from './race.js';

const CRUISE = 15; // m/s
const START = -60;

export class MenuDrive {
  constructor(world, cosmetics, color) {
    this.world = world;
    world.clearHole();
    world.field = null;
    world.applyTheme({ ...(world.course || {}), sky: { ...NIGHT_SKY, sunI: 0.9, hemiI: 0.45, fogD: 0.004 } });
    const grp = (this.group = new THREE.Group());
    world.scene.add(grp);
    const seed = (Math.random() * 1e9) | 0;
    buildScenery(this, grp, rng(seed), seed, { trees: 110 });
    if (this.homeSign) this.homeSign.visible = false; // (it would float over the menu buttons)
    // the cart, with fake headlights (sprites, no real light = cheap)
    this.cart = buildCart('#f4f4ee', color);
    const hl = glowSprite('#fff2c4', 1.2, 0.9); hl.position.set(0, 0.7, 1.2); this.cart.add(hl);
    this.cart.add(beamMesh(2.6, 6, 6.5, 0.3));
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
    if (this.tLat < 0) {
      // in our lane: something slow or roadworks ahead? pull out if the other lane is clear, otherwise sit behind it
      if (mine.car || mine.works) {
        if (!this._oncomingNear(z, 75) && !this._blocked(z, LANE, 30).works) this.tLat = LANE;
        else if (mine.car) target = Math.min(target, mine.car.v + Math.max(0, mine.car.cz - z - 9) * 0.8);
        else {
          const wz = this.works.reduce((m, w) => (w.lane === -LANE && w.z1 > z ? Math.min(m, w.z0 - z) : m), 99);
          target = Math.min(target, Math.max(0, (wz - 6) * 0.8));
        }
      }
    } else {
      // overtaking: duck back in once we're past, or right now if something's coming
      const back = this._blocked(z - 10, -LANE, 22);
      if (!back.car && !back.works) this.tLat = -LANE;
      else if (this._oncomingNear(z, 32)) { this.tLat = -LANE; target = Math.min(target, 6); }
    }
    this.sp += Math.max(-14 * dt, Math.min(6 * dt, target - this.sp));
    // drunk wobble on top of the lane
    const wob = Math.sin(this.t * 1.3) * 0.45 + Math.sin(this.t * 3.4) * 0.12;
    this.lat += Math.max(-3.2 * dt, Math.min(3.2 * dt, this.tLat - this.lat));
    this.z += this.sp * dt;
    if (this.z > LEN - 30) { this.z = START; this.lat = this.tLat = -LANE; }
    this._place(dt, wob);
    this.ch.update(dt);
  }

  _place(dt, wob = 0) {
    const p = side(this.z, this.lat + wob), q = side(this.z + 1.5, this.tLat * 0.5 + this.lat * 0.5 + wob);
    this.x = p.x; this.y = 0; 
    this.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    this.cart.position.set(p.x, 0, p.z);
    this.cart.rotation.set(0, this.yaw, Math.sin(this.t * 1.3 + 0.8) * 0.03);
    this.zPos = p.z;
    for (const w of this.cart.userData.wheels || []) w.rotation.x += this.sp * dt * 2.2;
    const [sx, sz] = SEATS.driver, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.ch.root.position.set(p.x + sz * sy + sx * cy, SEAT_Y + 0.05 - 0.97, p.z + sz * cy - sx * sy);
    this.ch.root.rotation.y = this.yaw;
  }

  /** Where the camera should look. */
  focus() { return new THREE.Vector3(this.x, 0.9, this.zPos); }
  /** Chase camera: behind and a little to the left, so the cart sits on the right of the screen (menu is on the left). */
  cam() {
    const f = this.focus(), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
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
