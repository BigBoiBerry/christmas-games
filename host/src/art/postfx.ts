// Post-FX (pmndrs postprocessing): HDR half-float buffer → mipmap bloom (emissives only, via
// threshold) → exposure/white balance → tone mapping (ACES) → grade (saturation, contrast, lift)
// + vignette, all merged into ONE effect pass; then FXAA (low/medium) or SMAA (high).
import * as THREE from 'three';
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectComposer,
  EffectPass,
  FXAAEffect,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import type { PostFX, Quality } from './types';
import type { Grade } from './environment';

class PreGradeEffect extends Effect {
  constructor() {
    super(
      'PreGrade',
      /* glsl */ `
      uniform float uExposure;
      uniform vec3 uTint;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = vec4(inputColor.rgb * uExposure * uTint, inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.SET,
        uniforms: new Map<string, THREE.Uniform>([
          ['uExposure', new THREE.Uniform(1)],
          ['uTint', new THREE.Uniform(new THREE.Color(1, 1, 1))],
        ]),
      },
    );
  }
}

class GradeEffect extends Effect {
  constructor() {
    super(
      'Grade',
      /* glsl */ `
      uniform float uSat;
      uniform float uContrast;
      uniform vec3 uLift;
      uniform float uVignette;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uSat);
        c = (c - 0.5) * uContrast + 0.5;
        c += uLift * (1.0 - clamp(l * 1.6, 0.0, 1.0));
        vec2 d = uv - 0.5;
        d.x *= 1.15;
        float v = 1.0 - smoothstep(0.35, 0.95, length(d)) * uVignette;
        outputColor = vec4(max(c, 0.0) * v, inputColor.a);
      }`,
      {
        blendFunction: BlendFunction.SET,
        uniforms: new Map<string, THREE.Uniform>([
          ['uSat', new THREE.Uniform(1.1)],
          ['uContrast', new THREE.Uniform(1.04)],
          ['uLift', new THREE.Uniform(new THREE.Color(0, 0, 0))],
          ['uVignette', new THREE.Uniform(0.3)],
        ]),
      },
    );
  }
}

const DEFAULT_GRADE: Grade = {
  exposure: 1,
  saturation: 1.1,
  contrast: 1.04,
  tint: '#ffffff',
  lift: '#000000',
  vignette: 0.3,
  bloom: 0.8,
  bloomThreshold: 1.1,
};

export class ArtPostFX implements PostFX {
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private mainPass: EffectPass;
  private aaPass: EffectPass;
  private bloom: BloomEffect;
  private pre = new PreGradeEffect();
  private grade = new GradeEffect();
  private tone: ToneMappingEffect;
  private camera: THREE.Camera;
  private quality: Quality;
  private width = 1;
  private height = 1;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    camera: THREE.Camera,
    quality: Quality,
  ) {
    this.camera = camera;
    this.quality = quality;
    renderer.toneMapping = THREE.NoToneMapping;
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0, stencilBuffer: false });
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.1, luminanceSmoothing: 0.25, intensity: 0.8, radius: 0.7, levels: quality === 'low' ? 5 : 7 });
    this.tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    this.mainPass = new EffectPass(camera, this.bloom, this.pre, this.tone, this.grade);
    this.aaPass = this.makeAA(quality);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.mainPass);
    this.composer.addPass(this.aaPass);
    this.setGrade(DEFAULT_GRADE);
  }

  private makeAA(q: Quality): EffectPass {
    const fx = q === 'high' ? new SMAAEffect({ preset: SMAAPreset.MEDIUM }) : new FXAAEffect();
    return new EffectPass(this.camera, fx);
  }

  setGrade(g: Grade) {
    this.pre.uniforms.get('uExposure')!.value = g.exposure;
    (this.pre.uniforms.get('uTint')!.value as THREE.Color).set(g.tint);
    this.grade.uniforms.get('uSat')!.value = g.saturation;
    this.grade.uniforms.get('uContrast')!.value = g.contrast;
    (this.grade.uniforms.get('uLift')!.value as THREE.Color).set(g.lift);
    this.grade.uniforms.get('uVignette')!.value = g.vignette;
    this.bloom.intensity = g.bloom * (this.quality === 'low' ? 0.8 : 1);
    this.bloom.luminanceMaterial.threshold = g.bloomThreshold;
  }

  setQuality(q: Quality) {
    if (q === this.quality) return;
    const aaChanged = (q === 'high') !== (this.quality === 'high');
    this.quality = q;
    this.bloom.mipmapBlurPass.levels = q === 'low' ? 5 : 7;
    if (aaChanged) {
      this.composer.removePass(this.aaPass);
      this.aaPass.dispose();
      this.aaPass = this.makeAA(q);
      this.composer.addPass(this.aaPass);
      this.composer.setSize(this.width, this.height);
    }
  }

  render(dt: number) {
    this.composer.render(dt);
  }

  setSize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.composer.setSize(width, height);
  }

  setCamera(camera: THREE.Camera) {
    this.camera = camera;
    this.renderPass.mainCamera = camera;
    this.mainPass.mainCamera = camera;
    this.aaPass.mainCamera = camera;
  }

  dispose() {
    this.composer.dispose();
  }
}
