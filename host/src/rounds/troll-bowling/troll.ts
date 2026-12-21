import * as THREE from 'three';
import { TROLL_X, TROLL_Z } from './arena';
import type { ModelKit } from './models';

const FUR = '#536349';
const MOSS = ['#667a43', '#788c51', '#536c3d', '#889557'];
const SKIN = '#bd9e79';
const WARM_SKIN = '#d2ab87';
const KNIT_RED = '#bc283d';
const KNIT_WHITE = '#ebd9ac';
const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function makeTroll(kit: ModelKit, material: THREE.Material) {
  const root = new THREE.Group();
  root.position.set(TROLL_X, 0.18, TROLL_Z);

  const feet = kit.parts(material);
  for (const side of [-1, 1]) {
    feet.add('round', FUR, side * 0.58, 0.61, 0, 0.49, 0.66, 0.56, 0, 0, -side * 0.15);
    feet.add('round', '#495146', side * 0.65, 0.23, 0.25, 0.55, 0.28, 0.71, 0, side * 0.13);
    for (let i = 0; i < 3; i++) {
      feet.add('small', SKIN, side * 0.64 + (i - 1) * 0.24, 0.24, 0.82 - Math.abs(i - 1) * 0.07, 0.14, 0.105, 0.16);
    }
  }
  feet.add('round', FUR, -0.88, 0.39, -0.65, 0.24, 0.24, 0.78, 0.12, -0.48);
  feet.add('small', MOSS[1], -1.29, 0.38, -1.21, 0.31, 0.24, 0.31);
  root.add(feet.mesh());

  const chest = new THREE.Group();
  chest.position.y = 1.25;
  root.add(chest);
  const torso = kit.parts(material);
  torso.add('round', FUR, 0, 0.53, -0.07, 1.09, 1.15, 0.84);
  torso.add('round', '#958956', 0, 0.28, 0.46, 0.77, 0.72, 0.46);
  for (let i = 0; i < 32; i++) {
    const a = i * 2.39996;
    const h = (i % 8) * 0.15 + 0.05;
    const r = Math.sqrt(1 - Math.pow((h - 0.53) / 1.15, 2));
    if (Math.sin(a) > 0.55 && h < 0.88) continue;
    torso.add('small', MOSS[i % MOSS.length], Math.cos(a) * r * 1.04, h, Math.sin(a) * r * 0.82, 0.28, 0.17, 0.23, 0, a, 0.32);
  }
  // Wool scarf with a striped hanging end.
  torso.add('round', '#a9293e', 0, 1.39, 0.025, 0.82, 0.21, 0.73);
  torso.add('round', KNIT_RED, -0.29, 1.04, 0.69, 0.21, 0.56, 0.12, -0.28, 0, -0.24);
  for (let i = 0; i < 3; i++) {
    torso.add('small', KNIT_WHITE, -0.39 + i * 0.035, 0.73 + i * 0.11, 0.76 + i * 0.027, 0.179, 0.023, 0.09, 0, 0, -0.22);
  }
  chest.add(torso.mesh());

  const head = new THREE.Group();
  head.position.set(0, 1.82, 0.12);
  chest.add(head);
  const face = kit.parts(material);
  face.add('round', MOSS[0], 0, 0.11, -0.08, 0.86, 0.66, 0.69);
  face.add('round', SKIN, 0, -0.03, 0.29, 0.72, 0.54, 0.51);
  for (const side of [-1, 1]) {
    face.add('round', SKIN, side * 0.79, 0.069, -0.035, 0.34, 0.225, 0.18, 0, -side * 0.29, side * 0.24);
    face.add('small', '#a37362', side * 0.88, 0.084, 0.095, 0.17, 0.099, 0.08, 0, 0, side * 0.25);
    face.add('round', '#ce9b7e', side * 0.41, -0.12, 0.57, 0.24, 0.18, 0.21);
    face.add('round', '#fff1c7', side * 0.283, 0.16, 0.657, 0.185, 0.178, 0.13);
    face.add('round', '#362b26', side * 0.28 + 0.035, 0.149, 0.776, 0.082, 0.098, 0.037);
    face.add('small', '#fff6d6', side * 0.28 + 0.057, 0.18, 0.802, 0.024, 0.025, 0.012);
    face.add('round', '#414b36', side * 0.31, 0.295, 0.705, 0.247, 0.079, 0.078, 0, side * 0.15, side * 0.25);
    for (let i = 0; i < 4; i++) {
      face.add('small', MOSS[i], side * (0.61 + 0.035 * i), 0.34 - i * 0.095, 0.41 - i * 0.025, 0.18, 0.16, 0.15, 0, 0, i * 0.35);
    }
  }
  face.add('round', '#634331', 0.03, -0.25, 0.666, 0.35, 0.14, 0.084, 0, 0, 0.12);
  face.add('round', WARM_SKIN, 0.035, -0.417, 0.589, 0.41, 0.196, 0.219);
  face.add('round', '#fff0cd', -0.198, -0.226, 0.716, 0.072, 0.104, 0.051, 0, 0, -0.22);
  face.add('round', '#fff0cd', 0.242, -0.224, 0.716, 0.059, 0.105, 0.054, 0, 0, 0.22);
  face.add('round', '#d5a17e', 0, -0.024, 0.795, 0.33, 0.225, 0.355, -0.22);
  for (const side of [-1, 1]) {
    face.add('small', '#975f49', side * 0.165, -0.133, 1.045, 0.067, 0.032, 0.032);
  }
  // A slouching nisse cap with visible ribs, stitched bands and wool pom-pom.
  face.add('round', KNIT_RED, 0, 0.61, -0.035, 0.87, 0.33, 0.7, 0, 0, -0.05);
  face.add('round', '#ad253a', -0.29, 0.89, -0.105, 0.58, 0.35, 0.55, 0, 0, -0.36);
  face.add('round', KNIT_RED, -0.69, 0.955, -0.18, 0.39, 0.22, 0.38, 0, 0, 0.21);
  face.add('round', '#9f283a', -0.96, 0.83, -0.19, 0.20, 0.267, 0.21, 0, 0, -0.67);
  face.add('round', KNIT_WHITE, -1.1, 0.68, -0.2, 0.223, 0.215, 0.21);
  for (let i = 0; i < 38; i++) {
    const a = i / 38 * Math.PI * 2;
    const x = Math.cos(a);
    const z = Math.sin(a);
    face.add('small', i % 2 ? '#cf3d49' : '#9d2339', x * 0.829, 0.54, z * 0.654 - 0.035, 0.07, 0.119, 0.065, 0, -a, -x * 0.11);
    face.add('small', KNIT_WHITE, x * 0.86, 0.491, z * 0.676 - 0.035, 0.048, 0.041, 0.045);
  }
  head.add(face.mesh());

  const arms = [-1, 1].map((side) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.86, 0.93, 0.025);
    chest.add(shoulder);
    const arm = kit.parts(material);
    arm.add('round', FUR, side * 0.12, -0.30, -0.04, 0.45, 0.62, 0.43, 0, 0, side * 0.23);
    arm.add('round', MOSS[0], side * 0.13, -0.71, 0.08, 0.34, 0.5, 0.365, -0.21, 0, -side * 0.11);
    for (let i = 0; i < 8; i++) {
      const a = i * 2.39996;
      arm.add('small', MOSS[i % MOSS.length], side * 0.12 + Math.cos(a) * 0.32, -0.16 - i * 0.105, Math.sin(a) * 0.34, 0.16, 0.15, 0.14);
    }
    arm.add('round', SKIN, side * 0.10, -1.09, 0.17, 0.32, 0.34, 0.3);
    arm.add('small', WARM_SKIN, -side * 0.15, -1.11, 0.34, 0.17, 0.21, 0.159, 0, 0, -side * 0.36);
    for (let i = 0; i < 3; i++) {
      arm.add('small', SKIN, side * (0.02 + i * 0.13), -1.29 + i * 0.027, 0.26, 0.111, 0.15, 0.14, -0.23);
    }
    shoulder.add(arm.mesh());
    const grip = new THREE.Object3D();
    grip.position.set(0, -1.22, 0.38);
    shoulder.add(grip);
    return { shoulder, grip, side };
  });
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) object.castShadow = true;
  });

  const left = new THREE.Vector3();
  const right = new THREE.Vector3();
  return {
    root,
    pose(time: number, raise: number, throwThrough: number, aim: number) {
      const breath = Math.sin(time * 2.1) * 0.025;
      root.rotation.y = 1.84 + Math.atan2(2.8, Math.max(2.5, aim - TROLL_X)) * 0.28;
      chest.position.y = 1.18 + breath + raise * 0.16 - throwThrough * 0.16;
      chest.rotation.x = -raise * 0.15 + throwThrough * 0.31;
      chest.rotation.z = -raise * 0.08 + throwThrough * 0.14;
      head.rotation.x = raise * 0.15 + Math.sin(time * 2.1 + 0.6) * 0.03;
      head.rotation.z = -0.08 + Math.sin(time * 1.6) * 0.045 + throwThrough * 0.18;
      for (const { shoulder, side } of arms) {
        shoulder.rotation.x = -0.16 - 2.23 * raise - 1.14 * throwThrough;
        shoulder.rotation.z = side * (0.09 + 0.25 * raise);
      }
      root.updateMatrixWorld(true);
    },
    grips(out: THREE.Vector3) {
      arms[0].grip.getWorldPosition(left);
      arms[1].grip.getWorldPosition(right);
      return out.copy(left).lerp(right, 0.5).add(point(0.38, 0.22, -0.18));
    },
  };
}
