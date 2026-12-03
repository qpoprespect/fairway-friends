import { getField } from '../shared/field.js';
import { simulateShot, CLUBS } from '../shared/physics.js';
const f = getField('country', 0);
const t0=performance.now();
for (const c of Object.keys(CLUBS)) {
  for (const p of [1, 0.5]) {
    const start = c==='putter' ? [f.greenC.x, f.height(f.greenC.x, f.greenC.z-10), f.greenC.z-10] : [f.tee.x, f.tee.y, f.tee.z];
    const r = simulateShot(f, { start, yaw: Math.atan2(f.pin.x-start[0], f.pin.z-start[2]), club: c, power: p, spin: 0, wind:{x:0,z:0}, seed: 1 });
    const d = Math.hypot(r.final.pos[0]-start[0], r.final.pos[2]-start[2]);
    console.log(c, p, 'carry', r.carry.toFixed(1), 'total', d.toFixed(1), 'dur', r.duration.toFixed(1), r.final.surface, r.final.holed);
  }
}
console.log('ms', (performance.now()-t0).toFixed(0), 'trees', f.trees.length);
