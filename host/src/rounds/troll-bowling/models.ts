import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Assemble coloured primitives into one mesh so each posed part needs one draw. */
export function modelKit() {
  const shapes = {
    round: new THREE.SphereGeometry(1, 18, 12),
    small: new THREE.SphereGeometry(1, 9, 6),
    box: new THREE.BoxGeometry(1, 1, 1),
    drum: new THREE.CylinderGeometry(1, 1, 1, 32).rotateZ(Math.PI / 2),
    ring: new THREE.TorusGeometry(1, 0.04, 8, 36).rotateY(Math.PI / 2),
  };
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const tint = new THREE.Color();

  return {
    parts(material: THREE.Material) {
      const geometries: THREE.BufferGeometry[] = [];
      return {
        add(
          kind: keyof typeof shapes, color: THREE.ColorRepresentation,
          x: number, y: number, z: number, sx: number, sy: number, sz: number,
          rx = 0, ry = 0, rz = 0,
        ) {
          position.set(x, y, z);
          scale.set(sx, sy, sz);
          rotation.setFromEuler(euler.set(rx, ry, rz));
          const geometry = shapes[kind].clone().applyMatrix4(matrix.compose(position, rotation, scale));
          const count = geometry.getAttribute('position').count;
          const colors = new Float32Array(count * 3);
          tint.set(color);
          for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
          geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          geometries.push(geometry);
        },
        mesh() {
          const geometry = mergeGeometries(geometries);
          for (const part of geometries) part.dispose();
          return new THREE.Mesh(geometry, material);
        },
      };
    },
    dispose() {
      for (const geometry of Object.values(shapes)) geometry.dispose();
    },
  };
}

export type ModelKit = ReturnType<typeof modelKit>;
