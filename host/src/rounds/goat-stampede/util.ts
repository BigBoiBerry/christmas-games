// Prop baking helper (copy of the one in present-panic): merges art-kit props into a few meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Bakes the InstancedMesh children of several `art.propInstanced` results into ONE static mesh
 *  per distinct material (art-kit materials are shared across props), so a dozen different props
 *  cost only as many draw calls as there are materials. The source instanced meshes are dropped. */
export function bakeProps(parent: THREE.Object3D, sources: THREE.Object3D[], opts: { cast?: boolean; colorTol?: number } = {}): THREE.Mesh[] {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const m4 = new THREE.Matrix4();
  for (const src of sources) {
    src.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh) return;
      const mat = im.material as THREE.Material;
      let list = byMat.get(mat);
      if (!list) byMat.set(mat, (list = []));
      const base = im.geometry.index ? im.geometry.toNonIndexed() : im.geometry;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m4);
        const g = base.clone();
        g.applyMatrix4(m4);
        list.push(g);
      }
      if (base !== im.geometry) base.dispose();
      im.dispose();
    });
  }
  // Fold near-identical colours into the biggest material (distant scenery: nobody sees the difference).
  if (opts.colorTol) {
    type Std = THREE.MeshStandardMaterial;
    const vcount = (l: THREE.BufferGeometry[]) => l.reduce((n, g) => n + g.attributes.position.count, 0);
    const mats = [...byMat.keys()].sort((a, b) => vcount(byMat.get(b)!) - vcount(byMat.get(a)!));
    const reps: Std[] = [];
    for (const m of mats as Std[]) {
      const lit = (m.emissiveIntensity ?? 0) > 0 && m.emissive && m.emissive.getHex() !== 0;
      const rep = lit ? undefined : reps.find((r) => {
        const rl = (r.emissiveIntensity ?? 0) > 0 && r.emissive && r.emissive.getHex() !== 0;
        if (rl || !r.color || !m.color || r.map !== m.map) return false;
        // White-tinted materials get their real colour from a texture/shader: only merge those with the same kind.
        if ((r.color.getHex() === 0xffffff || m.color.getHex() === 0xffffff) && r.name !== m.name) return false;
        return Math.hypot(r.color.r - m.color.r, r.color.g - m.color.g, r.color.b - m.color.b) < opts.colorTol!;
      });
      if (!rep) {
        reps.push(m);
        continue;
      }
      byMat.get(rep)!.push(...byMat.get(m)!);
      byMat.delete(m);
    }
  }
  const out: THREE.Mesh[] = [];
  for (const [mat, list] of byMat) {
    const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !!opts.cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    out.push(mesh);
    if (list.length > 1) for (const g of list) g.dispose();
  }
  return out;
}
