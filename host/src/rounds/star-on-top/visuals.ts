import * as THREE from 'three';
import type { MaterialName } from '../../art/types';
import type { RoundContext } from '../types';
import { polar, SUMMIT_Y, TREE_RADIUS } from './course';

const UP = new THREE.Vector3(0, 1, 0);

type Shape = 'box' | 'bulb' | 'cylinder' | 'pine';
type InstanceBatch = { geometry: THREE.BufferGeometry; material: THREE.Material; matrices: THREE.Matrix4[] };

// Use the same few geometries and kit materials throughout the tree. A batch may
// belong to a moving tier, so its trim, decking and supports follow its collider.
export class CourseVisuals {
  private readonly geometry = {
    box: new THREE.BoxGeometry(),
    bulb: new THREE.IcosahedronGeometry(1, 1),
    cylinder: new THREE.CylinderGeometry(1, 1, 1, 12),
    pine: new THREE.ConeGeometry(1, 1, 9),
  };
  private readonly materials = new Map<MaterialName, THREE.Material>();
  private readonly batches = new Map<THREE.Object3D, Map<string, InstanceBatch>>();

  constructor(private readonly ctx: RoundContext) {}

  material(name: MaterialName) {
    let mat = this.materials.get(name);
    if (!mat) {
      mat = this.ctx.art.material(name);
      this.materials.set(name, mat);
    }
    return mat;
  }

  shape(parent: THREE.Object3D, shape: Shape, material: MaterialName, at: THREE.Vector3, size: THREE.Vector3, rotation = new THREE.Quaternion()) {
    let group = this.batches.get(parent);
    if (!group) {
      group = new Map();
      this.batches.set(parent, group);
    }
    const key = shape + ':' + material;
    let batch = group.get(key);
    if (!batch) {
      batch = { geometry: this.geometry[shape], material: this.material(material), matrices: [] };
      group.set(key, batch);
    }
    batch.matrices.push(new THREE.Matrix4().compose(at, rotation, size));
  }

  rod(parent: THREE.Object3D, material: MaterialName, a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    const delta = b.clone().sub(a);
    const length = delta.length();
    const rotation = new THREE.Quaternion().setFromUnitVectors(UP, delta.divideScalar(length));
    this.shape(parent, 'cylinder', material, a.clone().lerp(b, 0.5), v(radius, length, radius), rotation);
  }

  flush() {
    for (const [parent, group] of this.batches) {
      for (const [key, batch] of group) {
        const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, batch.matrices.length);
        batch.matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.receiveShadow = key === 'box:wood' || key === 'box:packed-snow' || key === 'box:ice';
        parent.add(mesh);
      }
    }
    this.batches.clear();
  }
}

export function v(x: number, y: number, z: number) {
  return new THREE.Vector3(x, y, z);
}

export function ornamentFallback(visuals: CourseVisuals) {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), visuals.material('red-plastic'));
  ball.position.y = 1;
  const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 6, 28), visuals.material('glow-warm'));
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.04;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.24, 0.25, 12), visuals.material('gold'));
  cap.position.y = 2;
  const ornament = new THREE.Group();
  ornament.add(ball, band, cap);
  return ornament;
}

export function starFallback(visuals: CourseVisuals) {
  const outline = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + i * Math.PI / 5;
    const radius = i % 2 ? 0.49 : 1;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) outline.moveTo(x, y);
    else outline.lineTo(x, y);
  }
  outline.closePath();
  const star = new THREE.Mesh(
    new THREE.ExtrudeGeometry(outline, { depth: 0.18, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 2, steps: 1 }),
    [visuals.material('glow-warm'), visuals.material('gold')],
  );
  return star;
}

export async function loadProp(ctx: RoundContext, name: 'star' | 'ornament', fallback: () => THREE.Object3D) {
  let prop = await ctx.art.prop(name);
  const parts: THREE.Mesh[] = [];
  prop.traverse((part) => {
    if (part instanceof THREE.Mesh) parts.push(part);
  });
  // The shared art stub returns a single untextured box for every prop.
  if (!parts.length || (parts.length === 1 && parts[0].geometry.type === 'BoxGeometry')) prop = fallback();
  return prop;
}

export function normalizeProp(prop: THREE.Object3D, height: number) {
  const bounds = new THREE.Box3().setFromObject(prop);
  const center = bounds.getCenter(new THREE.Vector3());
  const scale = height / Math.max(0.001, bounds.max.y - bounds.min.y);
  const wrapper = new THREE.Group();
  prop.position.sub(center).multiplyScalar(scale);
  prop.scale.multiplyScalar(scale);
  wrapper.add(prop);
  return wrapper;
}

