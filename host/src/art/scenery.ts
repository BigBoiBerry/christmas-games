// Cheap distant scenery: mountain ring (camera-following, pre-hazed), ground disc (grid-snapped so
// its texture stays world-fixed), and world-fixed instanced pines / houses scattered on a grid
// around the camera, never inside the play area. ~6 draw calls total, no shadows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getMaterial } from './materials';

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
};
const hashCell = (x: number, z: number, salt: number) => {
  let h = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(salt, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function paint(g: THREE.BufferGeometry, c: THREE.ColorRepresentation, tint = 0): THREE.BufferGeometry {
  const col = new THREE.Color(c);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b, tint], i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  return g.index ? g.toNonIndexed() : g;
}
const strip = (g: THREE.BufferGeometry) => {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return g;
};
function part(g: THREE.BufferGeometry, c: THREE.ColorRepresentation, m: THREE.Matrix4, tint = 0) {
  g.applyMatrix4(m);
  return paint(strip(g.index ? g.toNonIndexed() : g), c, tint);
}
const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);

/** Stylised snowy pine, ~8 m tall, base at y=0. */
export function pineGeometry(snow = 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [part(new THREE.CylinderGeometry(0.35, 0.5, 1.6, 6), '#5a3a22', T(0, 0.8, 0))];
  const tiers = [
    [3.0, 3.2, 1.3],
    [2.3, 2.8, 3.2],
    [1.5, 2.4, 5.0],
  ];
  tiers.forEach(([r, h, y], i) => {
    parts.push(part(new THREE.ConeGeometry(r, h, 7), i === 0 ? '#1d5a3a' : '#22684a', T(0, y + h / 2, 0), 1));
    if (snow > 0) parts.push(part(new THREE.ConeGeometry(r * 0.62, h * 0.42, 7), '#f3f7ff', T(0, y + h * 0.79, 0)));
  });
  return mergeGeometries(parts)!;
}

/** Norwegian wooden house, base at y=0, front (door/windows) toward +Z. Wall boards are tintable
 *  (color.a = 1: falu red / ochre / white per instance); trim, frames and snow stay white. */
function houseGeometry(): { body: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const W = 7;
  const D = 5;
  const H = 3.4;
  parts.push(part(new THREE.BoxGeometry(W, 0.5, D + 0.2), '#77736e', T(0, 0.25, 0)));
  parts.push(part(new THREE.BoxGeometry(W, H, D), '#ffffff', T(0, 0.5 + H / 2, 0), 1));
  // vertical battens (reads as board cladding even from afar)
  for (let i = 1; i < 8; i++) {
    const x = -W / 2 + (i * W) / 8;
    for (const z of [D / 2 + 0.03, -D / 2 - 0.03]) parts.push(part(new THREE.BoxGeometry(0.1, H, 0.06), '#d8d8d8', T(x, 0.5 + H / 2, z), 1));
  }
  // white corner boards + eave boards
  for (const sx of [1, -1]) for (const sz of [1, -1]) parts.push(part(new THREE.BoxGeometry(0.28, H, 0.28), '#f4f1ea', T((sx * W) / 2, 0.5 + H / 2, (sz * D) / 2)));
  const top = 0.5 + H;
  // gable walls (tinted) + steep roof (dark eave edge, thick snow)
  const R = 2.3;
  const gab = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
  gab.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  gab.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  gab.applyMatrix4(new THREE.Matrix4().makeScale(W - 0.02, R / 1.5, D / Math.sqrt(3)));
  parts.push(part(gab, '#ffffff', T(0, top + R / 3, 0), 1));
  const a = Math.atan2(R, D / 2);
  const len = Math.hypot(D / 2, R) + 0.6;
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(0, -R, (s * D) / 2).normalize();
    const n = new THREE.Vector3(0, D / 2, s * R).normalize();
    const c = new THREE.Vector3(0, top + R / 2, (s * D) / 4).addScaledVector(dir, 0.3);
    const rot = new THREE.Matrix4().makeRotationX(s * a);
    const r1 = c.clone().addScaledVector(n, 0.1);
    parts.push(part(new THREE.BoxGeometry(W + 0.8, 0.2, len), '#3a2c26', new THREE.Matrix4().makeTranslation(r1.x, r1.y, r1.z).multiply(rot)));
    const r2 = c.clone().addScaledVector(n, 0.34).addScaledVector(dir, 0.05);
    parts.push(part(new THREE.BoxGeometry(W + 0.7, 0.3, len - 0.15), '#f3f7ff', new THREE.Matrix4().makeTranslation(r2.x, r2.y, r2.z).multiply(rot)));
  }
  parts.push(part(new THREE.BoxGeometry(0.8, 1.8, 0.8), '#eeeae2', T(1.9, top + R - 0.2, -0.6)));
  parts.push(part(new THREE.BoxGeometry(1.0, 0.25, 1.0), '#f3f7ff', T(1.9, top + R + 0.75, -0.6)));
  // door with white frame
  parts.push(part(new THREE.BoxGeometry(1.5, 2.4, 0.1), '#f4f1ea', T(0, 0.5 + 1.2, D / 2 + 0.06)));
  parts.push(part(new THREE.BoxGeometry(1.15, 2.15, 0.12), '#2f5649', T(0, 0.5 + 1.08, D / 2 + 0.08)));
  const w: THREE.BufferGeometry[] = [];
  const win = (x: number, y: number, z: number, ry: number, ww: number, wh: number) => {
    const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(ry));
    const at = (g: THREE.BufferGeometry, ox: number, oy: number, oz: number) => g.applyMatrix4(new THREE.Matrix4().makeTranslation(ox, oy, oz)).applyMatrix4(m);
    parts.push(paint(strip(at(new THREE.BoxGeometry(ww + 0.3, wh + 0.3, 0.08), 0, 0, 0.0).toNonIndexed()), '#f4f1ea'));
    parts.push(paint(strip(at(new THREE.BoxGeometry(0.09, wh, 0.1), 0, 0, 0.08).toNonIndexed()), '#f4f1ea'));
    parts.push(paint(strip(at(new THREE.BoxGeometry(ww, 0.09, 0.1), 0, 0, 0.08).toNonIndexed()), '#f4f1ea'));
    w.push(paint(strip(at(new THREE.PlaneGeometry(ww, wh), 0, 0, 0.05)), '#ffffff'));
  };
  for (const x of [-2.3, 2.3]) win(x, 2.3, D / 2 + 0.02, 0, 1.1, 1.25);
  for (const x of [-1.9, 1.9]) win(x, 2.3, -D / 2 - 0.02, Math.PI, 1.0, 1.15);
  for (const sx of [1, -1]) {
    win((sx * W) / 2 + sx * 0.02, 2.3, 0, (sx * Math.PI) / 2, 1.0, 1.15);
    win((sx * W) / 2 + sx * 0.02, top + 0.8, 0, (sx * Math.PI) / 2, 0.7, 0.75);
  }
  return { body: mergeGeometries(parts)!, windows: mergeGeometries(w)! };
}

