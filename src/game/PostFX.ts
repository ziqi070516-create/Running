import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

/**
 * Graphics layer 2 (post-processing), 2026-12-29.
 * User asked for a *visible* step up after layer 1 (PBR/PMREM/shadow)
 * read as too subtle, under the same hard constraints:
 *  - eye-comfort brightness must not come back (platform <= baseline+5%):
 *    AO + vignette darken, saturation lifts colour without lifting luma,
 *    bloom stays threshold-gated to emissive signal pieces.
 *  - iPad starts on high and auto-steps down (existing mechanism);
 *    every effect sheds with the tier, nothing here blocks downgrade.
 *  - each effect has its own switch below; `?gfx2=off` kills the whole
 *    layer at runtime (instant rollback without a redeploy).
 *
 * Chain: Render -> Bokeh DOF (aim/menu/finish only) -> GTAO (high,
 * half-res) -> Bloom -> Layer2 grade (radial speed blur + vignette +
 * saturation) -> SMAA (high) / FXAA (medium) -> Output.
 * Low tier keeps the existing direct-render path (canvas MSAA).
 */
export const POSTFX = {
  ao: true,        // GTAO contact grounding, high tier only
  dof: true,       // Bokeh depth of field while aiming / menu / finish
  motionBlur: true, // radial speed blur while sprinting (centre stays sharp)
  aa: true,        // SMAA high / FXAA medium (composer RT has no MSAA)
  grade: true,     // vignette + saturation pop
};

export type PostFxTier = 'high' | 'medium' | 'low';

