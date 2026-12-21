// The swell: a long, low rolling wave hump with a foaming crest that sweeps across the field
// along X. It sinks into the rock flanks it passes (rock tops stand higher than the crest).
import * as THREE from 'three';
import { WATER_Y } from './layout';

const LEN = 64; // along Z
const WIDTH = 6.0; // across X
const HEIGHT = 0.5;

export function makeWave() {
  const geo = new THREE.PlaneGeometry(WIDTH, LEN, 32, 48).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const deep = new THREE.Color('#1a5d67'); // the sea's on-screen tone, so the base blends in
  const face = new THREE.Color('#2f8a92');
  const foam = new THREE.Color('#e9f5f8');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); // -W/2..W/2, +x = front of the wave (direction of travel)
    const z = pos.getZ(i);
    // Asymmetric hump: long gentle back, steep front, crest a little ahead of centre.
    const u = x / (WIDTH / 2);
    const k = u < 0.25 ? Math.exp(-(((u - 0.25) / 0.62) ** 2)) : Math.exp(-(((u - 0.25) / 0.3) ** 2));
    const taper = THREE.MathUtils.smoothstep(LEN / 2 - Math.abs(z), 0, 10);
    pos.setY(i, HEIGHT * k * taper - 0.05);
    // Foam on the crest, streaks of it trailing down the back.
    const crest = (Math.max(0, 1 - Math.abs(u - 0.3) / 0.2) + Math.max(0, 1 - Math.abs(u + 0.15) / 0.25) * 0.35 * (0.5 + 0.5 * Math.sin(z * 1.7))) * taper;
    // Lighter on the gentle back that faces the sky, darker on the steep front face.
    const front = u > 0.3 ? 0.55 : 1;
    c.copy(deep).lerp(face, k * front).lerp(foam, Math.min(1, crest * 1.3));
    c.toArray(col, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Unlit like the sea shader (a lit material reads far darker than the sea at dusk).
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_Y;
  mesh.visible = false;
  mesh.frustumCulled = false;
  return {
    mesh,
    /** Place the crest at world x, travelling in `dir` (±1 along X). */
    set(x: number, dir: 1 | -1, on: boolean) {
      mesh.visible = on;
      mesh.position.x = x;
      mesh.rotation.y = dir > 0 ? 0 : Math.PI; // the steep face leads
      mesh.position.z = -6;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
