// Norwegian Christmas props (procedural, original). Each builder returns a loose Group in real
// metres; props.ts `finalize()` merges it per material (one draw call per material), scales it to
// the catalogue height and puts the origin at the base centre. Front = +Z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { getMaterial, getFinish, type Finish } from './materials';
import { applyArtShader } from './shaders';
import type { MaterialName } from './types';

// ---- palette + helpers ---------------------------------------------------------------------------

export const NO = { red: '#c8102e', blue: '#00205b', white: '#ffffff' };
const FALU = '#a3261c';
const TRIM = '#f6f1e6';
const TAR = '#4a2f1f';

const M = (name: MaterialName, color?: THREE.ColorRepresentation, tileSize?: number) =>
  getMaterial(name, color !== undefined || tileSize !== undefined ? { color, tileSize } : undefined);
const F = (kind: Finish, color: THREE.ColorRepresentation, tile?: number) => getFinish(kind, color, tile);

export function mesh(g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}
export const rbox = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const sph = (r: number, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs);

/** Tube along a curve whose radius tapers from r0 to r1 (horns, caps, dragon necks, tails). */
export function taperTube(pts: THREE.Vector3[], r0: number, r1: number, seg = 16, radial = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const g = new THREE.TubeGeometry(curve, seg, r0, radial, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    curve.getPointAt(t, c);
    const f = THREE.MathUtils.lerp(r0, r1, t) / r0;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(f).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  // cap the thick end with a sphere so it doesn't look hollow
  return g;
}

/** Two roof slabs (ridge along X) for walls W×D with eaves at height H and ridge at H+R. */
export function gableRoof(g: THREE.Group, W: number, D: number, H: number, R: number, over: number, thick: number, roofMat: THREE.Material, snowMat?: THREE.Material, snowThick = 0.22, x0 = 0, z0 = 0) {
  const a = Math.atan2(R, D / 2);
  const len = Math.hypot(D / 2, R) + over;
  for (const s of [1, -1]) {
    const dir = new THREE.Vector3(0, -R, (s * D) / 2).normalize();
    const n = new THREE.Vector3(0, D / 2, s * R).normalize();
    const c = new THREE.Vector3(x0, H + R / 2, z0 + (s * D) / 4).addScaledVector(dir, over / 2);
    const slab = c.clone().addScaledVector(n, thick / 2);
    g.add(mesh(rbox(W + over * 2, thick, len, 0.03), roofMat, slab.x, slab.y, slab.z, s * a));
    if (snowMat) {
      const sn = c.clone().addScaledVector(n, thick + snowThick / 2 - 0.02).addScaledVector(dir, 0.04);
      g.add(mesh(rbox(W + over * 2 - 0.08, snowThick, len - 0.1, snowThick * 0.45), snowMat, sn.x, sn.y, sn.z, s * a));
    }
  }
}

/** Triangular gable wall in the YZ plane (for a ridge along X), at x, base at y=H. */
export function gableEnd(w: number, rise: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, rise);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Window with white frame, mullion cross and a glowing pane, on the +Z face at (x, y, z). */
export function windowOn(g: THREE.Group, x: number, y: number, z: number, w: number, h: number, frame: THREE.Material, glow: THREE.Material, ry = 0) {
  const grp = new THREE.Group();
  grp.add(mesh(bx(w + 0.16, h + 0.16, 0.08), frame, 0, 0, 0.02));
  grp.add(mesh(bx(w, h, 0.06), glow, 0, 0, 0.05));
  grp.add(mesh(bx(0.06, h, 0.08), frame, 0, 0, 0.09));
  grp.add(mesh(bx(w, 0.06, 0.08), frame, 0, 0, 0.09));
  grp.add(mesh(bx(w + 0.3, 0.07, 0.16), frame, 0, -h / 2 - 0.08, 0.08)); // sill
  // little pediment over the window (typical trim)
  const ped = new THREE.Shape();
  ped.moveTo(-w / 2 - 0.14, 0);
  ped.lineTo(w / 2 + 0.14, 0);
  ped.lineTo(0, 0.16);
  ped.closePath();
  const pg = new THREE.ExtrudeGeometry(ped, { depth: 0.08, bevelEnabled: false });
  grp.add(mesh(pg, frame, 0, h / 2 + 0.09, 0.0));
  grp.position.set(x, y, z);
  grp.rotation.y = ry;
  g.add(grp);
}

/** Vertical board battens on a wall face (sells the Norwegian panel cladding). */
export function battens(g: THREE.Group, mat: THREE.Material, w: number, h: number, y0: number, x: number, z: number, ry: number, step = 0.34) {
  const n = Math.floor(w / step);
  for (let i = 1; i < n; i++) {
    const u = -w / 2 + i * (w / n);
    const m = mesh(bx(0.06, h, 0.04), mat, 0, y0 + h / 2, 0);
    m.position.x = u;
    const p = new THREE.Group();
    p.add(m);
    p.position.set(x, 0, z);
    p.rotation.y = ry;
    g.add(p);
  }
}

/** Small Norwegian flag (rectangle in the XY plane, hanging below the origin), both faces. */
export function flagParts(red: THREE.BufferGeometry[], white: THREE.BufferGeometry[], blue: THREE.BufferGeometry[], w: number, h: number, m: THREE.Matrix4) {
  // proportions 22 x 16: red 6 | white 1 | blue 2 | white 1 | red 12  (horizontal)
  const u = w / 22;
  const v = h / 16;
  const add = (arr: THREE.BufferGeometry[], gw: number, gh: number, cx: number, cy: number, dz: number) => {
    const b = new THREE.BoxGeometry(gw, gh, dz);
    b.translate(cx, cy, 0);
    b.applyMatrix4(m);
    arr.push(b);
  };
  const x0 = -w / 2;
  add(red, w, h, 0, -h / 2, 0.012);
  add(white, 4 * u, h, x0 + 8 * u, -h / 2, 0.02);
  add(white, w, 4 * v, 0, -h / 2, 0.02);
  add(blue, 2 * u, h, x0 + 8 * u, -h / 2, 0.028);
  add(blue, w, 2 * v, 0, -h / 2, 0.028);
}

// ---- props -----------------------------------------------------------------------------------------

/** Falu-red wooden house: white corner boards + window frames, snowy roof, warm windows. ~5 m. */
export function buildRedCabin(): THREE.Object3D {
  const g = new THREE.Group();
  const W = 6.2;
  const D = 4.4;
  const H = 2.9;
  const R = 1.9;
  const red = F('painted', FALU, 1.3);
  const white = F('painted', TRIM, 1.0);
  const glow = M('glow-warm');
  // stone foundation
  g.add(mesh(rbox(W + 0.3, 0.45, D + 0.3, 0.08), F('stone', '#8d8a86'), 0, 0.22, 0));
  g.add(mesh(rbox(W, H, D, 0.04), red, 0, 0.45 + H / 2, 0));
  battens(g, red, W, H, 0.45, 0, D / 2 + 0.02, 0);
  battens(g, red, W, H, 0.45, 0, -D / 2 - 0.02, Math.PI);
  const top = 0.45 + H;
  // gables
  for (const x of [W / 2 - 0.08, -W / 2 + 0.08]) g.add(mesh(gableEnd(D, R, 0.16), red, x, top, 0));
  // white trim: corner boards, eave boards, barge boards
  for (const sx of [1, -1]) for (const sz of [1, -1]) g.add(mesh(bx(0.18, H, 0.18), white, (sx * W) / 2, 0.45 + H / 2, (sz * D) / 2));
  for (const sz of [1, -1]) g.add(mesh(bx(W + 0.2, 0.16, 0.12), white, 0, top - 0.05, (sz * D) / 2 + 0.04));
  const a = Math.atan2(R, D / 2);
  const bl = Math.hypot(D / 2, R) + 0.35;
  for (const x of [W / 2 + 0.06, -W / 2 - 0.06])
    for (const s of [1, -1]) g.add(mesh(bx(0.1, 0.2, bl), white, x, top + R / 2 - 0.02, (s * D) / 4 + s * 0.08, s * a));
  gableRoof(g, W, D, top, R, 0.42, 0.18, M('dark-wood', '#3a2a22', 1.2), M('snow'), 0.3);
  // chimney (white-washed)
  g.add(mesh(rbox(0.6, 1.6, 0.6, 0.05), F('painted', '#e9e4da', 0.6), 1.5, top + R - 0.2, -0.5));
  g.add(mesh(rbox(0.74, 0.22, 0.74, 0.08), M('snow'), 1.5, top + R + 0.66, -0.5));
  // front (+Z): door with white frame + windows; gable windows
  g.add(mesh(bx(1.15, 2.05, 0.1), white, 0, 0.45 + 1.0, D / 2 + 0.04));
  g.add(mesh(rbox(0.9, 1.85, 0.1, 0.03), F('painted', '#2f5d50', 0.8), 0, 0.45 + 0.93, D / 2 + 0.1));
  g.add(mesh(sph(0.05, 8, 6), M('gold'), 0.3, 1.4, D / 2 + 0.17));
  g.add(mesh(new THREE.TorusGeometry(0.2, 0.065, 8, 16), M('pine'), 0, 2.05, D / 2 + 0.2));
  g.add(mesh(sph(0.05, 8, 6), M('red-plastic'), 0, 1.86, D / 2 + 0.24));
  g.add(mesh(rbox(1.5, 0.25, 0.8, 0.05), F('stone', '#8d8a86'), 0, 0.12, D / 2 + 0.45)); // step
  for (const x of [-1.85, 1.85]) windowOn(g, x, 1.85, D / 2 + 0.02, 0.85, 0.95, white, glow);
  for (const x of [-1.6, 1.6]) windowOn(g, x, 1.85, -D / 2 - 0.02, 0.8, 0.9, white, glow, Math.PI);
  for (const sx of [1, -1]) windowOn(g, (sx * W) / 2 + 0.02 * sx, 1.85, 0, 0.8, 0.9, white, glow, (sx * Math.PI) / 2);
  for (const sx of [1, -1]) windowOn(g, (sx * W) / 2 + 0.02 * sx, top + 0.7, 0, 0.5, 0.55, white, glow, (sx * Math.PI) / 2);
  // snow drift along the base
  for (const sz of [1, -1]) g.add(mesh(sph(1, 12, 6).scale(1.2, 0.22, 0.45), M('snow'), sz * 2.4, 0.05, sz * (D / 2 + 0.2)));
  return g;
}

/** Storehouse on stilts with an overhanging upper storey. ~4 m. */
export function buildStabbur(): THREE.Object3D {
  const g = new THREE.Group();
  const tar = F('painted', '#8a4f30', 1.0);
  const dark = M('dark-wood', '#5a3a26', 1.0);
  const stone = F('stone', '#8f8b86');
  // stilts: stone base, wooden post, flat stone cap (keeps the mice out)
  for (const sx of [1, -1])
    for (const sz of [1, 0, -1]) {
      const x = sx * 1.05;
      const z = sz * 1.05;
      g.add(mesh(rbox(0.42, 0.3, 0.42, 0.08), stone, x, 0.15, z));
      g.add(mesh(cyl(0.12, 0.15, 0.75, 8), dark, x, 0.67, z));
      g.add(mesh(cyl(0.3, 0.26, 0.1, 10), stone, x, 1.08, z));
    }
  // lower storey
  g.add(mesh(rbox(2.6, 1.35, 2.6, 0.04), tar, 0, 1.13 + 0.68, 0));
  battens(g, tar, 2.6, 1.35, 1.13, 0, 1.31, 0, 0.3);
  // overhanging upper storey
  g.add(mesh(rbox(3.3, 1.05, 3.1, 0.04), tar, 0, 2.48 + 0.52, 0));
  g.add(mesh(bx(3.4, 0.14, 3.2), dark, 0, 2.45, 0));
  battens(g, tar, 3.3, 1.05, 2.48, 0, 1.56, 0, 0.3);
  const top = 3.53;
  for (const x of [1.6, -1.6]) g.add(mesh(gableEnd(3.1, 1.25, 0.14), tar, x, top, 0));
  gableRoof(g, 3.3, 3.1, top, 1.25, 0.38, 0.14, M('dark-wood', '#3a2a22', 1), M('snow'), 0.26);
  // door with carved white frame + rosette, little stair
  const white = F('painted', TRIM, 0.8);
  g.add(mesh(bx(0.86, 1.12, 0.08), white, 0, 1.75, 1.32));
  g.add(mesh(rbox(0.7, 1.0, 0.08, 0.02), F('painted', '#2d4f6a', 0.6), 0, 1.72, 1.36));
  g.add(mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 16), M('gold'), 0, 2.7, 1.58));
  g.add(mesh(sph(0.06, 8, 6), M('red-plastic'), 0, 2.7, 1.58));
  for (let i = 0; i < 4; i++) g.add(mesh(rbox(0.8, 0.1, 0.3, 0.02), dark, 0, 0.25 + i * 0.27, 2.25 - i * 0.24));
  for (const x of [-0.42, 0.42]) g.add(mesh(bx(0.08, 0.1, 1.2), dark, x, 0.65, 1.9, 0.83));
  // tiny upper window
  windowOn(g, 0, 3.0, 1.57, 0.4, 0.35, white, M('glow-warm'));
  g.add(mesh(sph(1, 10, 6).scale(1.8, 0.18, 1.8), M('snow'), 0, 0.02, 0));
  return g;
}

