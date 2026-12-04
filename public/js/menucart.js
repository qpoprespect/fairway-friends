// Main menu backdrop: your golfer, hammered, swerving a golf cart around the course.
// Every so often he pulls over, hops out, throws up, and gets back in.
import * as THREE from 'three';
import { Character } from './character.js';
import { buildCart, SEATS, SEAT_Y } from './roam.js';
import { Particles } from './game.js';

const SPEED = 8; // m/s
const DRIVE_FOR = 6.5, STOP_FOR = 0.7, PUKE_FOR = 3.9, BOARD_FOR = 0.5;

export class MenuCart {
  constructor(scene, field, cosmetics, color = '#e94b4b') {
    this.field = field;
    this.cart = buildCart(color, '#ffffff');
    scene.add(this.cart);
    this.ch = new Character(cosmetics);
    this.ch.setDrunk(0.75, true);
    this.ch.driving = true;
    this.ch.setState('sit');
    scene.add(this.ch.root);
    this.fx = new Particles(scene, 0.12, 700);
    // an oval loop over the middle of the hole
    const mid = field.pointAt(field.length * 0.45);
    const dl = Math.hypot(mid.dx, mid.dz) || 1;
    this.mid = mid;
    this.d = { x: mid.dx / dl, z: mid.dz / dl };
    this.n = { x: -this.d.z, z: this.d.x };
    this.A = Math.min(60, field.length * 0.3);
    this.B = 12;
    this.u = Math.random() * Math.PI * 2;
    this.sp = SPEED;
    this.phase = 'drive';
    this.timer = 2.5; // first puke comes quickly so you see it
    this.t = 0;
    this.yaw = 0;
    this.x = 0; this.z = 0; this.y = 0;
    this._place(0);
  }

  _ground(x, z) {
    const f = this.field, h = f.height(x, z);
    return f.surface(x, z) === 'water' && f.waterLevelAt ? Math.max(h, f.waterLevelAt(x, z) + 0.05) : h;
  }
  _at(u) {
    return {
      x: this.mid.x + this.d.x * this.A * Math.cos(u) + this.n.x * this.B * Math.sin(u),
      z: this.mid.z + this.d.z * this.A * Math.cos(u) + this.n.z * this.B * Math.sin(u),
    };
  }

  _place(dt) {
    const p = this._at(this.u), q = this._at(this.u + 0.01);
    // drunk steering: the cart weaves around the line
    const weave = this.phase === 'drive' ? Math.sin(this.t * 1.4) * 0.22 + Math.sin(this.t * 3.1) * 0.08 : 0;
    const yaw = Math.atan2(q.x - p.x, q.z - p.z) + weave;
    const side = Math.sin(this.t * 1.4 - 0.6) * 1.4 * (this.phase === 'drive' ? 1 : 0.2);
    this.x = p.x + this.n.x * side; this.z = p.z + this.n.z * side;
    this.yaw = yaw;
    this.y = this._ground(this.x, this.z);
    this.cart.position.set(this.x, this.y, this.z);
    this.cart.rotation.set(0, yaw, 0);
    for (const w of this.cart.userData.wheels || []) w.rotation.x += this.sp * dt * 2.2;
  }

  _seat() {
    const [sx, sz] = SEATS.driver, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    this.ch.root.position.set(this.x + sz * sy + sx * cy, this.y + SEAT_Y + 0.05 - 0.97, this.z + sz * cy - sx * sy);
    this.ch.root.rotation.y = this.yaw;
  }

  update(dt) {
    this.t += dt;
    this.timer += dt;
    const R = (this.A + this.B) / 2;
    if (this.phase === 'drive') {
      this.sp += (SPEED - this.sp) * Math.min(1, dt * 1.5);
      if (this.timer > DRIVE_FOR) { this.phase = 'stop'; this.timer = 0; }
    } else if (this.phase === 'stop') {
      this.sp = Math.max(0, this.sp - dt * SPEED / STOP_FOR);
      if (this.timer > STOP_FOR) {
        // hop out on the driver's side, turn away from the cart and let it go
        this.phase = 'puke'; this.timer = 0; this.sp = 0;
        const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
        const ox = this.x + 1.25 * cy, oz = this.z - 1.25 * sy;
        this.ch.driving = false;
        this.ch.root.position.set(ox, this._ground(ox, oz), oz);
        this.ch.root.rotation.y = Math.atan2(cy, -sy);
        this.ch.puke(() => {
          const m = this.ch.mouthWorld();
          const fwd = new THREE.Vector3(Math.sin(this.ch.root.rotation.y), 0, Math.cos(this.ch.root.rotation.y));
          for (let i = 0; i < 4; i++) this.fx.emit(m.clone().addScaledVector(fwd, 0.05 + i * 0.04), 16, { speed: 0.9, up: -0.6, colors: ['#9bbf2f', '#b8c94a', '#c9a640', '#7d9a26', '#d8cf6a'], life: 1.3, gravity: 9, drag: 0.6, spread: 0.3 });
        });
      }
    } else if (this.phase === 'puke') {
      if (this.timer > PUKE_FOR) { this.phase = 'board'; this.timer = 0; this.ch.driving = true; this.ch.setState('sit'); }
    } else if (this.phase === 'board') {
      if (this.timer > BOARD_FOR) { this.phase = 'drive'; this.timer = 0; }
    }
    this.u += (this.sp / R) * dt;
    this._place(dt);
    if (this.phase !== 'puke') this._seat();
    this.ch.update(dt);
    this.fx.update(dt);
  }

  /** Where the camera should look. */
  focus() { return new THREE.Vector3(this.x, this.y + 0.9, this.z); }

  dispose() {
    this.cart.parent?.remove(this.cart);
    this.ch.dispose();
    this.fx.dispose();
  }
}
