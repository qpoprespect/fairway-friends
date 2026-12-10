// Post-processing, only when something needs it (otherwise the scene is drawn straight to the screen):
//  - bloom: soft glow on bright things at night (lamps, neon, headlights), "high" graphics only
//  - drunk: blur, washed-out colour, hangover glare and beer-goggles double vision, all in one cheap GPU pass.
//    (These used to be a CSS blur filter on the whole canvas plus copying every frame back from the GPU into a
//    2D canvas for the double image; both were big sources of lag once you'd had a few.)
import * as THREE from 'three';
import { EffectComposer } from '/vendor/three-addons/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/three-addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '/vendor/three-addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/three-addons/postprocessing/OutputPass.js';
import { ShaderPass } from '/vendor/three-addons/postprocessing/ShaderPass.js';

// runs after the output pass, so it works on final screen colours (like the old CSS filters did)
const DrunkShader = {
  uniforms: {
    tDiffuse: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) },
    uBlur: { value: 0 }, // radius in pixels
    uSat: { value: 1 },
    uBright: { value: 1 },
    uContrast: { value: 1 },
    uGhost: { value: 0 }, // double-vision strength 0..1
    uGhostOff: { value: new THREE.Vector2() }, // offset of the second image, in uv
    uTint: { value: 0 }, // beer-yellow tint 0..1
    uTrip: { value: 0 }, // magic mushrooms 0..1: purple wash, rainbow shimmer, wavy world
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uBlur, uSat, uBright, uContrast, uGhost, uTint, uTrip, uTime; uniform vec2 uGhostOff;
    varying vec2 vUv;
    vec3 tap(vec2 uv) {
      if (uBlur < 0.05) return texture2D(tDiffuse, uv).rgb;
      vec2 p = uBlur / uRes;
      vec3 c = texture2D(tDiffuse, uv).rgb * 0.25;
      c += (texture2D(tDiffuse, uv + vec2(p.x, 0.0)).rgb + texture2D(tDiffuse, uv - vec2(p.x, 0.0)).rgb + texture2D(tDiffuse, uv + vec2(0.0, p.y)).rgb + texture2D(tDiffuse, uv - vec2(0.0, p.y)).rgb) * 0.125;
      c += (texture2D(tDiffuse, uv + p * 0.7).rgb + texture2D(tDiffuse, uv - p * 0.7).rgb + texture2D(tDiffuse, uv + vec2(p.x, -p.y) * 0.7).rgb + texture2D(tDiffuse, uv + vec2(-p.x, p.y) * 0.7).rgb) * 0.0625;
      return c;
    }
    void main() {
      vec2 uv = vUv;
      if (uTrip > 0.001) uv = clamp(uv + uTrip * 0.006 * vec2(sin(uv.y * 14.0 + uTime * 1.7), cos(uv.x * 11.0 + uTime * 1.3)), 0.0, 1.0); // the world breathes
      vec3 c = tap(uv);
      if (uGhost > 0.001) c = mix(c, tap(clamp(uv - uGhostOff, 0.0, 1.0)), uGhost);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = ((c - 0.5) * uContrast + 0.5) * uBright;
      // looking through a pint glass: warm yellow over everything, a little stronger toward the edges
      vec2 e = vUv - 0.5;
      float tk = uTint * (0.7 + 0.6 * dot(e, e) * 2.0);
      c = mix(c, c * vec3(1.08, 0.95, 0.55) + vec3(0.06, 0.04, 0.0), clamp(tk, 0.0, 1.0));
      if (uTrip > 0.001) {
        // purple haze, with slow rainbow bands rolling across the screen
        vec3 purple = c * vec3(0.95, 0.6, 1.3) + vec3(0.1, 0.0, 0.16);
        float w = uTime * 0.6 + (vUv.x + vUv.y) * 3.0;
        vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + w * 0.25));
        c = mix(c, purple, uTrip * 0.55);
        c = mix(c, c * (0.75 + 0.5 * rainbow), uTrip * 0.35);
      }
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera, { msaa = true } = {}) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: msaa ? 4 : 0 });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.9, 0.6, 1.05); // only brighter-than-white things glow, so name tags stay crisp
    this.drunk = new ShaderPass(DrunkShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(this.drunk);
    this.resize();
  }

  resize() {
    const r = this.renderer, s = r.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(s.x, s.y);
    const d = r.getDrawingBufferSize(new THREE.Vector2());
    this.drunk.uniforms.uRes.value.copy(d);
  }

  /** fx: { blur (CSS px), sat, bright, contrast, tint, ghost, gx, gy } or null. */
  render(scene, camera, { bloom = false, fx = null } = {}) {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.bloom.enabled = bloom;
    const u = this.drunk.uniforms;
    this.drunk.enabled = !!fx;
    if (fx) {
      u.uBlur.value = (fx.blur || 0) * this.renderer.getPixelRatio() * 1.4;
      u.uSat.value = fx.sat ?? 1; u.uBright.value = fx.bright ?? 1; u.uContrast.value = fx.contrast ?? 1;
      u.uTint.value = fx.tint || 0; u.uTrip.value = fx.trip || 0; u.uTime.value = performance.now() / 1000; u.uGhost.value = fx.ghost || 0; u.uGhostOff.value.set(fx.gx || 0, fx.gy || 0);
    }
    this.composer.render();
  }

  dispose() { for (const p of this.composer.passes) p.dispose?.(); this.composer.dispose(); }
}