/** Sheaf of oats bound to a pole for the birds, with two bullfinches. ~2.2 m. */
export function buildJulenek(): THREE.Object3D {
  const g = new THREE.Group();
  const pole = F('painted', '#8b5a36', 0.6);
  g.add(mesh(cyl(0.05, 0.06, 1.85, 8), pole, 0, 0.92, 0));
  g.add(mesh(sph(1, 10, 6).scale(0.4, 0.12, 0.4), M('snow'), 0, 0.02, 0));
  const straw = F('straw', '#ffffff', 0.4);
  // sheaf: stalks bound at the top, heads hanging down and out
  const sheaf = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.001, 2.25),
      new THREE.Vector2(0.09, 2.22),
      new THREE.Vector2(0.11, 2.08),
      new THREE.Vector2(0.09, 1.98),
      new THREE.Vector2(0.17, 1.86),
      new THREE.Vector2(0.27, 1.66),
      new THREE.Vector2(0.31, 1.52),
      new THREE.Vector2(0.24, 1.46),
      new THREE.Vector2(0.001, 1.5),
    ],
    14,
  );
  g.add(mesh(sheaf, straw));
  // drooping ear clumps around the bottom rim
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2;
    g.add(mesh(sph(0.075, 8, 6).scale(0.8, 1.6, 0.8), straw, Math.cos(t) * 0.28, 1.47, Math.sin(t) * 0.28, Math.sin(t) * 0.3, 0, -Math.cos(t) * 0.3));
  }
  // red ribbon + bow at the binding
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.03, 6, 16), M('felt-red'), 0, 2.0, 0, Math.PI / 2));
  g.add(mesh(sph(0.07, 8, 6).scale(1.4, 0.8, 0.6), M('felt-red'), 0.09, 2.0, 0.08, 0, 0, 0.5));
  g.add(mesh(sph(0.07, 8, 6).scale(1.4, 0.8, 0.6), M('felt-red'), -0.09, 2.0, 0.08, 0, 0, -0.5));
  g.add(mesh(sph(1, 10, 6, ).scale(0.1, 0.05, 0.1), M('snow'), 0, 2.24, 0));
  // two bullfinches
  const breast = M('red-plastic', '#e8613f');
  const black = M('rubber', '#1e1e24');
  const grey = M('felt-red', '#8d96a4');
  for (const [x, z, ry] of [
    [0.33, 0.08, 0.6],
    [-0.2, -0.27, 2.6],
  ] as const) {
    const b = new THREE.Group();
    b.add(mesh(sph(0.075, 12, 10).scale(1, 0.95, 1.2), breast, 0, 0.07, 0.01));
    b.add(mesh(sph(0.07, 12, 8).scale(0.95, 0.9, 1.15), grey, 0, 0.09, -0.03));
    b.add(mesh(sph(0.052, 10, 8), black, 0, 0.16, 0.05));
    b.add(mesh(new THREE.ConeGeometry(0.02, 0.04, 6), black, 0, 0.155, 0.11, Math.PI / 2));
    b.add(mesh(bx(0.05, 0.015, 0.09), black, 0, 0.08, -0.12, 0.3));
    b.position.set(x, 1.5, z);
    b.rotation.y = ry;
    g.add(b);
  }
  return g;
}

