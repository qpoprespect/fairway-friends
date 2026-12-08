// Procedural walk / jog / sprint cycle for the golfers' legs. Pure maths (no three.js) so it can be tested on its own.
//
// How it works, in words: a stride is one full cycle of one leg (0..1). The right leg's foot strikes the ground at 0, the left at 0.5.
// While a foot is on the ground it does NOT slide: it is pinned to a point that moves backwards under the hips at exactly the body's
// speed, and a two-bone IK solve finds the thigh and knee angles that put the ankle there. The hip height falls out of that (the
// body rises over the planted leg and sinks as the legs spread, like a real inverted pendulum). The swinging leg flies from the
// toe-off pose to the next heel-strike pose with a knee bend that clears the ground. Ankles roll heel-to-toe.
// Faster speeds get a shorter ground-contact share, a longer contact length, bigger knee lift, a quicker cadence and (for the
// caller) more forward lean and arm drive, so walking, jogging and sprinting read as three different gaits.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// the speed breakpoints (m/s) every table below is sampled at
const SPD = [0.6, 2.2, 4.6, 7.8, 11];
const TAB = {
  cadence: [1.8, 2.6, 2.95, 3.35, 3.65], // steps per second
  duty: [0.64, 0.56, 0.3, 0.22, 0.2], // share of the stride a foot is on the ground
  kEnd: [0.995, 0.995, 0.99, 0.985, 0.98], // leg length (share of full) at heel-strike and toe-off ...
  kMid: [0.995, 0.99, 0.965, 0.94, 0.93], // ... and at mid-stance, where the knee gives a little
  push: [0.2, 0.42, 0.62, 0.78, 0.85], // ankle roll (toes down) at toe-off
  clear: [0.05, 0.12, 0.22, 0.32, 0.36], // how high the swinging ankle gets above the ground (heel kick)
};
export function gaitParams(v) {
  const a = Math.abs(v), P = { v: a };
  let i = 0;
  while (i < SPD.length - 2 && a > SPD[i + 1]) i++;
  const t = clamp((a - SPD[i]) / (SPD[i + 1] - SPD[i]), 0, 1);
  for (const k of Object.keys(TAB)) P[k] = lerp(TAB[k][i], TAB[k][i + 1], t);
  P.lean = 0.01 + 0.26 * sstep(1.5, 8.5, a);      // forward lean of the torso (rad)
  P.arm = 0.3 + 0.7 * sstep(0.5, 6.5, a);         // arm swing amount, 0.3 = easy walk
  P.contactLen = a * P.duty * 2 / P.cadence;      // metres the body travels while one foot is down
  return P;
}

/** ankle height above the sole's contact point when the foot is rolled by `a` (toes down positive) */
function ankleHeight(L, a) { return L.hA * Math.cos(a) + (a > 0 ? L.lf * Math.sin(a) : L.lh * Math.sin(-a)); }

/** Two-bone leg IK in the side plane. (z, drop) is the ankle relative to the hip (z forward, drop positive down).
 *  Returns the thigh's forward angle and the knee's backward flexion. The knee always points forward. */
function legIK(L, z, drop) {
  const d = clamp(Math.hypot(z, drop), 0.2, (L.Lt + L.Ls) * 0.9995);
  const cg = clamp((L.Lt * L.Lt + L.Ls * L.Ls - d * d) / (2 * L.Lt * L.Ls), -1, 1);
  const K = Math.PI - Math.acos(cg);
  const cd = clamp((L.Lt * L.Lt + d * d - L.Ls * L.Ls) / (2 * L.Lt * d), -1, 1);
  const th = Math.atan2(z, drop) + Math.acos(cd);
  return { th, K };
}
/** where the ankle is for a given thigh angle / knee flexion (z forward, drop down) */
function legFK(L, th, K) { return { z: L.Lt * Math.sin(th) + L.Ls * Math.sin(th - K), drop: L.Lt * Math.cos(th) + L.Ls * Math.cos(th - K) }; }

