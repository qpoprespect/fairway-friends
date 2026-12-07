// Something for shiny metal to reflect. Without an environment, metallic materials (club heads, chrome, hubcaps)
// only catch the sun and render near-black. A tiny painted sky-and-ground panorama is enough to make them read as metal,
// and it's repainted from each course's own sky, so chrome reflects a bright blue day, a warm desert haze, or a starry
// night with a few lamps, instead of the same daylight everywhere.
import * as THREE from 'three';

const W = 256, H = 128;
let TEX = null, CANVAS = null;

const col = (hex) => new THREE.Color(hex);
const mix = (a, b, t) => col(a).lerp(col(b), t).getStyle();
const dim = (a, k) => col(a).multiplyScalar(k).getStyle();

function ensure() {
  if (TEX) return TEX;
  CANVAS = document.createElement('canvas');
  CANVAS.width = W; CANVAS.height = H;
  TEX = new THREE.CanvasTexture(CANVAS);
  TEX.mapping = THREE.EquirectangularReflectionMapping;
  TEX.colorSpace = THREE.SRGBColorSpace;
  paint({ top: '#2b86e3', horizon: '#c9ecff', sun: '#fff4d6', hemiGround: '#6f8f4f', stars: false }, [0.45, 0.62, -0.35]);
  return TEX;
}

/** Repaint the panorama from a course's sky (see COURSES[...].sky) and the sun/moon direction. */
function paint(sky, sunDir) {
  const g = CANVAS.getContext('2d');
  const night = !!sky.stars;
  const ground = sky.hemiGround || '#556b2f';
  const grad = g.createLinearGradient(0, 0, 0, H);
  if (night) {
    grad.addColorStop(0, sky.top); grad.addColorStop(0.3, mix(sky.top, sky.horizon, 0.55)); grad.addColorStop(0.49, mix(sky.horizon, '#6f88cf', 0.25));
    grad.addColorStop(0.5, dim(ground, 0.8)); grad.addColorStop(0.6, dim(ground, 0.45)); grad.addColorStop(1, dim(ground, 0.18));
  } else {
    grad.addColorStop(0, mix(sky.top, '#ffffff', 0.18)); grad.addColorStop(0.32, mix(sky.horizon, sky.top, 0.3)); grad.addColorStop(0.49, mix(sky.horizon, '#ffffff', 0.55));
    grad.addColorStop(0.5, mix(ground, sky.horizon, 0.5)); grad.addColorStop(0.58, ground); grad.addColorStop(1, dim(ground, 0.45));
  }
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  // the sun (or moon) where it really is
  const d = new THREE.Vector3(...sunDir).normalize();
  const sx = (Math.atan2(d.z, d.x) / (Math.PI * 2) + 0.5) * W, sy = (0.5 - Math.asin(Math.min(1, Math.max(-1, d.y))) / Math.PI) * H;
  const r = night ? 14 : 26, c = col(sky.sun || '#ffffff').getStyle();
  const sun = g.createRadialGradient(sx, sy, 0, sx, sy, r);
  sun.addColorStop(0, night ? c : 'rgba(255,255,255,1)'); sun.addColorStop(1, 'rgba(255,255,255,0)');
  g.globalAlpha = night ? 0.9 : 1; g.fillStyle = sun; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
  if (night) {
    // a sprinkle of stars, and the warm course lamps along the horizon: little glints on the metal
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    g.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 40; i++) g.fillRect(Math.floor(rnd() * W), Math.floor(rnd() * H * 0.42), 1, 1);
    for (let i = 0; i < 9; i++) {
      const x = rnd() * W, y = H * (0.44 + rnd() * 0.04), lamp = g.createRadialGradient(x, y, 0, x, y, 6);
      lamp.addColorStop(0, 'rgba(255,214,140,1)'); lamp.addColorStop(1, 'rgba(255,214,140,0)');
      g.fillStyle = lamp; g.fillRect(x - 6, y - 6, 12, 12);
    }
  }
  TEX.needsUpdate = true;
}

export function metalEnv() { return ensure(); }

/** Called whenever a course's look is applied: every metal material shares this one texture, so they all update at once. */
export function setMetalEnvTheme(sky, sunDir) {
  ensure();
  paint(sky, sunDir);
}