/** Bare winter birch, ~8 m (like the pines), white trunk with dark marks, snow on branches. */
export function birchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(part(new THREE.CylinderGeometry(0.16, 0.36, 7.2, 6), '#f1eee6', T(0, 3.6, 0)));
  for (const [y, s] of [
    [1.0, 0.36],
    [2.1, 0.31],
    [3.4, 0.27],
    [4.6, 0.22],
  ] as const)
    parts.push(part(new THREE.CylinderGeometry(s, s, 0.22, 6), '#2e2826', T(0, y, 0)));
  // thin upward branches; fine twigs at the tips give the purple-brown winter crown
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const y = 2.8 + i * 0.42;
    const L = 3.0 - i * 0.16;
    const g = new THREE.CylinderGeometry(0.03, 0.1, L, 4);
    g.translate(0, L / 2, 0);
    const m = new THREE.Matrix4().makeTranslation(0, y, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-0.55 + (i % 3) * 0.08));
    parts.push(part(g, i % 3 === 0 ? '#e9e4da' : '#5e4448', m));
    for (const [t, side] of [
      [0.55, 1],
      [0.8, -1],
    ] as const) {
      const tw = new THREE.CylinderGeometry(0.015, 0.04, L * 0.45, 3);
      tw.translate(0, L * 0.225, 0);
      const tm = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, L * t, 0)).multiply(new THREE.Matrix4().makeRotationX(side * 0.6));
      parts.push(part(tw, '#6e5052', tm));
    }
    if (i % 2 === 0) {
      const sn = new THREE.BoxGeometry(0.2, L * 0.45, 0.1);
      sn.translate(0, L * 0.4, 0.07);
      parts.push(part(sn, '#f3f7ff', m.clone()));
    }
  }
  return mergeGeometries(parts)!;
}

/** Medieval stone-church silhouette (Fjære style) for the backdrop, ~19 m, front +Z: grey
 *  fieldstone nave + lower chancel (+X), west tower (−X) with a tall dark octagonal spire. */
function churchGeometry(): { body: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const stone = '#9d978f';
  const roof = '#3b3330';
  const snow = '#f3f7ff';
  const prism = (w: number, d: number, r: number, c: string, m: THREE.Matrix4) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
    g.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    g.applyMatrix4(new THREE.Matrix4().makeScale(w, r / 1.5, d / Math.sqrt(3)));
    g.translate(0, r / 3, 0);
    parts.push(part(g, c, m));
  };
  // nave + roof (dark with a thick snow layer)
  parts.push(part(new THREE.BoxGeometry(11, 5, 7), stone, T(0, 2.5, 0)));
  prism(11.6, 8.2, 3.8, roof, T(0, 5, 0));
  prism(11.2, 7.0, 3.3, snow, T(0, 5.45, 0));
  // chancel (+X)
  parts.push(part(new THREE.BoxGeometry(5, 4.2, 5.2), stone, T(7.6, 2.1, 0)));
  prism(5.4, 6.2, 2.7, roof, T(7.6, 4.2, 0));
  prism(5.2, 5.2, 2.35, snow, T(7.6, 4.6, 0));
  // west tower (−X) + octagonal spire with a snowy skirt
  parts.push(part(new THREE.BoxGeometry(4.4, 9.5, 4.4), stone, T(-7.3, 4.75, 0)));
  parts.push(part(new THREE.BoxGeometry(4.8, 0.35, 4.8), '#c9c3b8', T(-7.3, 9.6, 0)));
  const sp = new THREE.ConeGeometry(2.7, 9, 8, 1);
  sp.rotateY(Math.PI / 8);
  parts.push(part(sp, roof, T(-7.3, 9.75 + 4.5, 0)));
  const skirt = new THREE.CylinderGeometry(2.45, 2.85, 1.0, 8, 1);
  skirt.rotateY(Math.PI / 8);
  parts.push(part(skirt, snow, T(-7.3, 10.25, 0)));
  parts.push(part(new THREE.BoxGeometry(0.12, 1.4, 0.12), '#e0b850', T(-7.3, 19.4, 0)));
  parts.push(part(new THREE.BoxGeometry(0.7, 0.12, 0.12), '#e0b850', T(-7.3, 19.6, 0)));
  const w: THREE.BufferGeometry[] = [];
  for (const x of [-3.2, 0, 3.2]) w.push(paint(strip(new THREE.PlaneGeometry(0.85, 1.9).translate(x, 2.9, 3.52)), '#ffffff'));
  w.push(paint(strip(new THREE.PlaneGeometry(0.7, 1.5).translate(7.6, 2.4, 2.62)), '#ffffff'));
  for (const x of [-7.8, -6.8]) w.push(paint(strip(new THREE.PlaneGeometry(0.45, 1.2).translate(x, 7.4, 2.22)), '#ffffff'));
  return { body: mergeGeometries(parts)!, windows: mergeGeometries(w)! };
}