function ankleStance(u, push) { return -0.14 * (1 - clamp(u / 0.18, 0, 1)) ** 2 + push * Math.pow(clamp((u - 0.55) / 0.45, 0, 1), 2); }
function ankleSwing(w, push) { return push * Math.pow(1 - w, 2.4) - 0.14 * Math.pow(w, 3); }

/**
 * Solve the legs at stride phase g (0..1, right foot strikes at 0) for speed v.
 * L = { Lt, Ls, hA, lf, lh }: thigh and shin length, ankle height standing, foot length ahead of / behind the ankle.
 * Returns { hipY (hip joint height above the ground), legs: [right, left] each { th, K, a, stance (0..1 or -1 while swinging) } }.
 */
export function gaitSolve(g, v, L, P = gaitParams(v)) {
  const s = P.duty, D = P.contactLen, Lmax = L.Lt + L.Ls;
  const zf = D / 2, zb = -D / 2; // contact point relative to the hips at strike / toe-off
  const out = { hipY: 0, legs: [] };
  const q = [((g % 1) + 1) % 1, (((g + 0.5) % 1) + 1) % 1];
  // hip height supported by a leg `u` of the way through its stance
  const supportH = (u) => {
    const z = lerp(zf, zb, u), a = ankleStance(u, P.push);
    const kap = lerp(P.kEnd, P.kMid, Math.sin(Math.PI * clamp(u, 0, 1)));
    return Math.sqrt(Math.max(0.01, (Lmax * kap) ** 2 - z * z)) + ankleHeight(L, a);
  };
  // the hip height the planted leg(s) allow at phase gg; in a running flight phase, ride between the stances with a little lift
  const rawHip = (gg) => {
    const qs = [((gg % 1) + 1) % 1, (((gg + 0.5) % 1) + 1) % 1];
    const ds = qs.filter((qq) => qq < s).map((qq) => supportH(qq / s));
    if (ds.length) return Math.min(...ds);
    const w = qs.map((qq) => (qq - s) / (0.5 - s)).filter((x) => x >= 0 && x <= 1.0001)[0] ?? 0.5;
    const tf = (0.5 - s) * 2 / P.cadence; // flight time (s)
    return lerp(supportH(1), supportH(0), sstep(0, 1, w)) + Math.min(0.1, 9.8 * tf * tf / 8) * Math.sin(Math.PI * w);
  };
  // smooth the hand-over between legs a little so the pelvis never snaps
  const NS = 9, WIN = 0.1;
  const hipAt = (gg) => { let h = 0; for (let i = 0; i < NS; i++) h += rawHip(gg + (i / (NS - 1) - 0.5) * WIN) / NS; return h; };
  const hipH = hipAt(g) - (P.dip || 0); // (P.dip: the caller sags the hips, e.g. a drunk lurch: the planted knees bend to match)
  out.hipY = hipH;
  for (let i = 0; i < 2; i++) {
    const qq = q[i];
    let th, K, a, stance = -1;
    if (qq < s) {
      // planted: ankle pinned to the sliding contact point
      const u = qq / s, z = lerp(zf, zb, u);
      a = ankleStance(u, P.push);
      const r = legIK(L, z, hipH - ankleHeight(L, a));
      th = r.th; K = r.K; stance = u;
    } else {
      // swinging: the ankle flies from the toe-off point to the next strike point, lifted off the ground in between
      // (the knee bend falls straight out of the IK; the lift is the heel-kick)
      const w = (qq - s) / (1 - s);
      a = ankleSwing(w, P.push);
      const ez = sstep(0, 1, Math.pow(w, 1.45)); // the foot trails behind the knee, then whips forward
      const z = lerp(zb, zf, ez), lift = P.clear * Math.pow(Math.sin(Math.PI * Math.pow(w, 0.75)), 1.2);
      const r = legIK(L, z, hipH - ankleHeight(L, a) - lift);
      th = r.th; K = r.K;
    }
    out.legs.push({ th, K, a, stance });
  }
  return out;
}