/** Straw goat with red ribbon bindings and big curled horns. ~1.2 m, head toward +Z. */
export function buildJulebukk(): THREE.Object3D {
  const g = new THREE.Group();
  const straw = F('straw', '#ffffff', 0.35);
  const ribbon = M('felt-red', NO.red);
  // body: bundle along Z
  g.add(mesh(new THREE.CapsuleGeometry(0.2, 0.55, 6, 12).rotateX(Math.PI / 2), straw, 0, 0.7, 0));
  // legs (splayed) with hooves bound in red
  for (const sx of [1, -1])
    for (const sz of [1, -1]) {
      const x = sx * 0.11;
      const z = sz * 0.28;
      g.add(mesh(cyl(0.05, 0.055, 0.6, 8), straw, x + sx * 0.04, 0.32, z, sz * 0.08, 0, -sx * 0.14));
      g.add(mesh(new THREE.TorusGeometry(0.058, 0.022, 6, 12), ribbon, x + sx * 0.065, 0.12, z + sz * 0.015, Math.PI / 2, 0, 0));
    }
  // neck + head
  g.add(mesh(new THREE.CapsuleGeometry(0.11, 0.3, 4, 10), straw, 0, 0.98, 0.44, 0.55));
  g.add(mesh(new THREE.CapsuleGeometry(0.1, 0.2, 4, 10).rotateX(Math.PI / 2), straw, 0, 1.13, 0.62, 0.45));
  // beard + tail
  g.add(mesh(taperTube([new THREE.Vector3(0, 1.04, 0.73), new THREE.Vector3(0, 0.94, 0.75), new THREE.Vector3(0, 0.86, 0.72)], 0.04, 0.01, 6, 6), straw));
  g.add(mesh(taperTube([new THREE.Vector3(0, 0.78, -0.45), new THREE.Vector3(0, 0.92, -0.58), new THREE.Vector3(0, 0.84, -0.68)], 0.06, 0.015, 8, 6), straw));
  // big curling horns
  for (const sx of [1, -1]) {
    const pts = [
      new THREE.Vector3(sx * 0.06, 1.22, 0.56),
      new THREE.Vector3(sx * 0.14, 1.42, 0.44),
      new THREE.Vector3(sx * 0.24, 1.5, 0.24),
      new THREE.Vector3(sx * 0.32, 1.34, 0.14),
      new THREE.Vector3(sx * 0.33, 1.18, 0.26),
      new THREE.Vector3(sx * 0.28, 1.16, 0.38),
    ];
    g.add(mesh(taperTube(pts, 0.055, 0.016, 20, 8), straw));
    g.add(mesh(new THREE.TorusGeometry(0.05, 0.016, 6, 12), ribbon, sx * 0.14, 1.42, 0.44, 0.9, 0, 0));
  }
  // ears
  for (const sx of [1, -1]) g.add(mesh(sph(0.06, 8, 6).scale(1.5, 0.5, 0.8), straw, sx * 0.15, 1.15, 0.5, 0, 0, sx * -0.4));
  // ribbon bindings: neck, chest, belly, rump + a big bow on the neck
  for (const z of [0.3, 0.0, -0.3]) g.add(mesh(new THREE.TorusGeometry(0.205, 0.028, 6, 18), ribbon, 0, 0.7, z));
  g.add(mesh(new THREE.TorusGeometry(0.12, 0.03, 6, 16), ribbon, 0, 0.98, 0.44, 0.55 + Math.PI / 2));
  g.add(mesh(new THREE.TorusGeometry(0.11, 0.028, 6, 16), ribbon, 0, 1.13, 0.68, 0.45));
  g.add(mesh(sph(0.08, 8, 6).scale(1.5, 0.9, 0.5), ribbon, 0.11, 0.92, 0.58, 0, 0, 0.5));
  g.add(mesh(sph(0.08, 8, 6).scale(1.5, 0.9, 0.5), ribbon, -0.11, 0.92, 0.58, 0, 0, -0.5));
  // eyes
  const black = M('rubber', '#1a1a1a');
  for (const sx of [1, -1]) g.add(mesh(sph(0.025, 8, 6), black, sx * 0.075, 1.19, 0.72));
  return g;
}