function hangOrnaments(ctx: RoundContext, tree: THREE.Group, ornament: THREE.Object3D) {
  ornament.updateMatrixWorld(true);
  const ornaments: THREE.Matrix4[] = [];
  const count = Math.round(SUMMIT_Y * 1.5);
  for (let i = 0; i < count; i++) {
    const y = 2.1 + (i / count) * (SUMMIT_Y - 4.6);
    const angle = i * 2.39996 + (ctx.rng() - 0.5) * 0.45;
    const radius = canopyRadius(y) * (0.9 + ctx.rng() * 0.09);
    const size = 0.48 + ctx.rng() * 0.46;
    ornaments.push(new THREE.Matrix4().compose(
      polar(angle, radius, y),
      new THREE.Quaternion().setFromAxisAngle(UP, angle),
      v(size, size, size),
    ));
  }
  ornament.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const batch = new THREE.InstancedMesh(part.geometry.clone(), part.material, ornaments.length);
    ornaments.forEach((placement, i) => batch.setMatrixAt(i, placement.clone().multiply(part.matrixWorld)));
    batch.instanceMatrix.needsUpdate = true;
    tree.add(batch);
  });
}

function canopyRadius(y: number) {
  return TREE_RADIUS * Math.pow(Math.max(0, 1 - (y + 0.4) / SUMMIT_Y), 0.83);
}

export function decorateTree(ctx: RoundContext, visuals: CourseVisuals, ornament: THREE.Object3D) {
  const tree = new THREE.Group();
  tree.name = 'Evergreen and fairy lights';
  ctx.root.add(tree);
  const scale = SUMMIT_Y / 29;
  visuals.shape(tree, 'cylinder', 'dark-wood', v(0, (SUMMIT_Y - 4) * 0.5, 0), v(2.1, SUMMIT_Y + 4, 2.1));

  const layers = 10;
  const spacing = SUMMIT_Y / 10.62;
  for (let layer = 0; layer < layers; layer++) {
    const bottom = 0.35 + layer * spacing;
    const reach = canopyRadius(bottom);
    const height = Math.min(4.85 * scale, SUMMIT_Y - bottom);
    visuals.shape(tree, 'pine', 'pine', v(0, bottom + height * 0.5, 0), v(reach, height, reach));

    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8 + layer * 0.27;
      const ringR = reach * (0.78 + ctx.rng() * 0.11);
      const bough = polar(a, ringR * 0.93, bottom + 0.72 * scale);
      const yaw = new THREE.Quaternion().setFromAxisAngle(UP, a);
      visuals.shape(tree, 'bulb', 'pine', bough, v(reach * 0.24, 1.02 * scale, reach * 0.15), yaw);
      if (i % 2 === 0) {
        visuals.shape(tree, 'bulb', 'snow', bough.clone().add(v(0, 0.62 * scale, 0)), v(reach * 0.16, 0.34 * scale, reach * 0.105), yaw);
      }
      const bulb = polar(a + 0.08, ringR * 1.1, bottom + (0.44 + 0.28 * Math.cos(i * Math.PI / 4)) * scale);
      const color = (layer + i) % 5 === 0 ? 'glow-cold' : 'glow-warm';
      visuals.shape(tree, 'bulb', color, bulb, v(0.11 * scale, 0.13 * scale, 0.11 * scale));
    }
  }
  hangOrnaments(ctx, tree, ornament);

  const snow = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), visuals.material('snow'));
  snow.rotation.x = -Math.PI / 2;
  snow.position.y = -4.15;
  ctx.root.add(snow);
  for (let i = 0; i < 43; i++) {
    const angle = i * 2.39996;
    const radius = 24 + ctx.rng() * 32;
    const height = 2.8 + ctx.rng() * 5.6;
    const width = height * 0.34;
    const base = polar(angle, radius, -4.1);
    for (let j = 0; j < 3; j++) {
      const at = base.clone().add(v(0, height * (0.33 + j * 0.23), 0));
      const s = 1 - j * 0.22;
      visuals.shape(ctx.root, 'pine', 'pine', at, v(width * s, height * 0.62, width * s));
      visuals.shape(ctx.root, 'pine', 'snow', at.clone().add(v(0, height * 0.12, 0)), v(width * s * 0.78, height * 0.49, width * s * 0.78));
    }
  }
}
