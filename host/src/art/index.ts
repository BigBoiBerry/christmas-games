// STUB — to be replaced by the art agent. Flat materials, one sun, plain sky, no post-FX.
import * as THREE from 'three';
import type { ArtKit, EnvironmentHandle, EnvironmentPreset, MaterialName, MaterialOptions, PostFX, PropName } from './types';

const BASE_COLORS: Record<MaterialName, string> = {
  snow: '#f4f8ff', ice: '#bfe6ff', 'packed-snow': '#e3ecf7', 'candy-stripe': '#e63946', gingerbread: '#b5713b',
  icing: '#ffffff', wood: '#a0703f', 'dark-wood': '#5b3a21', metal: '#9aa4ad', gold: '#f2c14e',
  'red-plastic': '#d62828', 'green-plastic': '#2b9348', 'felt-red': '#b3261e', 'felt-green': '#1f6f43',
  pine: '#1d5c3a', rubber: '#333333', 'glow-warm': '#ffd27a', 'glow-cold': '#9ad7ff',
};

export function createArtKit(): ArtKit {
  return {
    material(name: MaterialName, opts?: MaterialOptions) {
      const emissive = name.startsWith('glow');
      return new THREE.MeshStandardMaterial({
        color: opts?.color ?? BASE_COLORS[name],
        roughness: name === 'ice' ? 0.1 : 0.7,
        emissive: emissive ? BASE_COLORS[name] : '#000000',
        emissiveIntensity: emissive ? 2 : 0,
      });
    },
    giftWrap(color) {
      return new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
    },
    async prop(_name: PropName) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshStandardMaterial({ color: '#cc3333' }));
      m.position.y = 0.3;
      const g = new THREE.Group();
      g.add(m);
      return g;
    },
    async preload() {},
    applyEnvironment(scene: THREE.Scene, _preset: EnvironmentPreset): EnvironmentHandle {
      scene.background = new THREE.Color('#9cc9ff');
      const hemi = new THREE.HemisphereLight('#ffffff', '#88aacc', 1.2);
      const sun = new THREE.DirectionalLight('#ffffff', 2.0);
      sun.position.set(10, 20, 10);
      sun.castShadow = true;
      scene.add(hemi, sun);
      return {
        update() {},
        dispose() {
          scene.remove(hemi, sun);
          sun.dispose();
          hemi.dispose();
        },
      };
    },
    effects: { puff() {}, confetti() {}, sparkle() {}, update() {} },
    createPostFX(renderer, scene, camera): PostFX {
      let cam = camera;
      return {
        render() {
          renderer.render(scene, cam);
        },
        setSize() {},
        setCamera(c) {
          cam = c;
        },
        dispose() {},
      };
    },
    setQuality() {},
  };
}