/** Farm nisse: grey wool, red knitted cap with a floppy tip, white beard. ~1.0 m. */
export function buildNisse(): THREE.Object3D {
  const g = new THREE.Group();
  const wool = F('cloth', '#8e8e92', 0.3);
  const cap = F('cloth', '#d0202c', 0.25);
  const beard = F('cloth', '#f6f3ec', 0.25);
  const skin = F('cloth', '#f2bfa0', 0.3);
  const boots = M('dark-wood', '#3a2a20', 0.5);
  // body (round wool tunic) + belt
  g.add(mesh(new THREE.LatheGeometry([0, 0.21, 0.25, 0.26, 0.24, 0.17, 0.001].map((r, i) => new THREE.Vector2(r, 0.12 + i * 0.075)), 16), wool));
  g.add(mesh(new THREE.TorusGeometry(0.245, 0.025, 6, 20), boots, 0, 0.3, 0, Math.PI / 2));
  g.add(mesh(rbox(0.08, 0.06, 0.03, 0.01), M('gold'), 0, 0.3, 0.255));
  // legs + boots
  for (const sx of [1, -1]) {
    g.add(mesh(cyl(0.065, 0.07, 0.14, 8), wool, sx * 0.1, 0.1, 0));
    g.add(mesh(sph(0.08, 10, 8).scale(1, 0.7, 1.5), boots, sx * 0.1, 0.04, 0.04));
  }
  // arms with mittens
  for (const sx of [1, -1]) {
    g.add(mesh(new THREE.CapsuleGeometry(0.055, 0.2, 4, 8), wool, sx * 0.27, 0.42, 0.04, 0.3, 0, sx * 0.45));
    g.add(mesh(sph(0.06, 10, 8), cap, sx * 0.33, 0.3, 0.1));
  }
  // head
  g.add(mesh(sph(0.17, 16, 12), skin, 0, 0.7, 0.02));
  g.add(mesh(sph(0.055, 10, 8), F('cloth', '#e8806a', 0.3), 0, 0.68, 0.19)); // round red nose
  const black = M('rubber', '#1a1a1a');
  for (const sx of [1, -1]) g.add(mesh(sph(0.022, 8, 6), black, sx * 0.065, 0.74, 0.16));
  for (const sx of [1, -1]) g.add(mesh(sph(0.04, 8, 6), F('cloth', '#f08a8a', 0.3), sx * 0.11, 0.66, 0.13)); // rosy cheeks
  // big white beard + moustache + eyebrows
  g.add(mesh(new THREE.LatheGeometry([0.001, 0.12, 0.16, 0.15, 0.1, 0.001].map((r, i) => new THREE.Vector2(r, -i * 0.06)), 14).scale(1.15, 1, 0.75), beard, 0, 0.66, 0.1));
  for (const sx of [1, -1]) g.add(mesh(sph(0.055, 10, 8).scale(1.4, 0.6, 0.8), beard, sx * 0.05, 0.645, 0.17, 0, 0, sx * -0.3));
  for (const sx of [1, -1]) g.add(mesh(sph(0.03, 8, 6).scale(1.6, 0.6, 0.8), beard, sx * 0.07, 0.785, 0.15));
  // knitted cap: brim + cone with a floppy tip + pom-pom
  g.add(mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 20), cap, 0, 0.78, 0.0, Math.PI / 2 - 0.1));
  const tip = [new THREE.Vector3(0, 0.78, 0), new THREE.Vector3(0, 0.95, -0.02), new THREE.Vector3(0.02, 1.07, -0.08), new THREE.Vector3(0.1, 1.1, -0.2), new THREE.Vector3(0.18, 1.02, -0.26)];
  g.add(mesh(taperTube(tip, 0.16, 0.03, 16, 12), cap));
  g.add(mesh(sph(0.05, 10, 8), beard, 0.2, 0.99, -0.27));
  return g;
}

/** Friendly mossy mountain troll (static scenery): boulder body, huge nose, a pine on its head. ~3 m. */
export function buildTroll(): THREE.Object3D {
  const g = new THREE.Group();
  const skin = F('cloth', '#7d8a63', 0.9);
  const moss = F('cloth', '#4f6b36', 0.6);
  const nose = F('cloth', '#9a8a6a', 0.6);
  const snow = M('snow');
  // boulder body + belly
  g.add(mesh(sph(1, 20, 14).scale(1.05, 1.0, 0.85), skin, 0, 1.25, 0));
  g.add(mesh(sph(0.7, 16, 12).scale(1, 0.95, 0.6), nose, 0, 1.05, 0.38));
  // head (merged with the body, slightly forward)
  g.add(mesh(sph(0.68, 18, 14).scale(1.05, 0.95, 0.95), skin, 0, 2.15, 0.15));
  // giant nose + nostrils
  g.add(mesh(sph(0.3, 16, 12).scale(0.85, 0.85, 1.45), nose, 0, 2.05, 0.82, -0.25));
  // eyes: friendly, slightly droopy lids
  const white = F('cloth', '#fbf7ee', 0.4);
  const black = M('rubber', '#1b1a18');
  for (const sx of [1, -1]) {
    g.add(mesh(sph(0.12, 12, 10), white, sx * 0.24, 2.35, 0.66));
    g.add(mesh(sph(0.06, 10, 8), black, sx * 0.22, 2.35, 0.76));
    g.add(mesh(sph(0.135, 12, 8).scale(1.05, 0.45, 1.0), skin, sx * 0.24, 2.47, 0.65));
  }
  // smile + two teeth
  g.add(mesh(new THREE.TorusGeometry(0.22, 0.035, 6, 16, Math.PI * 0.8), black, 0, 1.85, 0.7, 0, 0, Math.PI * 1.1));
  for (const sx of [1, -1]) g.add(mesh(rbox(0.07, 0.08, 0.04, 0.015), white, sx * 0.06, 1.66, 0.75));
  // big ears
  for (const sx of [1, -1]) g.add(mesh(sph(0.22, 12, 10).scale(0.45, 1.0, 0.8), skin, sx * 0.72, 2.2, 0.05, 0, 0, sx * -0.35));
  // arms hanging, big hands
  for (const sx of [1, -1]) {
    g.add(mesh(new THREE.CapsuleGeometry(0.22, 0.75, 4, 12), skin, sx * 1.05, 1.15, 0.15, 0.2, 0, sx * 0.25));
    g.add(mesh(sph(0.3, 12, 10).scale(1, 0.85, 1.1), skin, sx * 1.18, 0.62, 0.3));
  }
  // stubby feet
  for (const sx of [1, -1]) g.add(mesh(sph(0.35, 12, 10).scale(1, 0.55, 1.4), skin, sx * 0.45, 0.18, 0.3));
  // tail with a tuft
  g.add(mesh(taperTube([new THREE.Vector3(0, 0.6, -0.8), new THREE.Vector3(0.2, 0.35, -1.15), new THREE.Vector3(0.45, 0.4, -1.35)], 0.09, 0.05, 10, 8), skin));
  g.add(mesh(sph(0.16, 10, 8), moss, 0.5, 0.45, -1.4));
  // moss patches, mossy hair, a little pine growing on the head, snow on head + shoulders
  for (const [x, y, z, r] of [
    [0.5, 1.8, -0.3, 0.32],
    [-0.6, 1.5, -0.35, 0.36],
    [0.2, 0.9, -0.72, 0.3],
    [-0.75, 0.9, 0.2, 0.22],
  ] as const)
    g.add(mesh(sph(r, 10, 8).scale(1, 0.6, 1), moss, x, y, z));
  g.add(mesh(new THREE.SphereGeometry(0.62, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 0.55, 0.95), moss, 0, 2.38, 0.08));
  g.add(mesh(cyl(0.05, 0.07, 0.35, 6), M('dark-wood'), 0.18, 2.75, -0.1));
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.ConeGeometry(0.34 - i * 0.09, 0.42, 8), M('pine'), 0.18, 2.95 + i * 0.22, -0.1));
  g.add(mesh(new THREE.ConeGeometry(0.15, 0.16, 8), snow, 0.18, 3.48, -0.1));
  for (const sx of [1, -1]) g.add(mesh(sph(0.3, 10, 6).scale(1.2, 0.3, 1), snow, sx * 0.75, 1.95, -0.05));
  g.add(mesh(sph(0.45, 12, 6).scale(1.2, 0.22, 0.9), snow, -0.25, 2.6, 0.0));
  return g;
}

