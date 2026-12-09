// Golf ball physics: ballistic flight with drag, Magnus lift and wind; bouncing and rolling on the
// analytic terrain; trees, flagstick, cup capture; mini golf walls, moving obstacles and portals.
// The shooting client runs this simulation and broadcasts the resulting trajectory to everyone.
import { mulberry32 } from './noise.js';

export const SIDE_K = 0.06;

export const CLUBS = {
  driver: { id: 'driver', name: 'Driver', speed: 71, loft: 12.5, spin: 0.9, key: '1' },
  iron: { id: 'iron', name: '7 Iron', speed: 50, loft: 22, spin: 1.35, key: '2' },
  wedge: { id: 'wedge', name: 'Wedge', speed: 35, loft: 46, spin: 1.9, key: '3' },
  putter: { id: 'putter', name: 'Putter', speed: 9.0, loft: 0, spin: 0, key: '4' },
};
export const CLUB_ORDER = ['driver', 'iron', 'wedge', 'putter'];

// restitution, impact friction (fraction of tangential speed lost on bounce), rolling friction coefficient
export const SURFACES = {
  tee: { e: 0.3, imp: 0.34, roll: 0.26, lie: 1.0, label: 'Tee' },
  fairway: { e: 0.3, imp: 0.34, roll: 0.26, lie: 1.0, label: 'Fairway' },
  fringe: { e: 0.28, imp: 0.34, roll: 0.14, lie: 1.0, label: 'Fringe' },
  green: { e: 0.24, imp: 0.36, roll: 0.08, lie: 1.0, label: 'Green' },
  rough: { e: 0.22, imp: 0.42, roll: 0.34, lie: 0.85, label: 'Rough' },
  deep: { e: 0.18, imp: 0.55, roll: 0.55, lie: 0.72, label: 'Deep Rough' },
  waste: { e: 0.14, imp: 0.6, roll: 0.6, lie: 0.75, label: 'Desert' },
  beach: { e: 0.08, imp: 0.75, roll: 0.9, lie: 0.65, label: 'Beach' },
  sand: { e: 0.06, imp: 0.8, roll: 1.1, lie: 0.6, label: 'Bunker' },
  ob: { e: 0.2, imp: 0.5, roll: 0.5, lie: 0.8, label: 'Out of Bounds' },
  water: { e: 0, imp: 1, roll: 1, lie: 1, label: 'Water' },
  carpet: { e: 0.2, imp: 0.1, roll: 0.085, lie: 1.0, label: 'Carpet' },
  wall: { e: 0.75, imp: 0.1, roll: 0.1, lie: 1.0, label: 'Wall' },
};

const G = 9.81;
const DRAG = 0.0048;
const LIFT = 0.0034;
const DT = 1 / 240;
const SAMPLE_EVERY = 8; // 30 Hz output
export const FRAME_DT = DT * SAMPLE_EVERY;
export const CUP_R = 0.3;
export const BALL_R = 0.11;

export function lieMultiplier(surface, clubId) {
  const s = SURFACES[surface] || SURFACES.rough;
  if (clubId === 'putter') return surface === 'green' || surface === 'fringe' || surface === 'carpet' ? 1 : Math.max(0.75, s.lie);
  if (surface === 'sand' && clubId === 'wedge') return 0.85;
  return s.lie;
}

/**
 * Simulate a shot.
 * opts: { start:[x,y,z], yaw, club, power (0..1), spin (-1 topspin .. 1 backspin), wind:{x,z}, t0, preview, seed }
 * Returns { frames:number[] (x,y,z triples @30Hz), events:[[t,type,val]], final:{pos,surface,holed,penalty}, duration }
 */
