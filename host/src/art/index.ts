// Art kit: one cohesive "premium animated Christmas movie" look for every round.
// See host/src/art/README.md for the round-author cheat-sheet.
import * as THREE from 'three';
import type { ArtKit, EnvironmentHandle, EnvironmentPreset, MaterialName, MaterialOptions, PostFX, PropName, Quality } from './types';
import { getGiftWrap, getMaterial } from './materials';
import { loadTemplate, prop as makeProp, propInstanced } from './props';
import { applyEnvironment as applyEnv, type ArtEnvironmentHandle, type Grade } from './environment';
import { Effects } from './effects';
import { ArtPostFX } from './postfx';
import { setTextureAnisotropy } from './textures';

export interface ArtKitOptions {
  quality?: Quality;
}

export function createArtKit(opts: ArtKitOptions = {}): ArtKit {
  let quality: Quality = opts.quality ?? 'medium';
  let renderer: THREE.WebGLRenderer | null = null;
  let post: ArtPostFX | null = null;
  let lastGrade: Grade | null = null;
  const envs = new Set<ArtEnvironmentHandle>();
  const effects = new Effects();

  const kit: ArtKit = {
    material(name: MaterialName, o?: MaterialOptions) {
      return getMaterial(name, o);
    },
    giftWrap(color, ribbon) {
      return getGiftWrap(color, ribbon);
    },
    prop(name: PropName) {
      return makeProp(name);
    },
    async preload(names: PropName[]) {
      await Promise.all(names.map((n) => loadTemplate(n).catch(() => null)));
    },
    propInstanced(name: PropName, transforms: THREE.Matrix4[]) {
      return propInstanced(name, transforms);
    },
    applyEnvironment(scene: THREE.Scene, preset: EnvironmentPreset): EnvironmentHandle {
      const h = applyEnv(scene, preset, {
        renderer,
        quality,
        onPreset: (cfg) => {
          lastGrade = cfg.grade;
          post?.setGrade(cfg.grade);
        },
      });
      envs.add(h);
      if (renderer) effects.warm(renderer, scene);
      const dispose = h.dispose.bind(h);
      h.dispose = () => {
        envs.delete(h);
        dispose();
      };
      return h;
    },
    effects: {
      puff: (scene, at, o) => effects.puff(scene, at, o),
      confetti: (scene, at) => effects.confetti(scene, at),
      sparkle: (scene, at) => effects.sparkle(scene, at),
      update: (dt) => effects.update(dt),
    },
    createPostFX(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): PostFX {
      renderer = r;
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFShadowMap;
      setTextureAnisotropy(quality === 'low' ? 1 : quality === 'medium' ? 4 : 8);
      const p = new ArtPostFX(r, scene, camera, quality);
      if (lastGrade) p.setGrade(lastGrade);
      post = p;
      const dispose = p.dispose.bind(p);
      p.dispose = () => {
        if (post === p) post = null;
        dispose();
      };
      return p;
    },
    setQuality(q: Quality) {
      quality = q;
      setTextureAnisotropy(q === 'low' ? 1 : q === 'medium' ? 4 : 8);
      effects.setQuality(q);
      post?.setQuality(q);
      for (const e of envs) e.setQuality(q);
    },
  };
  return kit;
}