/** Bare winter birch: white bark trunk, upward branches dusted with snow. ~4.5 m. */
export function buildBirch(): THREE.Object3D {
  const g = new THREE.Group();
  const bark = F('bark', '#ffffff', 0.9);
  const twig = F('cloth', '#6e4f42', 0.5);
  const snow = M('snow');
  g.add(mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.05, 1.4, 0), new THREE.Vector3(-0.06, 2.8, 0.04), new THREE.Vector3(0.02, 4.1, 0)], 0.17, 0.04, 14, 10), bark));
  g.add(mesh(sph(0.2, 10, 6).scale(1.1, 0.5, 1.1), bark, 0, 0.05, 0));
  const rnd = mulberry(5);
  for (let i = 0; i < 9; i++) {
    const y = 1.5 + i * 0.3;
    const a = i * 2.4 + rnd() * 0.5;
    const L = 1.25 - i * 0.08;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const p0 = new THREE.Vector3(dx * 0.05, y, dz * 0.05);
    const p1 = new THREE.Vector3(dx * L * 0.5, y + L * 0.45, dz * L * 0.5);
    const p2 = new THREE.Vector3(dx * L, y + L * 0.75 + 0.1, dz * L);
    g.add(mesh(taperTube([p0, p1, p2], 0.05, 0.014, 6, 5), i % 3 === 0 ? bark : twig));
    // fine twigs fanning up from the branch (the purple-brown crown of a winter birch)
    for (let k = 0; k < 4; k++) {
      const t = 0.45 + k * 0.17;
      const b0 = p0.clone().lerp(p1, Math.min(1, t * 2)).lerp(p2, Math.max(0, t * 2 - 1));
      const ta = a + (k - 1.5) * 0.7 + rnd() * 0.3;
      const tl = 0.45 + rnd() * 0.3;
      const b1 = b0.clone().add(new THREE.Vector3(Math.cos(ta) * tl * 0.6, tl * 0.55, Math.sin(ta) * tl * 0.6));
      const b2 = b1.clone().add(new THREE.Vector3(Math.cos(ta) * tl * 0.2, tl * 0.5, Math.sin(ta) * tl * 0.2));
      g.add(mesh(taperTube([b0, b1, b2], 0.018, 0.005, 4, 4), twig));
    }
    g.add(mesh(sph(0.14, 8, 4).scale(1.3, 0.35, 1.3), snow, p1.x, p1.y + 0.05, p1.z));
  }
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05;
    g.add(mesh(taperTube([new THREE.Vector3(0, 3.9, 0), new THREE.Vector3(Math.cos(a) * 0.25, 4.3, Math.sin(a) * 0.25), new THREE.Vector3(Math.cos(a) * 0.4, 4.6, Math.sin(a) * 0.4)], 0.025, 0.006, 5, 4), twig));
  }
  g.add(mesh(sph(1, 10, 6).scale(0.6, 0.12, 0.6), snow, 0, 0.0, 0));
  return g;
}

/** Candle lantern: black frame, warm glowing glass, ring handle. ~0.5 m. */
export function buildLantern(): THREE.Object3D {
  const g = new THREE.Group();
  const iron = M('metal', '#26262a');
  g.add(mesh(rbox(0.26, 0.04, 0.26, 0.01), iron, 0, 0.02, 0));
  g.add(mesh(bx(0.2, 0.26, 0.2), M('glow-warm'), 0, 0.17, 0));
  for (const sx of [1, -1]) for (const sz of [1, -1]) g.add(mesh(bx(0.025, 0.3, 0.025), iron, sx * 0.11, 0.17, sz * 0.11));
  g.add(mesh(rbox(0.26, 0.04, 0.26, 0.01), iron, 0, 0.32, 0));
  g.add(mesh(new THREE.ConeGeometry(0.2, 0.12, 4, 1).rotateY(Math.PI / 4), iron, 0, 0.4, 0));
  g.add(mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), iron, 0, 0.5, 0));
  g.add(mesh(new THREE.SphereGeometry(0.12, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 1), M('snow'), 0, 0.42, 0));
  return g;
}

/** 4 m string of little Norwegian flags along +X, sagging 0.4 m. Hang it from its ends. */
export function buildFlagGarland(): THREE.Object3D {
  const g = new THREE.Group();
  const L = 4;
  const sag = 0.4;
  const yAt = (t: number) => -sag * 4 * t * (1 - t);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) pts.push(new THREE.Vector3((i / 16) * L - L / 2, yAt(i / 16), 0));
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.01, 4), M('rubber', '#f0ece0')));
  const red: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  const blue: THREE.BufferGeometry[] = [];
  const N = 13;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(t * L - L / 2, yAt(t), 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (t - 0.5) * -0.35)), new THREE.Vector3(1, 1, 1));
    flagParts(red, white, blue, 0.24, 0.17, m);
  }
  g.add(mesh(mergeAll(red), F('cloth', NO.red, 0.3)));
  g.add(mesh(mergeAll(white), F('cloth', NO.white, 0.3)));
  g.add(mesh(mergeAll(blue), F('cloth', NO.blue, 0.3)));
  return g;
}

/** Kick-sled: two long steel runners, a wooden chair at the front, tall handlebar. ~1.0 m, front +Z. */
export function buildKicksled(): THREE.Object3D {
  const g = new THREE.Group();
  const steel = M('metal', '#9aa4ae');
  const wood = F('painted', '#b5302a', 0.6);
  const wood2 = M('wood', '#e8b07a', 0.6);
  for (const sx of [1, -1]) {
    const x = sx * 0.22;
    const pts = [new THREE.Vector3(x, 0.02, -1.05), new THREE.Vector3(x, 0.02, 0.2), new THREE.Vector3(x, 0.03, 0.5), new THREE.Vector3(x, 0.14, 0.62), new THREE.Vector3(x, 0.24, 0.58)];
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.018, 6).scale(1, 1, 1), steel));
    // chair legs
    g.add(mesh(bx(0.04, 0.46, 0.04), wood, x, 0.25, 0.38));
    g.add(mesh(bx(0.04, 0.46, 0.04), wood, x, 0.25, 0.02));
    // handlebar uprights (lean back)
    g.add(mesh(bx(0.045, 1.0, 0.045), wood, x, 0.72, -0.02, -0.12));
  }
  g.add(mesh(rbox(0.52, 0.05, 0.42, 0.015), wood2, 0, 0.5, 0.2));
  g.add(mesh(rbox(0.5, 0.18, 0.03, 0.01), wood2, 0, 0.72, 0.0, -0.12));
  g.add(mesh(cyl(0.025, 0.025, 0.62, 8), wood2, 0, 1.19, -0.08, 0, 0, Math.PI / 2));
  for (const sx of [1, -1]) g.add(mesh(cyl(0.028, 0.028, 0.08, 8), M('rubber', '#1e1e22'), sx * 0.3, 1.19, -0.08, 0, 0, Math.PI / 2));
  // little red-white knitted cushion
  g.add(mesh(rbox(0.36, 0.06, 0.3, 0.025), F('cloth', '#f2efe6', 0.2), 0, 0.555, 0.2));
  return g;
}