export function simulateShot(field, opts) {
  const club = CLUBS[opts.club] || CLUBS.iron;
  const rnd = mulberry32(opts.seed || 12345);
  const mini = field.kind === 'mini';
  const startSurf = field.surface(opts.start[0], opts.start[2]);
  const lie = opts.lieOverride != null ? opts.lieOverride : lieMultiplier(startSurf, club.id);
  const spinAdj = opts.spin || 0;
  const loftDeg = club.loft + (club.id === 'putter' ? 0 : spinAdj * 3.5);
  const loft = (loftDeg * Math.PI) / 180;
  // boost: Liquid Courage from the beers (full swings only; no real cap, the 3x is just a sanity guard)
  const boost = club.id === 'putter' || mini ? 1 : Math.max(0.85, Math.min(3, opts.boost || 1)); // <1: hungover
  const speed = club.speed * Math.max(0, Math.min(1, opts.power)) * lie * (mini ? 0.62 : 1) * boost;
  const dx = Math.sin(opts.yaw), dz = Math.cos(opts.yaw);
  let px = opts.start[0], pz = opts.start[2];
  let py = Math.max(opts.start[1], field.height(px, pz));
  let vx = dx * Math.cos(loft) * speed, vz = dz * Math.cos(loft) * speed, vy = Math.sin(loft) * speed;
  let spin = club.spin * (1 + 0.6 * spinAdj) * (club.id === 'putter' ? 0 : 1);
  // sidespin from a mistimed swing: > 0 curves right (slice), < 0 curves left (hook)
  let side = club.id === 'putter' ? 0 : Math.max(-1, Math.min(1, opts.side || 0));
  const wind = opts.preview || mini ? { x: 0, z: 0 } : opts.wind || { x: 0, z: 0 };
  const t0 = opts.t0 || 0;

  const frames = [round(px), round(py), round(pz)];
  const events = [];
  const nrm = { x: 0, y: 1, z: 0 };
  let t = 0, step = 0;
  let airborne = vy > 0.01;
  let landed = false;
  let restTimer = 0;
  let result = null;
  let lastBounceT = -1;
  let lipped = false;
  const inCanopy = new Set();
  const pin = field.pin;
  let firstLand = null;
  const arc = opts.preview ? [] : null;
  let lastPortal = -10;
  let rollEventT = -1;
  // Backspin that survives the landing: while the ball is on the ground it brakes the ball along its
  // landing direction and, if there's enough left, pulls it back toward the player ("checks and sucks back").
  // > 0 backspin, < 0 topspin (extra release). Wedges spin most; the Spin setting scales it a lot.
  const SPIN_GRIP = { green: 1, fringe: 0.85, fairway: 0.6, tee: 0.6, rough: 0.2, deep: 0.08, sand: 0, beach: 0, waste: 0.1 };
  let gSpin = 0, gDirX = 0, gDirZ = 0, gSet = false;
  const baseSpin = { driver: 0.15, iron: 0.6, wedge: 1.15, putter: 0 }[club.id] || 0;
  const startSpin = mini || club.id === 'putter' ? 0 : baseSpin * (1 + 1.25 * spinAdj) * (0.45 + 0.55 * Math.max(0, Math.min(1, opts.power))) - (spinAdj < 0 ? 0.25 * -spinAdj : 0);

  const maxT = opts.preview ? 12 : 30;
  while (t < maxT) {
    step++;
    t += DT;
    // ---- forces
    if (airborne) {
      const rx = vx - wind.x, ry = vy, rz = vz - wind.z;
      const sp = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1e-6;
      vx += -DRAG * sp * rx * DT;
      vy += -DRAG * sp * ry * DT;
      vz += -DRAG * sp * rz * DT;
      if (spin > 0.01) {
        // lift perpendicular to velocity, in the vertical plane
        const hx = rx / sp, hy = ry / sp, hz = rz / sp;
        let lx = -hy * hx, ly = 1 - hy * hy, lz = -hy * hz;
        const ll = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1;
        const f = LIFT * spin * sp * sp;
        vx += (lx / ll) * f * DT; vy += (ly / ll) * f * DT; vz += (lz / ll) * f * DT;
        spin *= Math.exp(-DT / 6);
      }
      if (side) {
        // sideways Magnus force, perpendicular to the horizontal velocity
        const vh = Math.hypot(vx, vz) || 1e-6;
        const f = SIDE_K * side * sp;
        const ox = vx;
        vx += (-vz / vh) * f * DT; vz += (ox / vh) * f * DT;
        side *= Math.exp(-DT / 5);
      }
    }
    vy -= G * DT;
    px += vx * DT; py += vy * DT; pz += vz * DT;

    // ---- trees
    if (!mini && field.trees.length) {
      for (const tr of field.treesNear(px, pz)) {
        const ddx = px - tr.x, ddz = pz - tr.z;
        const hd2 = ddx * ddx + ddz * ddz;
        if (tr.trunkR > 0 && py < tr.y + tr.trunkH + 0.2 && hd2 < (tr.trunkR + 0.06) ** 2) {
          const hd = Math.sqrt(hd2) || 1e-4;
          const nx = ddx / hd, nz = ddz / hd;
          const vn = vx * nx + vz * nz;
          if (vn < 0) {
            vx -= 1.45 * vn * nx; vz -= 1.45 * vn * nz;
            vx *= 0.7; vz *= 0.7;
            events.push([t, 'wood', Math.min(1, -vn / 20)]);
          }
          px = tr.x + nx * (tr.trunkR + 0.07); pz = tr.z + nz * (tr.trunkR + 0.07);
        }
        if (tr.canopyR > 0) {
          const dy = (py - (tr.y + tr.canopyY)) / (tr.canopyR * 0.8);
          const inside = hd2 / (tr.canopyR * tr.canopyR) + dy * dy < 1;
          if (inside) {
            const k = Math.exp(-tr.damp * DT);
            vx *= k; vy *= k; vz *= k;
            vx += (rnd() - 0.5) * 3 * DT * tr.damp; vz += (rnd() - 0.5) * 3 * DT * tr.damp;
            if (!inCanopy.has(tr)) { inCanopy.add(tr); events.push([t, 'leaves', 1]); }
            airborne = true;
          } else inCanopy.delete(tr);
        }
      }
    }

    // ---- mini golf walls & obstacles
    if (mini) {
      const tt = t0 + t;
      const s = field.solid(px, pz, tt);
      if (s > -BALL_R) {
        const e = 0.02;
        let gx = field.solid(px + e, pz, tt) - field.solid(px - e, pz, tt);
        let gz = field.solid(px, pz + e, tt) - field.solid(px, pz - e, tt);
        const gl = Math.hypot(gx, gz) || 1;
        gx /= gl; gz /= gl;
        const vn = vx * gx + vz * gz;
        // obstacle approach speed (moving walls)
        const ds = (field.solid(px, pz, tt + 0.01) - s) / 0.01;
        let bumper = false;
        for (const o of field.obstacles) if (o.type === 'bumper' && Math.hypot(px - o.x, pz - o.z) < o.r + BALL_R + 0.05) bumper = true;
        if (vn > -Math.max(0, ds)) {
          const rest = bumper ? 1.15 : 0.72;
          let nvn = -vn * rest;
          if (ds > 0) nvn = Math.min(nvn, -ds * 1.3 - 0.5);
          vx += (nvn - vn) * gx; vz += (nvn - vn) * gz;
          if (Math.abs(vn) > 0.3 || ds > 0.2) events.push([t, bumper ? 'bumper' : 'wall', Math.min(1, Math.abs(vn) / 6 + 0.2)]);
        }
        px -= gx * (s + BALL_R + 0.002); pz -= gz * (s + BALL_R + 0.002);
      }
      for (const p of field.portals) {
        if (t - lastPortal > 0.5 && Math.hypot(px - p.a[0], pz - p.a[1]) < p.r) {
          const sp = Math.max(1.5, Math.hypot(vx, vz));
          px = p.b[0]; pz = p.b[1];
          vx = p.dir[0] * sp; vz = p.dir[1] * sp;
          lastPortal = t;
          events.push([t, 'portal', 1]);
          frames.push(round(px), round(field.height(px, pz)), round(pz)); // teleport marker frame
        }
      }
    }

    // ---- flagstick
    const pdx = px - pin.x, pdz = pz - pin.z;
    const pd = Math.sqrt(pdx * pdx + pdz * pdz);
    if (!mini && airborne && pd < 0.09 && py < pin.y + 2.6 && py > pin.y + 0.2) {
      const nx = pdx / (pd || 1e-3), nz = pdz / (pd || 1e-3);
      const vn = vx * nx + vz * nz;
      if (vn < 0) { vx -= 1.3 * vn * nx; vz -= 1.3 * vn * nz; vx *= 0.35; vz *= 0.35; events.push([t, 'pole', 1]); }
    }

    // ---- ground contact
    const gh = field.height(px, pz);
    if (py <= gh) {
      const surf = field.surface(px, pz);
      if (surf === 'water' && !mini) {
        events.push([t, 'splash', 1]);
        const wl = field.waterLevelAt(px, pz);
        if (opts.preview && !firstLand) firstLand = [px, wl, pz];
        result = { pos: [px, wl, pz], surface: 'water', holed: false, penalty: 'water' };
        frames.push(round(px), round(wl - 0.3), round(pz));
        break;
      }
      field.normal(px, pz, nrm);
      const vn = vx * nrm.x + vy * nrm.y + vz * nrm.z;
      const S = SURFACES[surf] || SURFACES.rough;
      if (opts.preview && !firstLand && airborne) {
        firstLand = [px, gh, pz];
        break;
      }
      if (!gSet && !opts.preview) {
        gSet = true;
        const hl = Math.hypot(vx, vz) || 1;
        gDirX = vx / hl; gDirZ = vz / hl;
        gSpin = startSpin * Math.min(1, Math.hypot(vx, vy, vz) / 18); // soft landings keep less bite
      }
      if (vn < 0) {
        const tx = vx - vn * nrm.x, ty = vy - vn * nrm.y, tz = vz - vn * nrm.z;
        if (-vn > 1.6) {
          // bounce
          let keep = 1 - S.imp;
          if (spin > 0.2 && (surf === 'green' || surf === 'fringe')) keep -= Math.min(0.55, spin * 0.28);
          keep = Math.max(-0.15, keep);
          vx = tx * keep - S.e * vn * nrm.x;
          vy = ty * keep - S.e * vn * nrm.y;
          vz = tz * keep - S.e * vn * nrm.z;
          spin *= 0.45;
          if (t - lastBounceT > 0.08) events.push([t, surf === 'sand' || surf === 'beach' ? 'sand' : 'bounce', Math.min(1, -vn / 25)]);
          lastBounceT = t;
          if (!landed) { landed = true; firstLand = firstLand || [px, gh, pz]; }
        } else {
          vx = tx; vy = ty; vz = tz;
        }
      }
      py = gh;
      airborne = false;
    } else if (py > gh + 0.02) {
      airborne = true;
    }

    // ---- rolling friction & rest
    if (!airborne && py <= gh + 0.02) {
      const surf = field.surface(px, pz);
      const S = SURFACES[surf] || SURFACES.rough;
      const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
      const dec = S.roll * G * DT * (sp < 1 ? 1.4 : 1);
      if (sp <= dec) { vx = 0; vy = 0; vz = 0; }
      else { const k = (sp - dec) / sp; vx *= k; vy *= k; vz *= k; }
      let spinPull = 0;
      if (gSpin !== 0) {
        const grip = SPIN_GRIP[surf] ?? 0.3;
        spinPull = gSpin * 5.5 * grip; // m/s^2 back toward the player (negative = forward release)
        // spin can only drag the ball back so fast (once it's rolling backward the spin is spent)
        const along = vx * gDirX + vz * gDirZ;
        if (spinPull > 0 && along < -Math.min(2.2, gSpin * 1.3)) spinPull = 0;
        vx -= gDirX * spinPull * DT;
        vz -= gDirZ * spinPull * DT;
        // spin wears off with contact (faster on grabby surfaces)
        const wear = DT * (0.75 + grip * 0.35) * (along < 0 ? 4 : 1); // once it's coming back, the spin is quickly used up
        gSpin = gSpin > 0 ? Math.max(0, gSpin - wear) : Math.min(0, gSpin + wear);
      }
      if (!landed) landed = true;
      if (sp > 0.5 && t - rollEventT > 0.4) { rollEventT = t; events.push([t, 'roll', Math.min(1, sp / 12)]); }
      field.normal(px, pz, nrm);
      const slope = Math.sqrt(1 - nrm.y * nrm.y) * G;
      if (sp < 0.09 && slope < S.roll * G * 1.6 + 0.12 && Math.abs(spinPull) < S.roll * G * 1.2) restTimer += DT; else restTimer = 0;
      if (restTimer > 0.15) {
        result = { pos: [px, gh, pz], surface: surf, holed: false, penalty: null };
        break;
      }
      // ---- cup
      if (pd < CUP_R && !lipped) {
        const hs = Math.sqrt(vx * vx + vz * vz);
        if (hs < (mini ? 3.6 : 4.2)) {
          events.push([t, 'cup', 1]);
          sinkFrames(frames, px, py, pz, pin);
          result = { pos: [pin.x, pin.y, pin.z], surface: 'cup', holed: true, penalty: null };
          break;
        } else if (hs < 7) {
          // lip out: deflect & slow
          const ang = (rnd() - 0.5) * 1.2;
          const c = Math.cos(ang), s2 = Math.sin(ang);
          const nvx = vx * c - vz * s2, nvz = vx * s2 + vz * c;
          vx = nvx * 0.6; vz = nvz * 0.6; vy = 1.2;
          lipped = true;
          events.push([t, 'lip', 1]);
        }
      }
      if (pd > CUP_R * 2) lipped = false;
    } else if (pd < CUP_R * 0.9 && py < pin.y + 0.25 && vy < 0) {
      // dunk straight in
      const hs = Math.sqrt(vx * vx + vz * vz);
      if (hs < 9) {
        events.push([t, 'cup', 1]);
        sinkFrames(frames, px, py, pz, pin);
        result = { pos: [pin.x, pin.y, pin.z], surface: 'cup', holed: true, penalty: null };
        break;
      }
    }

    if (opts.preview && arc && step % 6 === 0) arc.push(px, py, pz);

    // ---- out of bounds checks
    const b = field.playBounds;
    if (!mini && (px < b.minX - 30 || px > b.maxX + 30 || pz < b.minZ - 30 || pz > b.maxZ + 30 || py < -60)) {
      result = { pos: [px, py, pz], surface: 'ob', holed: false, penalty: 'ob' };
      break;
    }
    if (step % SAMPLE_EVERY === 0) frames.push(round(px), round(py), round(pz));
  }

  if (opts.preview) return { arc: arc || [], land: firstLand || [px, py, pz] };

  if (!result) {
    const gh = field.height(px, pz);
    const surf = field.surface(px, pz);
    result = { pos: [px, gh, pz], surface: surf, holed: false, penalty: null };
  }
  if (!result.holed && !result.penalty && result.surface === 'ob') result.penalty = 'ob';
  if (mini && !result.holed && field.regionSD(result.pos[0], result.pos[2]) > 0) result.penalty = 'ob';
  if (!result.holed) frames.push(round(result.pos[0]), round(result.pos[1]), round(result.pos[2]));
  result.pos = result.pos.map(round);
  const duration = (frames.length / 3) * FRAME_DT;
  return { frames, events: events.map((e) => [round(e[0]), e[1], round(e[2])]), final: result, duration, carry: firstLand ? Math.hypot(firstLand[0] - opts.start[0], firstLand[2] - opts.start[2]) : 0 };
}

function sinkFrames(frames, px, py, pz, pin) {
  for (let i = 1; i <= 8; i++) {
    const k = i / 8;
    frames.push(round(px + (pin.x - px) * k), round(py - 0.28 * k), round(pz + (pin.z - pz) * k));
  }
}

function round(v) {
  return Math.round(v * 100) / 100;
}

/** Estimate roll distance on flat green for a putt at given power (for the HUD). */
export function estimatePutt(power, surface = 'green', mini = false) {
  const v = CLUBS.putter.speed * power * (mini ? 0.62 : 1);
  const mu = (SURFACES[surface] || SURFACES.green).roll * G;
  return (v * v) / (2 * mu);
}
