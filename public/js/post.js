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
    vec2 mirrorUv(vec2 u) { return 1.0 - abs(1.0 - mod(u, 2.0)); } // (so the warped edges fold back into the picture instead of smearing)
    vec3 hueRot(vec3 c, float a) { float cs = cos(a), sn = sin(a); const vec3 k = vec3(0.57735); return c * cs + cross(k, c) * sn + k * dot(k, c) * (1.0 - cs); }
    void main() {
      vec2 uv = vUv, tq = vec2(0.0);
      float tedge = 0.0;
      if (uTrip > 0.001) {
        // the middle of the screen stays calm (you can still see the hole); the edges swirl, breathe and fold into a kaleidoscope
        float asp = uRes.x / uRes.y;
        vec2 q = (vUv - 0.5) * vec2(asp, 1.0);
        float r = length(q);
        tedge = smoothstep(0.16, 0.85, r);
        float sw = uTrip * tedge * (0.24 * sin(uTime * 0.5) + 0.1);
        q = mat2(cos(sw), -sin(sw), sin(sw), cos(sw)) * q;
        q *= 1.0 - uTrip * (0.02 + 0.018 * sin(uTime * 0.9)) * (0.4 + tedge);
        float seg = 6.2831853 / 6.0, an = atan(q.y, q.x) + uTime * 0.04;
        float fan = abs(mod(an, seg) - seg * 0.5) - seg * 0.25 - uTime * 0.04;
        vec2 kq = length(q) * vec2(cos(fan), sin(fan));
        q = mix(q, kq, smoothstep(0.45, 1.0, r) * uTrip * 0.42);
        uv = mirrorUv(q / vec2(asp, 1.0) + 0.5 + uTrip * 0.006 * vec2(sin(vUv.y * 14.0 + uTime * 1.7), cos(vUv.x * 11.0 + uTime * 1.3))); // (+ the whole world breathes)
        tq = (vUv - 0.5) * (0.004 + 0.015 * tedge) * uTrip * (1.0 + 0.5 * sin(uTime * 1.3)); // colour fringes grow toward the edges
      }
      vec3 c = tap(uv);
      if (uTrip > 0.001) { c.r = texture2D(tDiffuse, mirrorUv(uv + tq)).r; c.b = texture2D(tDiffuse, mirrorUv(uv - tq)).b; }
      if (uGhost > 0.001) c = mix(c, tap(clamp(uv - uGhostOff, 0.0, 1.0)), uGhost);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      c = ((c - 0.5) * uContrast + 0.5) * uBright;
      // looking through a pint glass: warm yellow over everything, a little stronger toward the edges
      vec2 e = vUv - 0.5;
      float tk = uTint * (0.7 + 0.6 * dot(e, e) * 2.0);
      c = mix(c, c * vec3(1.08, 0.95, 0.55) + vec3(0.06, 0.04, 0.0), clamp(tk, 0.0, 1.0));
      if (uTrip > 0.001) {
        // purple haze (heavier toward the edges), slow rainbow bands rolling across, the colours breathing round the wheel and a pulsing violet glow
        vec3 purple = c * vec3(0.95, 0.6, 1.3) + vec3(0.1, 0.0, 0.16);
        c = mix(c, purple, uTrip * (0.5 + 0.22 * tedge));
        c = hueRot(c, uTrip * (0.42 * sin(uTime * 0.35) + 0.2 * sin(uTime * 0.93 + vUv.x * 2.0)));
        float w = uTime * 0.6 + (vUv.x + vUv.y) * 3.0;
        vec3 rainbow = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + w * 0.25));
        c = mix(c, c * (0.75 + 0.5 * rainbow), uTrip * 0.35);
        c += vec3(0.3, 0.05, 0.42) * tedge * uTrip * (0.3 + 0.3 * sin(uTime * 0.8)); // (the glow breathes in and out)
        c += max(c - 0.72, 0.0) * uTrip * 0.45; // (highlights bloom a little)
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