/** Brown cheese wheel lying flat, glossy caramel, with a red-and-white paper label. 0.9 m wide. */
export function buildCheeseWheel(): THREE.Object3D {
  const g = new THREE.Group();
  const R = 0.45;
  const H = 0.4;
  const prof: THREE.Vector2[] = [];
  const rr = 0.07;
  prof.push(new THREE.Vector2(0.001, 0));
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * (Math.PI / 2);
    prof.push(new THREE.Vector2(R - rr + Math.cos(a) * rr, rr + Math.sin(a) * rr));
  }
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    prof.push(new THREE.Vector2(R - rr + Math.cos(a) * rr, H - rr + Math.sin(a) * rr));
  }
  prof.push(new THREE.Vector2(0.001, H));
  g.add(mesh(new THREE.LatheGeometry(prof, 28), F('cheese', '#b66a2c', 0.8)));
  // label on top + a red ring band on the side
  g.add(mesh(cyl(0.24, 0.24, 0.012, 24), F('cloth', '#f7efe0', 0.4), 0, H + 0.004, 0));
  g.add(mesh(new THREE.TorusGeometry(0.2, 0.018, 6, 24), F('cloth', NO.red, 0.4), 0, H + 0.01, 0, Math.PI / 2));
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.014, 6, 20), F('cloth', NO.red, 0.4), 0, H + 0.01, 0, Math.PI / 2));
  g.add(mesh(cyl(R + 0.003, R + 0.003, 0.07, 28, ), F('cloth', NO.red, 0.4), 0, H / 2, 0));
  return g;
}

/** Gingerbread house with icing roof, gumdrops, candy-cane pillars and warm windows. ~1.2 m. */
export function buildGingerbreadHouse(): THREE.Object3D {
  const g = new THREE.Group();
  const gb = M('gingerbread', undefined, 0.32);
  const icing = M('icing', undefined, 0.6);
  const W = 1.0;
  const D = 0.75;
  const H = 0.55;
  const R = 0.42;
  g.add(mesh(rbox(W + 0.3, 0.06, D + 0.3, 0.02), icing, 0, 0.03, 0));
  g.add(mesh(rbox(W, H, D, 0.02), gb, 0, 0.06 + H / 2, 0));
  for (const x of [W / 2 - 0.03, -W / 2 + 0.03]) g.add(mesh(gableEnd(D, R, 0.06), gb, x, 0.06 + H, 0));
  gableRoof(g, W, D, 0.06 + H, R, 0.1, 0.05, gb, icing, 0.07);
  // icing drips along the eaves
  for (const sz of [1, -1])
    for (let i = 0; i < 11; i++) g.add(mesh(sph(0.035, 8, 6).scale(1, 1.4, 1), icing, -0.6 + i * 0.12, 0.06 + H - 0.02, sz * (D / 2 + 0.1)));
  // gumdrops along the ridge
  const cols = [M('red-plastic'), M('green-plastic'), M('red-plastic', '#ffd23f')];
  for (let i = 0; i < 7; i++) g.add(mesh(new THREE.SphereGeometry(0.045, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), cols[i % 3], -0.48 + i * 0.16, 0.06 + H + R + 0.07, 0));
  // door + windows on +Z
  g.add(mesh(rbox(0.2, 0.3, 0.03, 0.01), M('dark-wood', '#6a3a1e', 0.3), 0, 0.06 + 0.15, D / 2 + 0.01));
  g.add(mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 14, Math.PI), icing, 0, 0.06 + 0.3, D / 2 + 0.03));
  for (const x of [-0.3, 0.3]) {
    g.add(mesh(bx(0.16, 0.16, 0.02), M('glow-warm'), x, 0.06 + 0.33, D / 2 + 0.005));
    g.add(mesh(bx(0.2, 0.025, 0.03), icing, x, 0.06 + 0.33, D / 2 + 0.02));
    g.add(mesh(bx(0.025, 0.2, 0.03), icing, x, 0.06 + 0.33, D / 2 + 0.02));
  }
  for (const sx of [1, -1]) {
    g.add(mesh(bx(0.02, 0.14, 0.14), M('glow-warm'), sx * (W / 2 + 0.005), 0.06 + 0.33, 0));
    g.add(mesh(cyl(0.025, 0.025, 0.5, 10), M('candy-stripe', undefined, 0.15), sx * 0.2, 0.31, D / 2 + 0.15));
  }
  // snow drifts + a tiny chimney
  g.add(mesh(rbox(0.12, 0.2, 0.12, 0.02), gb, 0.3, 0.06 + H + R * 0.55, -0.15));
  g.add(mesh(rbox(0.15, 0.05, 0.15, 0.02), icing, 0.3, 0.06 + H + R * 0.55 + 0.11, -0.15));
  return g;
}

/** Tower of stacked almond rings with icing zigzags and tiny flags on toothpicks. ~0.9 m. */
export function buildRingCake(): THREE.Object3D {
  const g = new THREE.Group();
  const dough = F('dough', '#d39a55', 0.2);
  const icing = M('icing', undefined, 0.3);
  const n = 13;
  const red: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  const blue: THREE.BufferGeometry[] = [];
  const pick = M('wood', '#f0d6b0', 0.3);
  g.add(mesh(cyl(0.42, 0.42, 0.02, 28), F('cloth', '#e9e7ee', 0.3), 0, 0.01, 0)); // plate
  for (let i = 0; i < n; i++) {
    const r = 0.34 - i * 0.022;
    const y = 0.06 + i * 0.058;
    g.add(mesh(new THREE.TorusGeometry(r, 0.035, 8, 28), dough, 0, y, 0, Math.PI / 2));
    // icing zigzag: a thinner wavy torus slightly outside
    const zz: THREE.Vector3[] = [];
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      zz.push(new THREE.Vector3(Math.cos(a) * (r + 0.028), y + (k % 2 ? 0.018 : -0.012), Math.sin(a) * (r + 0.028)));
    }
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zz, true), 80, 0.007, 4, true), icing));
    if (i % 3 === 1) {
      for (let k = 0; k < 4; k++) {
        const a = k * (Math.PI / 2) + i * 0.6;
        const px = Math.cos(a) * (r + 0.04);
        const pz = Math.sin(a) * (r + 0.04);
        const stick = cyl(0.004, 0.004, 0.14, 4);
        stick.rotateZ(-0.6);
        stick.rotateY(-a);
        g.add(mesh(stick, pick, px + Math.cos(a) * 0.03, y + 0.04, pz + Math.sin(a) * 0.03));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(px + Math.cos(a) * 0.08, y + 0.11, pz + Math.sin(a) * 0.08), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2), new THREE.Vector3(1, 1, 1));
        flagParts(red, white, blue, 0.07, 0.05, m.multiply(new THREE.Matrix4().makeTranslation(0.035, 0, 0)));
      }
    }
  }
  // top: a little flag on a stick
  g.add(mesh(cyl(0.005, 0.005, 0.2, 4), pick, 0, 0.06 + n * 0.058 + 0.06, 0));
  flagParts(red, white, blue, 0.11, 0.08, new THREE.Matrix4().makeTranslation(0.055, 0.06 + n * 0.058 + 0.15, 0));
  g.add(mesh(mergeAll(red), F('cloth', NO.red, 0.3)));
  g.add(mesh(mergeAll(white), F('cloth', NO.white, 0.3)));
  g.add(mesh(mergeAll(blue), F('cloth', NO.blue, 0.3)));
  return g;
}

