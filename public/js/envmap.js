// Something for shiny metal to reflect. Without an environment, metallic materials (club heads, chrome, hubcaps)
// only catch the sun and render near-black. A tiny painted sky-and-grass panorama is enough to make them read as metal.
import * as THREE from 'three';

let TEX = null;
export function metalEnv() {
  if (TEX) return TEX;
  const W = 256, H = 128, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#7fb0ea'); grad.addColorStop(0.32, '#cfe3f7'); grad.addColorStop(0.49, '#f2f6fa');
  grad.addColorStop(0.5, '#a9b39a'); grad.addColorStop(0.58, '#5d7c43'); grad.addColorStop(1, '#2a4222');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const sun = g.createRadialGradient(W * 0.3, H * 0.22, 0, W * 0.3, H * 0.22, 26);
  sun.addColorStop(0, 'rgba(255,255,255,1)'); sun.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sun; g.fillRect(0, 0, W, H);
  TEX = new THREE.CanvasTexture(c);
  TEX.mapping = THREE.EquirectangularReflectionMapping;
  TEX.colorSpace = THREE.SRGBColorSpace;
  return TEX;
}