const Layer2Shader = {
  name: 'Layer2GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeed: { value: 0 },       // 0..1 sprint factor (smoothed)
    uAspect: { value: 1 },
    uVignette: { value: 0.32 },
    uSaturation: { value: 1.1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uSpeed;
    uniform float uAspect;
    uniform float uVignette;
    uniform float uSaturation;
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // Radial speed blur: taps pulled toward centre, strength grows
      // with radius so the crosshair area never smears. Restrained
      // (max ~1.1% of screen width at the corners) to avoid sickness.
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (uSpeed > 0.003) {
        vec2 dir = c * (uSpeed * 0.055 * smoothstep(0.02, 0.5, r2));
        vec3 acc = col;
        for (int i = 1; i <= 6; i++) {
          acc += texture2D(tDiffuse, vUv - dir * (float(i) / 6.0)).rgb;
        }
        col = acc / 7.0;
      }
      // Saturation pop around luma: colour reads richer, mean
      // brightness is unchanged (eye-comfort red line).
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, uSaturation);
      // Gentle vignette: darkens edges only, helps focus + eye comfort.
      float vig = 1.0 - uVignette * smoothstep(0.18, 0.85, r2 * 1.6);
      col *= vig;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class PostFX {
  /** Master switch: false when ?gfx2=off (whole layer rolled back). */
  readonly enabled: boolean;
  /**
   * AO gate: half-res GTAO + wide denoise stamps a dark halo ring
   * around small bright gameplay pieces (stars, item boxes, targets)
   * — three real-device rounds on iPad (black squares, then edge
   * lines, then stars/items still lined) at blend 0.9 -> 0.42 -> 0.16.
   * The halo lands on the pixels *around* the silhouette, so masking
   * the pieces themselves cannot exempt them. Touch-primary devices
   * (iPad/phone) therefore skip AO entirely and keep the rest of
   * layer 2 (DOF, sprint blur, SMAA/FXAA, grade); contact grounding
   * there comes from the follow shadow. Desktop keeps AO.
   * ?ao=on / ?ao=off forces either way (testing / rollback).
   */
  private readonly aoAllowed: boolean;
  private readonly coarse: boolean;
  private readonly gtao: GTAOPass;
  private readonly bokeh: BokehPass;
  private readonly grade: ShaderPass;
  private readonly smaa: SMAAPass;
  private readonly fxaa: ShaderPass;
  private tier: PostFxTier = 'high';
  private speedSmooth = 0;
  private focusSmooth = 14;
  private dofOn = false;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera,
      composer: EffectComposer, bloomPass: { enabled: boolean }) {
    const params = new URLSearchParams(window.location.search);
    this.enabled = params.get('gfx2') !== 'off';
    this.coarse = window.matchMedia('(pointer: coarse)').matches;
    const aoParam = params.get('ao');
    this.aoAllowed = aoParam === 'on' ? true
      : aoParam === 'off' ? false
      : !this.coarse;
    const w = window.innerWidth, h = window.innerHeight;

    // Aperture/maxblur already restrained vs first cut (0.00022/
    // 0.0055 read as whole-screen blur on aim); aim state scales
    // these down further in update() via dofStrength.
    this.bokeh = new BokehPass(scene, camera, {
      focus: 14, aperture: 0.00012, maxblur: 0.0035,
    });
    this.bokeh.enabled = false; // state-driven in update()

    this.gtao = new GTAOPass(scene, camera, w, h);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    // 2026-12-29 real-device fixes: 0.9 read as grey mottled ground
    // on iPad, then 0.42/radius 0.45 still stamped black outline
    // lines along platform edges. AO is grounding only: keep it a
    // soft contact tint, never an edge stroke. Small radius +
    // thin occluders + low blend keeps corners grounded without
    // tracing every silhouette.
    this.gtao.blendIntensity = 0.16;
    this.gtao.updateGtaoMaterial({
      radius: 0.18, distanceExponent: 2.0, thickness: 0.4,
      distanceFallOff: 0.85, scale: 0.45, samples: 16,
    });
    // Wider Poisson denoise spreads the half-res AO so its edge
    // falloff cannot resolve into a 1-2px dark line on upscale.
    this.gtao.updatePdMaterial({ radius: 10, radiusExponent: 2.4 });
    // GTAO/Bokeh render the scene with override depth/normal materials
    // and only hide Points/Lines. Glow sprites and other transparent
    // quads (target halos, clouds, sun) then write solid-quad depth
    // and stamp black squares over targets (seen on iPad Safari).
    // Hide sprites + transparent/depthWrite-off objects for just
    // these two passes' G-buffer renders, restore after.
    const hideForGBuffer = (pass: { render: (...a: never[]) => void }) => {
      const orig = pass.render.bind(pass);
      pass.render = ((...args: never[]) => {
        const hidden: THREE.Object3D[] = [];
        scene.traverse((o) => {
          if (!o.visible) return;
          const mat = (o as THREE.Mesh).material as
            THREE.Material | THREE.Material[] | undefined;
          const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
          if ((o as THREE.Sprite).isSprite
              || mats.some((m) => m.transparent || !m.depthWrite)) {
            o.visible = false;
            hidden.push(o);
          }
        });
        try { orig(...args); } finally {
          for (const o of hidden) o.visible = true;
        }
      }) as never;
    };
    hideForGBuffer(this.gtao);
    hideForGBuffer(this.bokeh);

    this.grade = new ShaderPass(Layer2Shader);
    this.smaa = new SMAAPass(w, h);
    this.fxaa = new ShaderPass(FXAAShader);

    // Insert around the existing bloom pass: DOF+AO before it,
    // grade+AA after it (before OutputPass, which stays last).
    const passes = composer.passes;
    const bloomIdx = passes.indexOf(bloomPass as never);
    passes.splice(bloomIdx, 0, this.bokeh, this.gtao);
    passes.splice(bloomIdx + 3, 0, this.grade, this.smaa, this.fxaa);
  }

  /** Tier gating; call after composer.setPixelRatio/setSize. */
  applyTier(tier: PostFxTier, width: number, height: number,
      pixelRatio: number): void {
    this.tier = tier;
    const on = this.enabled && tier !== 'low';
    this.gtao.enabled = on && POSTFX.ao && this.aoAllowed && tier === 'high';
    // SMAA is multi-pass and pricey on iPad fill rate; touch
    // devices use single-pass FXAA even on high (edges still
    // smoothed, big saving in dense sections). Desktop: SMAA.
    this.smaa.enabled = on && POSTFX.aa && tier === 'high' && !this.coarse;
    this.fxaa.enabled = on && POSTFX.aa
      && (tier === 'medium' || (tier === 'high' && this.coarse));
    this.grade.enabled = on && (POSTFX.grade || POSTFX.motionBlur);
    if (!on) this.bokeh.enabled = false;
    this.resize(width, height, pixelRatio);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    const pw = Math.max(1, Math.round(width * pixelRatio));
    const ph = Math.max(1, Math.round(height * pixelRatio));
    // AO at half resolution: contact shadows are low-frequency and
    // this keeps the iPad high tier inside its frame budget.
    this.gtao.setSize(Math.max(1, pw >> 1), Math.max(1, ph >> 1));
    this.fxaa.material.uniforms.resolution.value.set(1 / pw, 1 / ph);
    this.grade.material.uniforms.uAspect.value = width / Math.max(1, height);
  }

  /**
   * Per-frame state drive. `dofFocus` > 0 requests depth of field at
   * that focus distance (metres); 0 = DOF off. `speed01` is the
   * sprint factor for radial blur.
   */
  update(dt: number, speed01: number, dofFocus: number,
      dofStrength = 1): void {
    const k = Math.min(1, dt * 6);
    this.speedSmooth += ((POSTFX.motionBlur ? speed01 : 0) - this.speedSmooth) * k;
    this.grade.material.uniforms.uSpeed.value = this.speedSmooth;
    if (!POSTFX.grade) this.grade.material.uniforms.uVignette.value = 0;

    const wantDof = this.enabled && POSTFX.dof && this.tier !== 'low'
      && dofFocus > 0;
    if (wantDof) {
      if (!this.dofOn) this.focusSmooth = dofFocus;
      this.focusSmooth += (dofFocus - this.focusSmooth) * Math.min(1, dt * 8);
      const u = this.bokeh.uniforms as {
        focus: { value: number };
        aperture: { value: number };
        maxblur: { value: number };
      };
      u.focus.value = this.focusSmooth;
      // Aiming passes strength ~0.15: aperture nearly closed so the
      // scoped/target view is sharp, maxblur capped to a faint edge
      // softening. Menu/finish passes 1 for the full backdrop blur.
      u.aperture.value = 0.00012 * dofStrength;
      u.maxblur.value = 0.0035 * Math.max(0.25, dofStrength);
    }
    this.dofOn = wantDof;
    this.bokeh.enabled = wantDof;
  }
}
