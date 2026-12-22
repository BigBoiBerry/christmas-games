// The eight marked skerries: kinematic granite tops that sink and rise, each with a painted
// sea-mark (white disc, coloured symbol) on top and an iron pole with a coloured pennant.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoundContext } from '../types';
import { TOP, type SkerryDef } from './layout';
import { rockGeometry, rockHullPoints } from './rock';
import { flagTexture, MARKINGS, symbolGeometry, type Marking } from './symbols';

export interface Skerry {
  def: SkerryDef;
  marking: Marking;
  group: THREE.Group;
  pennant: THREE.Mesh;
  paint: THREE.Mesh;
  /** Per-rock materials (same shader programs, so no extra draw calls) for the safe glow and the
   *  doomed darkening. */
  rockMat: THREE.MeshStandardMaterial;
  paintMat: THREE.MeshStandardMaterial;
  pennantMat: THREE.MeshStandardMaterial;
  /** Current top height (world). */
  topY: number;
  shake: number;
}

function colourise(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Painted sea-mark: coloured rim, white disc, coloured symbol, merged into one geometry. */
function paintGeometry(m: Marking, r: number) {
  const discR = Math.min(r * 0.6, 1.75);
  const rim = colourise(new THREE.RingGeometry(discR, discR + 0.16, 40).rotateX(-Math.PI / 2), m.color);
  const disc = colourise(new THREE.CircleGeometry(discR, 40).rotateX(-Math.PI / 2), '#f4f1ea');
  const sym = colourise(symbolGeometry(m, discR * 1.5).translate(0, 0.008, 0), m.color);
  const parts = [rim, disc, sym].map((g) => (g.index ? g.toNonIndexed() : g));
  for (const p of parts) p.deleteAttribute('uv');
  const merged = mergeGeometries(parts)!;
  rim.dispose();
  disc.dispose();
  sym.dispose();
  return merged;
}

/** Iron sea-mark pole merged into the rock geometry. */
function poleGeometry(x: number, z: number, top: number) {
  const pole = colourise(new THREE.CylinderGeometry(0.06, 0.08, 2.9, 7).translate(x, top + 1.45, z), '#2b2f36');
  const knob = colourise(new THREE.SphereGeometry(0.14, 10, 6).translate(x, top + 2.95, z), '#d8b25a');
  const foot = colourise(new THREE.CylinderGeometry(0.22, 0.28, 0.16, 8).translate(x, top + 0.06, z), '#2b2f36');
  const parts = [pole, knob, foot].map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    return ng;
  });
  const merged = mergeGeometries(parts)!;
  return merged;
}

/** Resting self-glow of the painted sea-marks. */
export const PAINT_GLOW = 0.12;
/** Resting self-glow of the pennants. */
export const PENNANT_GLOW = 0.25;

export function buildSkerries(ctx: RoundContext, defs: SkerryDef[], owned: { dispose(): void }[]): Skerry[] {
  const R = ctx.RAPIER;
  return defs.map((def, i) => {
    const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, emissive: '#000000' });
    // Paint: lit so player shadows land on it, with a little self-glow so it reads at dusk.
    const paintMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.7, emissive: '#ffffff', emissiveIntensity: PAINT_GLOW,
    });
    owned.push(rockMat, paintMat);
    const marking = MARKINGS[i % MARKINGS.length];
    const group = new THREE.Group();
    group.position.set(def.x, 0, def.z);
    ctx.root.add(group);

    // Pole on the far shoulder (back row) or the outer side (nearer rows) so it never stands
    // between the camera and players on the rock behind.
    const backRow = def.z < -4;
    const pa = backRow ? -Math.PI / 2 - 0.5 + (i % 3) * 0.5 : def.x < -1 ? Math.PI + 0.45 : -0.45;
    const px = Math.cos(pa) * (def.r * 0.86);
    const pz = Math.sin(pa) * (def.r * 0.86);
    const rockGeo = rockGeometry({ r: def.r, top: TOP, bottom: -4.2, seed: i * 2.7 + 1, snow: 0.55 });
    const pole = poleGeometry(px, pz, TOP - 0.05);
    const merged = mergeGeometries([rockGeo.toNonIndexed(), pole])!;
    rockGeo.dispose();
    pole.dispose();
    merged.computeBoundingSphere();
    owned.push(merged);
    const rock = new THREE.Mesh(merged, rockMat);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);

    const paintGeo = paintGeometry(marking, def.r);
    owned.push(paintGeo);
    const paint = new THREE.Mesh(paintGeo, paintMat);
    paint.position.y = TOP + 0.075;
    paint.rotation.y = (i % 2 ? 0.12 : -0.1);
    paint.receiveShadow = true;
    group.add(paint);

    const tex = flagTexture(marking, 192, 128);
    const pennantMat = new THREE.MeshStandardMaterial({
      map: tex, side: THREE.DoubleSide, roughness: 0.8, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: PENNANT_GLOW,
    });
    const pennantGeo = new THREE.PlaneGeometry(1.25, 0.84).translate(0.66, 0, 0);
    owned.push(tex, pennantMat, pennantGeo);
    const pennant = new THREE.Mesh(pennantGeo, pennantMat);
    pennant.position.set(px, TOP + 2.35, pz);
    pennant.castShadow = false;
    group.add(pennant);

    const hull = R.ColliderDesc.convexHull(rockHullPoints(def.r, TOP, -4.2));
    ctx.physics.addKinematic(group, [hull ?? R.ColliderDesc.cylinder(2.5, def.r).setTranslation(0, TOP - 2.5, 0)]);
    return { def, marking, group, pennant, paint, rockMat, paintMat, pennantMat, topY: TOP, shake: 0 };
  });
}