/** Dark tarred stave church: stacked steep roofs, a tall spire, dragon heads on the gables. ~14 m. */
export function buildStaveChurch(): THREE.Object3D {
  const g = new THREE.Group();
  const wall = F('painted', '#5a3a26', 1.4);
  const shingle = M('dark-wood', '#3a2618', 0.9);
  const snow = M('snow', undefined, 4);
  const dragon = M('dark-wood', '#4a3020', 0.6);
  // gallery skirt (svalgang) around the base
  g.add(mesh(rbox(9.2, 1.6, 7.0, 0.06), wall, 0, 0.8, 0));
  // pent roof around the skirt
  for (const [w, d, x, z, ry] of [
    [9.8, 1.4, 0, 3.35, 0],
    [9.8, 1.4, 0, -3.35, Math.PI],
    [7.6, 1.4, 4.45, 0, Math.PI / 2],
    [7.6, 1.4, -4.45, 0, -Math.PI / 2],
  ] as const) {
    const s = new THREE.Group();
    s.add(mesh(rbox(w, 0.14, d, 0.03), shingle, 0, 0, 0, 0.5));
    s.add(mesh(rbox(w - 0.1, 0.18, d - 0.15, 0.08), snow, 0, 0.15, -0.05, 0.5));
    s.position.set(x, 1.85, z);
    s.rotation.y = ry;
    g.add(s);
  }
  // nave (ridge along Z → build with ridge along X then rotate)
  const nave = new THREE.Group();
  nave.add(mesh(rbox(8.0, 3.6, 5.0, 0.05), wall, 0, 1.8, 0));
  battens(nave, wall, 8.0, 3.6, 0, 0, 2.52, 0, 0.4);
  for (const x of [3.96, -3.96]) nave.add(mesh(gableEnd(5.0, 3.0, 0.12), wall, x, 3.6, 0));
  gableRoof(nave, 8.0, 5.0, 3.6, 3.0, 0.4, 0.18, shingle, snow, 0.3);
  g.add(nave);
  // cross-wing (transept) so the silhouette has crossed gables
  const tr = new THREE.Group();
  tr.add(mesh(rbox(5.6, 3.0, 3.6, 0.05), wall, 0, 1.5 + 0.6, 0));
  for (const x of [2.76, -2.76]) tr.add(mesh(gableEnd(3.6, 2.3, 0.12), wall, x, 3.6, 0));
  gableRoof(tr, 5.6, 3.6, 3.6, 2.3, 0.35, 0.16, shingle, snow, 0.26);
  tr.rotation.y = Math.PI / 2;
  g.add(tr);
  // tower: stacked tiers, each with a small pyramid roof, then the spire
  let y = 6.4;
  for (const [s, h] of [
    [2.6, 1.3],
    [1.9, 1.1],
  ] as const) {
    g.add(mesh(rbox(s, h, s, 0.04), wall, 0, y + h / 2, 0));
    g.add(mesh(new THREE.ConeGeometry(s * 0.95, 0.9, 4, 1).rotateY(Math.PI / 4), shingle, 0, y + h + 0.2, 0));
    g.add(mesh(new THREE.ConeGeometry(s * 0.8, 0.5, 4, 1).rotateY(Math.PI / 4), snow, 0, y + h + 0.45, 0));
    y += h + 0.5;
  }
  g.add(mesh(new THREE.ConeGeometry(0.95, 3.2, 4, 1).rotateY(Math.PI / 4), shingle, 0, y + 1.6, 0));
  g.add(mesh(new THREE.ConeGeometry(0.55, 1.0, 4, 1).rotateY(Math.PI / 4), snow, 0, y + 0.9, 0));
  g.add(mesh(cyl(0.05, 0.05, 0.8, 6), M('gold'), 0, y + 3.5, 0));
  g.add(mesh(bx(0.45, 0.06, 0.06), M('gold'), 0, y + 3.65, 0));
  // dragon heads rising from the gable ridges (nave ends + transept ends + tower tier)
  const dragonAt = (x: number, yy: number, z: number, ry: number, sc: number) => {
    const d = new THREE.Group();
    d.add(mesh(taperTube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.5, 0.35), new THREE.Vector3(0, 1.05, 0.55), new THREE.Vector3(0, 1.3, 1.05)], 0.16, 0.07, 12, 6), dragon));
    d.add(mesh(new THREE.ConeGeometry(0.13, 0.5, 6).rotateX(Math.PI / 2), dragon, 0, 1.32, 1.25));
    d.add(mesh(new THREE.ConeGeometry(0.05, 0.3, 4), dragon, 0, 1.5, 1.0, -0.6));
    d.position.set(x, yy, z);
    d.rotation.y = ry;
    d.scale.setScalar(sc);
    g.add(d);
  };
  dragonAt(4.15, 6.55, 0, Math.PI / 2, 1);
  dragonAt(-4.15, 6.55, 0, -Math.PI / 2, 1);
  dragonAt(0, 5.85, 2.9, 0, 0.85);
  dragonAt(0, 5.85, -2.9, Math.PI, 0.85);
  // arched door + a few glowing windows
  const white = F('painted', '#d9c9a8', 0.6);
  g.add(mesh(rbox(1.2, 1.5, 0.12, 0.05), M('dark-wood', '#2a1a10', 0.6), 0, 0.75, 3.52));
  g.add(mesh(new THREE.TorusGeometry(0.6, 0.08, 6, 16, Math.PI), white, 0, 1.5, 3.55));
  for (const x of [-2.6, 2.6]) g.add(mesh(rbox(0.5, 0.8, 0.08, 0.04), M('glow-warm'), x, 2.9, 2.53));
  for (const x of [-0.5, 0.5]) g.add(mesh(rbox(0.3, 0.6, 0.08, 0.04), M('glow-warm'), x, 7.0, 1.31));
  return g;
}