/** Distant granite skerry, ~6 m wide (scaled per instance), base at the waterline, skirt to −1.5 m.
 *  Granite is tintable (alpha 1); snow patches on the crown and the wet band stay as painted. */
function skerryGeometry(): THREE.BufferGeometry {
  const SEG = 14;
  const prof: [number, number][] = [
    [0, 1.2],
    [0.45, 1.12],
    [0.72, 0.9],
    [0.9, 0.5],
    [1.0, 0.06],
    [1.1, -1.5],
  ];
  const pos: number[] = [];
  const idx: number[] = [];
  prof.forEach(([f, y], ri) => {
    for (let k = 0; k <= SEG; k++) {
      const a = (k / SEG) * Math.PI * 2;
      const R = 3 * f * (1 + 0.12 * Math.sin(2 * a + 0.7) + 0.07 * Math.sin(3 * a + 2.1));
      pos.push(Math.cos(a) * R, y + (ri > 0 && ri < 4 ? 0.06 * Math.sin(a * 5 + ri) : 0), Math.sin(a) * R);
    }
  });
  for (let r = 0; r < prof.length - 1; r++)
    for (let k = 0; k < SEG; k++) {
      const a = r * (SEG + 1) + k;
      const b = a + SEG + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  const P = g.attributes.position;
  const col = new Float32Array(P.count * 4);
  const granite = new THREE.Color('#b3a49c');
  const wet = new THREE.Color('#57524f');
  const snowC = new THREE.Color('#f3f7ff');
  for (let t = 0; t < P.count; t += 3) {
    const cy = (P.getY(t) + P.getY(t + 1) + P.getY(t + 2)) / 3;
    const ang = Math.atan2(P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2), P.getX(t) + P.getX(t + 1) + P.getX(t + 2));
    const snowy = cy > 0.95 && Math.sin(ang * 3 + 0.8) > -0.35;
    const c = snowy ? snowC : cy < 0.2 ? wet : granite;
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b, snowy || cy < 0.2 ? 0 : 1], (t + k) * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.deleteAttribute('uv');
  return g;
}

/** Distant lighthouse for the horizon: white tower, red cap, glowing lantern and a sweeping beam
 *  (two additive cones that fade out). ~22 m. Animate with `update(dt)`. */
export function farLighthouse() {
  const group = new THREE.Group();
  group.name = 'art:far-lighthouse';
  const parts: THREE.BufferGeometry[] = [];
  const tower = new THREE.CylinderGeometry(1.6, 2.0, 15, 4);
  tower.rotateY(Math.PI / 4);
  parts.push(part(tower, '#eeece6', T(0, 7.5 + 2, 0)));
  parts.push(part(new THREE.BoxGeometry(9, 4.5, 5.5), '#f2efe6', T(5.6, 2.25 + 2, 0)));
  const roof = new THREE.CylinderGeometry(1, 1, 1, 3, 1);
  roof.applyMatrix4(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  roof.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  roof.applyMatrix4(new THREE.Matrix4().makeScale(9.6, 2.4 / 1.5, 6.2 / Math.sqrt(3)));
  parts.push(part(roof, '#2f2c2e', T(5.6, 4.5 + 2 + 0.8, 0)));
  parts.push(part(new THREE.BoxGeometry(3.6, 0.4, 3.6), '#eeece6', T(0, 17.2, 0)));
  parts.push(part(new THREE.CylinderGeometry(1.25, 1.25, 0.15, 12), '#b3221c', T(0, 19.4, 0)));
  parts.push(part(new THREE.SphereGeometry(1.25, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), '#b3221c', T(0, 19.5, 0)));
  // granite islet under it
  const rock = new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  rock.scale(16, 2.4, 11);
  parts.push(part(rock, '#9a8f8a', T(3, -0.4, 0)));
  const body = new THREE.Mesh(mergeGeometries(parts)!, scatterMaterial());
  group.add(body);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0c0').multiplyScalar(6), fog: false });
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.7, 8), lampMat);
  lamp.position.y = 18.4;
  group.add(lamp);
  // beam: a long open cone along +X with per-vertex alpha fading to the tip
  const L = 70;
  const cone = new THREE.CylinderGeometry(0.6, 7, L, 16, 6, true);
  cone.translate(0, L / 2, 0);
  cone.rotateZ(-Math.PI / 2);
  const P = cone.attributes.position;
  const ca = new Float32Array(P.count * 4);
  for (let i = 0; i < P.count; i++) {
    const t = THREE.MathUtils.clamp(P.getX(i) / L, 0, 1);
    ca.set([1, 0.93, 0.75, Math.pow(1 - t, 1.6) * 0.32], i * 4);
  }
  cone.setAttribute('color', new THREE.BufferAttribute(ca, 4));
  const beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
  const beam = new THREE.Group();
  beam.position.y = 18.4;
  const b1 = new THREE.Mesh(cone, beamMat);
  const b2 = new THREE.Mesh(cone, beamMat);
  b2.rotation.y = Math.PI;
  beam.add(b1, b2);
  group.add(beam);
  for (const o of [body, lamp, b1, b2]) o.frustumCulled = false;
  return {
    group,
    update(dt: number) {
      beam.rotation.y += dt * 0.7;
    },
    dispose() {
      body.geometry.dispose();
      (body.material as THREE.Material).dispose();
      lamp.geometry.dispose();
      lampMat.dispose();
      cone.dispose();
      beamMat.dispose();
    },
  };
}

/** Lambert with vertex colours; instanceColor only tints vertices whose colour alpha is 1. */
function scatterMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR_ALPHA )
        vColor = color;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = mix(vColor.rgb, vColor.rgb * instanceColor.rgb, color.a);
        #endif
        vColor.a = 1.0;
      #else
        #include <color_vertex>
      #endif`,
    );
  };
  m.customProgramCacheKey = () => 'art-scatter';
  return m;
}

// ---- mountains ------------------------------------------------------------------------------

export interface MountainParams {
  near: THREE.ColorRepresentation;
  far: THREE.ColorRepresentation;
  snow: THREE.ColorRepresentation;
  haze: THREE.ColorRepresentation;
  height: number;
  seed: number;
  /** width/height factor (default 1). <1 = steep fjord walls */
  steep?: number;
  /** ring radius factor (default 1) */
  radiusScale?: number;
  /** Sørlandet look: low, rounded granite hills/islands with dark forest and patchy snow instead
   *  of sharp peaks (`near` is then the forest colour, `far` the far-ridge colour). */
  round?: boolean;
}

export function mountainRing(p: MountainParams): THREE.Mesh {
  const r = rng(p.seed);
  const haze = new THREE.Color(p.haze);
  const snow = new THREE.Color(p.snow);
  const L = new THREE.Vector3(-0.55, 0.6, 0.35).normalize(); // fake key light for facets
  const pos: number[] = [];
  const col: number[] = [];
  const layers = [
    { radius: 480 * (p.radiusScale ?? 1), count: Math.round(46 / Math.sqrt(p.steep ?? 1)), h: p.height * 1.15, col: new THREE.Color(p.far), haze: 0.36 },
    { radius: 380 * (p.radiusScale ?? 1), count: Math.round(38 / Math.sqrt(p.steep ?? 1)), h: p.height * 0.8, col: new THREE.Color(p.near), haze: 0.12 },
  ];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const n = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  for (const Ly of layers) {
    for (let i = 0; i < Ly.count; i++) {
      const ang = ((i + r() * 0.6) / Ly.count) * Math.PI * 2;
      const rad = Ly.radius + (r() - 0.5) * 50;
      const cx = Math.cos(ang) * rad;
      const cz = Math.sin(ang) * rad;
      const h = Ly.h * (0.35 + r() * 0.6);
      const w = h * (0.95 + r() * 0.6) * (p.steep ?? 1);
      const sides = p.round ? 10 + Math.floor(r() * 3) : 6 + Math.floor(r() * 3);
      const base = -40;
      if (p.round) {
        roundHill(cx, cz, h, w * 1.35, sides, Ly, base);
        continue;
      }
      // ring of base points + a jittered shoulder ring + apex
      const ring: THREE.Vector3[] = [];
      const shoulder: THREE.Vector3[] = [];
      const rot = r() * 6;
      for (let k = 0; k < sides; k++) {
        const t = rot + (k / sides) * Math.PI * 2;
        const rr = w * (0.8 + r() * 0.4);
        ring.push(new THREE.Vector3(cx + Math.cos(t) * rr, base, cz + Math.sin(t) * rr));
        const sr = rr * (0.42 + r() * 0.12);
        shoulder.push(new THREE.Vector3(cx + Math.cos(t + 0.2) * sr, h * (0.5 + r() * 0.12), cz + Math.sin(t + 0.2) * sr));
      }
      const apex = new THREE.Vector3(cx + (r() - 0.5) * w * 0.2, h, cz + (r() - 0.5) * w * 0.2);
      const tri = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3) => {
        a.copy(p0);
        b.copy(p1);
        c.copy(p2);
        n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
        if (n.dot(e1.set((a.x + b.x + c.x) / 3 - cx, 0, (a.z + b.z + c.z) / 3 - cz)) < 0) {
          // keep outward winding
          const t = b.clone();
          b.copy(c);
          c.copy(t);
          n.negate();
        }
        const lit = 0.62 + 0.38 * Math.max(0, n.dot(L));
        for (const v of [a, b, c]) {
          pos.push(v.x, v.y, v.z);
          const k = THREE.MathUtils.smoothstep(v.y, h * 0.56, h * 0.74);
          const cc = Ly.col.clone().lerp(snow, k).multiplyScalar(lit);
          const fade = THREE.MathUtils.clamp(1 - (v.y - base) / (h - base), 0, 1);
          cc.lerp(haze, Math.min(0.9, Ly.haze + fade * 0.3));
          col.push(cc.r, cc.g, cc.b);
        }
      };
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        tri(ring[k], ring[k2], shoulder[k2]);
        tri(ring[k], shoulder[k2], shoulder[k]);
        tri(shoulder[k], shoulder[k2], apex);
      }
    }
  }
  /** Rounded dome: forest-dark flanks, bare granite shoulders, patchy snow on the crown. */
  function roundHill(cx: number, cz: number, h: number, w: number, sides: number, Ly: { col: THREE.Color; haze: number }, base: number) {
    const prof = [
      [1.0, base],
      [0.86, h * 0.3],
      [0.66, h * 0.66],
      [0.4, h * 0.9],
      [0.0, h],
    ];
    const rot = r() * 6;
    const rings: THREE.Vector3[][] = prof.map(([f, y], i) => {
      const out: THREE.Vector3[] = [];
      for (let k = 0; k < sides; k++) {
        const t = rot + (k / sides) * Math.PI * 2;
        const rr = w * f * (i === 0 ? 1 : 0.88 + r() * 0.24);
        out.push(new THREE.Vector3(cx + Math.cos(t) * rr, y + (i > 0 && i < prof.length - 1 ? (r() - 0.5) * h * 0.08 : 0), cz + Math.sin(t) * rr));
      }
      return out;
    });
    const granite = new THREE.Color(Ly.col).lerp(new THREE.Color('#b9aba6'), 0.35);
    const forest = new THREE.Color(Ly.col).multiplyScalar(0.62);
    const seedSnow = r() * 10;
    const hill = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3) => {
      a.copy(p0);
      b.copy(p1);
      c.copy(p2);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      if (n.dot(e1.set((a.x + b.x + c.x) / 3 - cx, 0, (a.z + b.z + c.z) / 3 - cz)) < 0) {
        const t = b.clone();
        b.copy(c);
        c.copy(t);
        n.negate();
      }
      const lit = 0.66 + 0.34 * Math.max(0, n.dot(L));
      const cyF = (a.y + b.y + c.y) / 3;
      const ang = Math.atan2((a.z + b.z + c.z) / 3 - cz, (a.x + b.x + c.x) / 3 - cx);
      for (const v of [a, b, c]) {
        pos.push(v.x, v.y, v.z);
        const hy = THREE.MathUtils.clamp(v.y / h, 0, 1);
        // forest low, granite shoulders, snow patches on top (per-face noise so it's patchy)
        const patch = 0.5 + 0.5 * Math.sin(ang * 3 + seedSnow + cyF * 0.15);
        const cc = forest.clone().lerp(granite, THREE.MathUtils.smoothstep(hy + patch * 0.15, 0.45, 0.8) * 0.8);
        cc.lerp(snow, THREE.MathUtils.smoothstep(hy * 0.75 + patch * 0.3, 0.68, 0.95) * 0.85);
        cc.multiplyScalar(lit);
        const fade = THREE.MathUtils.clamp(1 - (v.y - base) / (h - base), 0, 1);
        cc.lerp(haze, Math.min(0.9, Ly.haze + fade * 0.25));
        col.push(cc.r, cc.g, cc.b);
      }
    };
    for (let i = 0; i < rings.length - 1; i++) {
      const A = rings[i];
      const B = rings[i + 1];
      for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        hill(A[k], A[k2], B[k2]);
        if (i < rings.length - 2) hill(A[k], B[k2], B[k]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'art:mountains';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1e5;
  return mesh;
}

// ---- scatter (pines / houses) -------------------------------------------------------------------

export interface ScatterParams {
  pines: number; // density 0..1 per cell
  houses: number;
  snowyPines: number;
  windowColor: THREE.ColorRepresentation;
  windowGlow: number;
  wallTints: THREE.ColorRepresentation[];
  radius: number;
  cell: number;
  /** share of trees that are birches (0..1) */
  birches?: number;
  /** stave-church silhouettes around the play area, one per this many metres of perimeter (0 = none) */
  churchEvery?: number;
  /** fjord: open water out to `radius` m from the play-area centre, then a snowy shore `height` m
   *  above the env ground with `boathouses` red boathouses along it */
  shore?: { radius: number; height: number; boathouses: number; color?: THREE.ColorRepresentation };
  /** Open-water archipelago: density (0..1 per cell) of distant granite skerries/islets. Use with a
   *  water ground. Trees (and houses) then only grow on the bigger islets. */
  skerries?: number;
  /** Sørlandet coast: land out to `radius` m from the play-area centre, then a low rounded granite
   *  shoreline and open sea beyond. Nothing is scattered on the sea. */
  coast?: { radius: number };
  /** houses square to the grid (streets of a town) instead of loosely facing the play area */
  rows?: boolean;
}

interface Fixed {
  m: THREE.Matrix4;
  c: THREE.Color;
}

export class Scatter {
  readonly group = new THREE.Group();
  private pines: THREE.InstancedMesh;
  private birches: THREE.InstancedMesh | null = null;
  private houses: THREE.InstancedMesh | null = null;
  private windows: THREE.InstancedMesh | null = null;
  private churches: THREE.InstancedMesh | null = null;
  private churchWindows: THREE.InstancedMesh | null = null;
  private shore: THREE.Mesh | null = null;
  private rocks: THREE.InstancedMesh | null = null;
  private coastMeshes: THREE.Mesh[] = [];
  private fixedHouses: Fixed[] = [];
  private landmarks: THREE.Vector2[] = [];
  private lastCx = Infinity;
  private lastCz = Infinity;
  private exclude = new THREE.Box2(new THREE.Vector2(-1e-3, -1e-3), new THREE.Vector2(1e-3, 1e-3));
  private center = new THREE.Vector2();
  private groundY = 0;
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private density = 1;

  constructor(private p: ScatterParams) {
    const maxCells = Math.ceil(((Math.PI * p.radius * p.radius) / (p.cell * p.cell)) * 1.05);
    const mat = scatterMaterial();
    this.mats.push(mat);
    const wm = new THREE.MeshBasicMaterial({ color: new THREE.Color(p.windowColor).multiplyScalar(p.windowGlow), vertexColors: false });
    this.mats.push(wm);
    const inst = (geo: THREE.BufferGeometry, m: THREE.Material, n: number, name: string, tint: boolean) => {
      const im = new THREE.InstancedMesh(geo, m, n);
      if (tint) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
      im.name = name;
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      this.geos.push(geo);
      return im;
    };
    const np = Math.ceil(maxCells * Math.max(0.05, p.pines)) + 8;
    this.pines = inst(pineGeometry(p.snowyPines), mat, np, 'art:forest', true);
    if (p.birches) this.birches = inst(birchGeometry(), mat, Math.ceil(np * Math.min(1, p.birches * 1.3)) + 8, 'art:birches', true);
    if (p.houses > 0 || p.shore) {
      const { body, windows } = houseGeometry();
      const n = Math.ceil(maxCells * p.houses) + 8 + (p.shore?.boathouses ?? 0);
      this.houses = inst(body, mat, n, 'art:houses', true);
      this.windows = inst(windows, wm, n, 'art:windows', false);
    }
    if (p.skerries) this.rocks = inst(skerryGeometry(), mat, Math.ceil(maxCells * p.skerries) + 8, 'art:skerries', true);
    if (p.churchEvery) {
      const { body, windows } = churchGeometry();
      this.churches = inst(body, mat, 8, 'art:churches', false);
      this.churchWindows = inst(windows, wm, 8, 'art:church-windows', false);
    }
  }

  setDensity(d: number) {
    this.density = d;
    this.lastCx = Infinity;
  }

  setExclusion(box: THREE.Box2, groundY: number) {
    this.exclude.copy(box);
    box.getCenter(this.center);
    this.groundY = groundY;
    this.lastCx = Infinity;
    this.placeFixed();
  }

  /** World-fixed set pieces around the play area: stave churches, fjord shore + boathouses. */
  private placeFixed() {
    const ctr = this.center;
    const half = this.exclude.getSize(new THREE.Vector2()).multiplyScalar(0.5);
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const shore = this.p.shore;
    const baseY = this.groundY + (shore?.height ?? 0);
    this.landmarks = [];
    // churches: spaced along the perimeter of the play area grown by a margin
    if (this.churches && this.churchWindows && this.p.churchEvery) {
      const margin = shore ? Math.max(shore.radius - Math.hypot(half.x, half.y), 0) + 30 : 42;
      const hx = half.x + margin;
      const hz = half.y + margin;
      const per = 4 * (hx + hz);
      const n = Math.min(8, Math.max(2, Math.round(per / this.p.churchEvery)));
      let k = 0;
      for (let i = 0; i < n; i++) {
        // walk the rectangle perimeter
        let d = ((i + 0.37) / n) * per;
        let x = 0;
        let z = 0;
        if ((d -= 2 * hx) < 0) [x, z] = [hx + d, -hz];
        else if ((d -= 2 * hz) < 0) [x, z] = [hx, hz + d];
        else if ((d -= 2 * hx) < 0) [x, z] = [-hx - d, hz];
        else [x, z] = [-hx, -hz - (d - 2 * hz)];
        const wx = ctr.x + x;
        const wz = ctr.y + z;
        q.setFromAxisAngle(up, Math.atan2(ctr.x - wx, ctr.y - wz) + 0.5);
        const sc = 1.05 + hashCell(i, 3, 41) * 0.3;
        m.compose(new THREE.Vector3(wx, shore ? baseY : this.groundY, wz), q, new THREE.Vector3(sc, sc, sc));
        this.churches.setMatrixAt(k, m);
        this.churchWindows.setMatrixAt(k, m);
        this.landmarks.push(new THREE.Vector2(wx, wz));
        k++;
      }
      this.churches.count = this.churchWindows.count = k;
      this.churches.instanceMatrix.needsUpdate = true;
      this.churchWindows.instanceMatrix.needsUpdate = true;
    }
    // Sørlandet coastline: low rounded granite shore, open sea beyond
    if (this.p.coast) this.placeCoast(this.p.coast.radius);
    // fjord shore ring + boathouses on it
    this.fixedHouses = [];
    if (shore) {
      if (!this.shore) {
        const R = shore.radius;
        const h = shore.height;
        const prof = [new THREE.Vector2(R - 9, -2), new THREE.Vector2(R - 5, h * 0.35), new THREE.Vector2(R - 2, h * 0.85), new THREE.Vector2(R, h), new THREE.Vector2(R + 40, h + 2), new THREE.Vector2(900, h + 30)];
        const geo = new THREE.LatheGeometry(prof, 72);
        const col = new THREE.Color(shore.color ?? '#eef3fb');
        const n = geo.attributes.position.count;
        const ca = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          const y = geo.attributes.position.getY(i);
          // dark wet rocks at the waterline, snow above
          const c = y < h * 0.5 ? new THREE.Color('#3d4656').lerp(col, Math.max(0, y / (h * 0.5))) : col;
          ca.set([c.r, c.g, c.b, 0], i * 4);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(ca, 4));
        geo.deleteAttribute('uv');
        const sm = scatterMaterial();
        sm.side = THREE.DoubleSide;
        this.mats.push(sm);
        this.shore = new THREE.Mesh(geo, sm);
        this.shore.name = 'art:shore';
        this.shore.receiveShadow = false;
        this.shore.frustumCulled = false;
        this.group.add(this.shore);
        this.geos.push(geo);
      }
      this.shore.position.set(ctr.x, this.groundY, ctr.y);
      const tints = ['#a3261c', '#a3261c', '#b8452a', '#8f2a1f', '#e8e2d4'];
      for (let i = 0; i < shore.boathouses; i++) {
        const a = (i / shore.boathouses) * Math.PI * 2 + hashCell(i, 7, 51) * 0.9;
        const r = shore.radius + 4 + hashCell(i, 9, 53) * 3;
        const wx = ctr.x + Math.cos(a) * r;
        const wz = ctr.y + Math.sin(a) * r;
        // gable end toward the water
        q.setFromAxisAngle(up, Math.atan2(ctr.x - wx, ctr.y - wz) + Math.PI / 2);
        const sc = 0.75 + hashCell(i, 11, 57) * 0.25;
        this.fixedHouses.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(wx, baseY, wz), q.clone(), new THREE.Vector3(sc * 1.15, sc, sc * 0.85)), c: new THREE.Color(tints[i % tints.length]) });
        this.landmarks.push(new THREE.Vector2(wx, wz));
      }
    }
  }

  private placeCoast(R: number) {
    if (!this.coastMeshes.length) {
      // shore: lathe profile (radius, height above the ground) with an outward-only wobble, so the
      // sea ring (inner radius R + 1, 0.15 above the ground) always starts under dry land
      const prof = [
        [R - 12, 0.0],
        [R - 4, 0.25],
        [R, 0.6],
        [R + 3, 0.4],
        [R + 6, -0.6],
        [R + 9, -2],
      ].map(([x, y]) => new THREE.Vector2(x, y));
      const geo = new THREE.LatheGeometry(prof, 120);
      const P = geo.attributes.position;
      const ca = new Float32Array(P.count * 4);
      const snowC = new THREE.Color('#eef3fb');
      const granite = new THREE.Color('#a99d97');
      const wet = new THREE.Color('#4f4b4a');
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i);
        const z = P.getZ(i);
        const a = Math.atan2(z, x);
        const off = R * (0.05 + 0.04 * Math.sin(3 * a + 1.3) + 0.025 * Math.sin(7 * a + 0.4) + 0.015 * Math.sin(13 * a));
        const r = Math.hypot(x, z);
        P.setXYZ(i, (x / r) * (r + off), P.getY(i), (z / r) * (r + off));
        const y = P.getY(i);
        const bare = Math.sin(a * 11 + 0.5) > 0.1 ? 0.35 : 0.5;
        const c = y > bare ? snowC : y > 0.15 ? granite : wet;
        ca.set([c.r, c.g, c.b, 0], i * 4);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(ca, 4));
      geo.deleteAttribute('uv');
      geo.computeVertexNormals();
      const sm = scatterMaterial();
      this.mats.push(sm);
      const shore = new THREE.Mesh(geo, sm);
      shore.name = 'art:coast';
      const seaGeo = new THREE.RingGeometry(R + 1, 900, 96, 1);
      seaGeo.rotateX(-Math.PI / 2);
      const sea = new THREE.Mesh(seaGeo, getMaterial('water', { tileSize: 14 }));
      sea.name = 'art:sea';
      sea.position.y = 0.15;
      for (const m of [shore, sea]) {
        m.frustumCulled = false;
        this.group.add(m);
        this.geos.push(m.geometry);
        this.coastMeshes.push(m);
      }
    }
    const [shore, sea] = this.coastMeshes;
    shore.position.set(this.center.x, this.groundY, this.center.y);
    sea.position.set(this.center.x, this.groundY + 0.15, this.center.y);
  }

  update(camera: THREE.Camera) {
    const c = this.p.cell;
    const cx = Math.round(camera.position.x / c);
    const cz = Math.round(camera.position.z / c);
    if (cx === this.lastCx && cz === this.lastCz) return;
    this.lastCx = cx;
    this.lastCz = cz;
    const R = Math.ceil(this.p.radius / c);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const v = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    const shore = this.p.shore;
    const y0 = this.groundY + (shore?.height ?? 0);
    const birchShare = this.p.birches ?? 0;
    let np = 0;
    let nb = 0;
    let nh = 0;
    let nr = 0;
    const coastR = this.p.coast ? this.p.coast.radius - 6 : Infinity;
    const pt = new THREE.Vector2();
    const ctr = this.exclude.getCenter(new THREE.Vector2());
    for (let j = -R; j <= R; j++)
      for (let i = -R; i <= R; i++) {
        if (i * i + j * j > R * R) continue;
        const gx = cx + i;
        const gz = cz + j;
        const h0 = hashCell(gx, gz, 1);
        const x = (gx + (hashCell(gx, gz, 2) - 0.5) * 0.8) * c;
        const z = (gz + (hashCell(gx, gz, 3) - 0.5) * 0.8) * c;
        pt.set(x, z);
        if (this.exclude.distanceToPoint(pt) < 9) continue;
        if (shore && pt.distanceTo(this.center) < shore.radius + 8) continue;
        if (pt.distanceTo(this.center) > coastR) continue;
        if (this.rocks) {
          // open-water archipelago: granite islets, pines (and the odd cabin) on the bigger ones
          if (h0 >= (this.p.skerries ?? 0) * this.density || nr >= this.rocks.instanceMatrix.count) continue;
          const sc = 1 + hashCell(gx, gz, 21) * 4.5;
          const flat = 0.5 + hashCell(gx, gz, 22) * 0.5;
          q.setFromAxisAngle(up, hashCell(gx, gz, 23) * 6.28);
          s.set(sc, sc * flat, sc * (0.7 + hashCell(gx, gz, 24) * 0.6));
          m.compose(v.set(x, y0, z), q, s);
          this.rocks.setMatrixAt(nr, m);
          const k = 0.85 + hashCell(gx, gz, 25) * 0.3;
          this.rocks.setColorAt(nr++, tint.setRGB(k, k * 0.97, k * 0.96));
          const top = y0 + 1.2 * sc * flat - 0.25;
          if (sc > 3 && np < this.pines.instanceMatrix.count - 3) {
            const nTrees = 1 + Math.floor(hashCell(gx, gz, 26) * 3);
            for (let t = 0; t < nTrees; t++) {
              const a = hashCell(gx, gz, 30 + t) * 6.28;
              const rr = hashCell(gx, gz, 33 + t) * sc * 1.2;
              const ts = 0.35 + hashCell(gx, gz, 36 + t) * 0.3;
              m.compose(v.set(x + Math.cos(a) * rr, top - 0.1 * rr, z + Math.sin(a) * rr), q.setFromAxisAngle(up, a), s.set(ts, ts * 1.1, ts));
              this.pines.setMatrixAt(np, m);
              this.pines.setColorAt(np++, tint.setRGB(0.9, 0.95, 0.9));
            }
          }
          if (this.houses && sc > 4.2 && hashCell(gx, gz, 27) < this.p.houses * 4 && nh < this.houses.instanceMatrix.count - this.fixedHouses.length) {
            q.setFromAxisAngle(up, Math.atan2(ctr.x - x, ctr.y - z));
            m.compose(v.set(x, top - 0.2, z), q, s.set(0.6, 0.6, 0.6));
            this.houses.setMatrixAt(nh, m);
            this.windows!.setMatrixAt(nh, m);
            this.houses.setColorAt(nh++, tint.set(this.p.wallTints[Math.floor(hashCell(gx, gz, 7) * this.p.wallTints.length)]));
          }
          continue;
        }
        let nearLandmark = false;
        for (const l of this.landmarks) if (l.distanceToSquared(pt) < 13 * 13) nearLandmark = true;
        if (nearLandmark) continue;
        const isHouse = this.houses && h0 < this.p.houses * this.density;
        if (isHouse) {
          if (nh >= this.houses!.instanceMatrix.count - this.fixedHouses.length) continue;
          if (this.exclude.distanceToPoint(pt) < 12) continue;
          // face roughly toward the play area
          const face = Math.atan2(ctr.x - x, ctr.y - z);
          const yaw = this.p.rows ? Math.round(face / (Math.PI / 2)) * (Math.PI / 2) : face + (hashCell(gx, gz, 4) - 0.5) * 0.8;
          q.setFromAxisAngle(up, yaw);
          const sc = 0.8 + hashCell(gx, gz, 5) * 0.35;
          s.set(sc * (0.85 + hashCell(gx, gz, 14) * 0.5), sc * (0.9 + hashCell(gx, gz, 6) * 0.25), sc);
          m.compose(v.set(x, y0, z), q, s);
          this.houses!.setMatrixAt(nh, m);
          this.windows!.setMatrixAt(nh, m);
          tint.set(this.p.wallTints[Math.floor(hashCell(gx, gz, 7) * this.p.wallTints.length)]);
          this.houses!.setColorAt(nh, tint);
          nh++;
        } else if (h0 < (this.p.houses + this.p.pines) * this.density || (this.p.houses === 0 && h0 < this.p.pines * this.density)) {
          const birch = this.birches && hashCell(gx, gz, 15) < birchShare;
          const im = birch ? this.birches! : this.pines;
          const n = birch ? nb : np;
          if (n >= im.instanceMatrix.count) continue;
          q.setFromAxisAngle(up, hashCell(gx, gz, 8) * 6.28);
          const sc = birch ? 0.75 + hashCell(gx, gz, 9) * 0.5 : 0.6 + hashCell(gx, gz, 9) * 0.7;
          s.set(sc, sc * (0.85 + hashCell(gx, gz, 10) * 0.4), sc);
          m.compose(v.set(x, y0, z), q, s);
          tint.setRGB(0.85 + hashCell(gx, gz, 11) * 0.3, 0.9 + hashCell(gx, gz, 12) * 0.2, 0.85 + hashCell(gx, gz, 13) * 0.3);
          im.setColorAt(n, tint);
          im.setMatrixAt(n, m);
          if (birch) nb++;
          else np++;
        }
      }
    if (this.houses && this.windows)
      for (const f of this.fixedHouses) {
        this.houses.setMatrixAt(nh, f.m);
        this.windows.setMatrixAt(nh, f.m);
        this.houses.setColorAt(nh, f.c);
        nh++;
      }
    for (const [im, n] of [
      [this.pines, np],
      [this.birches, nb],
      [this.houses, nh],
      [this.windows, nh],
      [this.rocks, nr],
    ] as const) {
      if (!im) continue;
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  setWindowGlow(color: THREE.ColorRepresentation, glow: number) {
    const wm = this.mats[1] as THREE.MeshBasicMaterial | undefined;
    if (wm) wm.color.set(color).multiplyScalar(glow);
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const o of this.group.children) (o as THREE.InstancedMesh).dispose?.();
  }
}