/** Double-ended Nordic rowboat (færing-style): clinker hull, raised stems, two thwarts, oars. ~0.9 m. */
export function buildRowboat(): THREE.Object3D {
  const g = new THREE.Group();
  const L = 3.2;
  const B = 1.15;
  const Dp = 0.55;
  const seg = 24;
  const rad = 10;
  // hull surface: stations along z; at each, a U from port gunwale → keel → starboard gunwale
  const outer: number[] = [];
  const inner: number[] = [];
  const station = (t: number, k: number, inset: number, out: number[]) => {
    const z = (t - 0.5) * L;
    const zz = (t - 0.5) * 2; // -1..1
    const half = (B / 2) * Math.pow(Math.max(0, 1 - zz * zz), 0.6) - inset;
    const sheer = 0.12 * zz * zz * zz * zz * 2.2; // gunwale rises toward both ends
    const a = (k / rad) * Math.PI; // 0..π
    const x = -Math.cos(a) * Math.max(half, 0.0);
    const depth = (Dp - inset) * (1 - 0.35 * zz * zz);
    const yv = Dp + sheer - Math.sin(a) * depth;
    out.push(x, yv, z * (1 - inset * 0.3));
  };
  for (let i = 0; i <= seg; i++)
    for (let k = 0; k <= rad; k++) {
      station(i / seg, k, 0, outer);
      station(i / seg, k, 0.05, inner);
    }
  const idx: number[] = [];
  const idxIn: number[] = [];
  for (let i = 0; i < seg; i++)
    for (let k = 0; k < rad; k++) {
      const a = i * (rad + 1) + k;
      const b = a + rad + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
      idxIn.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const mk = (pos: number[], ind: number[]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(ind);
    geo.computeVertexNormals();
    return geo;
  };
  const hullOut = mk(outer, idx);
  const hullIn = mk(inner, idxIn);
  // make sure the outer normals point outward (flip if the first face's normal points inward)
  g.add(mesh(hullOut, F('painted', '#f1ede2', 0.5)));
  g.add(mesh(hullIn, M('wood', '#f0c08a', 0.6)));
  const red = F('painted', '#b8302a', 0.5);
  // gunwale rail (red) along the sheer line on both sides
  for (const sx of [1, -1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const zz = (t - 0.5) * 2;
      const half = (B / 2) * Math.pow(Math.max(0, 1 - zz * zz), 0.6);
      pts.push(new THREE.Vector3(sx * (half - 0.02), Dp + 0.12 * zz ** 4 * 2.2, (t - 0.5) * L));
    }
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.04, 6), red));
  }
  // raised stems
  for (const s of [1, -1]) {
    g.add(mesh(taperTube([new THREE.Vector3(0, 0.12, s * (L / 2 - 0.25)), new THREE.Vector3(0, 0.5, s * (L / 2 + 0.02)), new THREE.Vector3(0, 0.95, s * (L / 2 + 0.06))], 0.05, 0.035, 10, 6), red));
  }
  // keel strip, thwarts, oars
  g.add(mesh(bx(0.06, 0.06, L * 0.75), red, 0, 0.0, 0));
  for (const z of [-0.5, 0.45]) g.add(mesh(rbox(B * 0.85, 0.05, 0.22, 0.02), M('wood', '#e0a870', 0.6), 0, Dp - 0.1, z));
  const oar = M('wood', '#e8c08e', 0.6);
  for (const sx of [1, -1]) {
    g.add(mesh(cyl(0.025, 0.025, 2.3, 6), oar, sx * 0.25, Dp - 0.02, 0, Math.PI / 2 - 0.05, 0, sx * 0.04));
    g.add(mesh(rbox(0.14, 0.02, 0.5, 0.01), oar, sx * 0.27, Dp + 0.03, 1.15));
  }
  // dusting of snow on the thwarts
  for (const z of [-0.5, 0.45]) g.add(mesh(rbox(B * 0.7, 0.05, 0.18, 0.025), M('snow'), 0, Dp - 0.05, z));
  return g;
}

let paperMat: THREE.MeshStandardMaterial | null = null;
/** Glowing paper advent star (window star), 8 points, with its cord. ~0.6 m. */
export function buildPaperStar(): THREE.Object3D {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  const P = 8;
  for (let i = 0; i <= P * 2; i++) {
    const a = (i / (P * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.3 : 0.13;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.03, bevelSegments: 2 });
  geo.translate(0, 0.3, -0.02);
  if (!paperMat) {
    paperMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.9, emissive: '#ffb45a', emissiveIntensity: 1.6 });
    paperMat.name = 'art:paper-star';
    applyArtShader(paperMat, { rim: 0.6 });
  }
  g.add(mesh(geo, paperMat));
  g.add(mesh(cyl(0.006, 0.006, 0.35, 4), M('rubber', '#c8202b'), 0, 0.78, 0));
  // little tassel underneath
  g.add(mesh(new THREE.ConeGeometry(0.025, 0.08, 6), M('felt-red'), 0, -0.06, 0));
  return g;
}

/** Signpost with two arrow boards (blank, carved border), snow caps. ~1.6 m. */
export function buildWoodenSign(): THREE.Object3D {
  const g = new THREE.Group();
  const post = M('wood', '#c89060', 0.8);
  const board = F('painted', '#a6542e', 0.6);
  const trim = F('painted', TRIM, 0.4);
  g.add(mesh(rbox(0.13, 1.6, 0.13, 0.02), post, 0, 0.8, 0));
  g.add(mesh(new THREE.ConeGeometry(0.11, 0.12, 4).rotateY(Math.PI / 4), M('snow'), 0, 1.66, 0));
  const arrow = (len: number, h: number) => {
    const s = new THREE.Shape();
    s.moveTo(0, -h / 2);
    s.lineTo(len - h * 0.5, -h / 2);
    s.lineTo(len, 0);
    s.lineTo(len - h * 0.5, h / 2);
    s.lineTo(0, h / 2);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1 });
    geo.translate(0, 0, -0.025);
    return geo;
  };
  for (const [y, dir, len] of [
    [1.32, 1, 0.85],
    [1.02, -1, 0.75],
  ] as const) {
    const b = new THREE.Group();
    b.add(mesh(arrow(len, 0.24), board, 0.04, 0, 0));
    // carved white stripe + little heart (folk-art touch)
    b.add(mesh(bx(len * 0.55, 0.03, 0.07), trim, 0.06 + len * 0.3, 0, 0));
    b.add(mesh(sph(0.035, 8, 6).scale(1, 1, 0.6), M('red-plastic', NO.red), 0.06 + len * 0.66, 0, 0.03));
    b.add(mesh(rbox(len * 0.8, 0.05, 0.08, 0.02), M('snow'), 0.06 + len * 0.4, 0.13, 0));
    b.position.set(0, y, 0.09);
    b.rotation.y = dir > 0 ? 0.15 : Math.PI - 0.25;
    g.add(b);
  }
  g.add(mesh(sph(1, 10, 6).scale(0.35, 0.1, 0.35), M('snow'), 0, 0.0, 0));
  return g;
}

// ---- utils ---------------------------------------------------------------------------------------

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mergeAll(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // flags are plain boxes: concatenate non-indexed position/normal/uv
  const parts = gs.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array as Float32Array, o * 3);
    nor.set(p.attributes.normal.array as Float32Array, o * 3);
    uv.set(p.attributes.uv.array as Float32Array, o * 2);
    o += p.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
