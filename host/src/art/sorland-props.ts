// Sørlandet coast props (Homborsund / Grimstad / Lillesand), procedural + original, stylised and
// cosy. Same rules as norsk-props.ts: builders return loose Groups in real metres, props.ts
// `finalize()` merges them per material. Front = +Z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getMaterial, getFinish, createFinish, type Finish } from './materials';
import type { MaterialName } from './types';
import { NO, mesh, rbox, bx, cyl, sph, gableRoof, gableEnd, windowOn, battens, flagParts } from './norsk-props';

const M = (name: MaterialName, color?: THREE.ColorRepresentation, tileSize?: number) =>
  getMaterial(name, color !== undefined || tileSize !== undefined ? { color, tileSize } : undefined);
const F = (kind: Finish, color: THREE.ColorRepresentation, tile?: number) => getFinish(kind, color, tile);

// palette
const WHITE = '#f4f1ea'; // white-painted boards (warm, so it never blows out under bloom)
const ROOF = '#2f2c2e'; // dark glazed tiles
const GRANITE = '#b8a79d'; // Sørlandet pink-grey granite
const WET = '#6f6866';
const FALU = '#a3261c';
const RENDER = '#ecebe6'; // concrete render (lighthouse)

/** Square tapered prism (4-sided frustum) with flat normals, base at y=0. */
function squareFrustum(bottom: number, top: number, h: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(top / Math.SQRT2, bottom / Math.SQRT2, h, 4, 1);
  g.rotateY(Math.PI / 4);
  g.translate(0, h / 2, 0);
  const n = g.toNonIndexed();
  n.computeVertexNormals();
  g.dispose();
  return n;
}
/** Flat-shaded n-gon prism/frustum, base at y=0. */
function prism(rb: number, rt: number, h: number, seg: number, rot = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1);
  g.rotateY(rot);
  g.translate(0, h / 2, 0);
  const n = g.toNonIndexed();
  n.computeVertexNormals();
  g.dispose();
  return n;
}
/** Small glowing star (paper advent star in a window) in the XY plane. */
function starGeo(r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  return new THREE.ExtrudeGeometry(s, { depth: r * 0.25, bevelEnabled: false });
}
/** Seven-candle advent arch silhouette (window candlestick), in the XY plane, base at y=0. */
function candleArch(w: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = w * 0.42;
  const base = new THREE.BoxGeometry(w, h * 0.16, 0.05);
  base.translate(0, h * 0.08, 0);
  parts.push(base);
  for (let i = 0; i < 7; i++) {
    const t = (i - 3) / 3;
    const y = h * (0.35 + 0.55 * (1 - t * t));
    const c = new THREE.BoxGeometry(w * 0.055, w * 0.09, 0.05);
    c.translate(t * w * 0.4, y, 0);
    parts.push(c);
  }
  const arch = new THREE.TorusGeometry(w * 0.42, w * 0.03, 4, 16, Math.PI);
  arch.translate(0, h * 0.16, 0);
  parts.push(arch.toNonIndexed());
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}
/** Arched (round-top) window/door shape in the XY plane, bottom at y=0. */
function archGeo(w: number, h: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r, 0);
  s.lineTo(r, 0);
  s.lineTo(r, h - r);
  s.absarc(0, h - r, r, 0, Math.PI, false);
  s.lineTo(-r, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -depth / 2);
  return g;
}
/** Small-paned window (glow + white frame + mullions), facing +Z at (x, y, z) rotated ry. */
function paneWindow(g: THREE.Group, x: number, y: number, z: number, w: number, h: number, frame: THREE.Material, glow: THREE.Material, ry = 0, rows = 3) {
  const grp = new THREE.Group();
  grp.add(mesh(bx(w + 0.18, h + 0.18, 0.08), frame, 0, 0, 0.02));
  grp.add(mesh(bx(w, h, 0.06), glow, 0, 0, 0.05));
  grp.add(mesh(bx(0.05, h, 0.08), frame, 0, 0, 0.09));
  for (let i = 1; i < rows; i++) grp.add(mesh(bx(w, 0.045, 0.08), frame, 0, -h / 2 + (i * h) / rows, 0.09));
  grp.add(mesh(bx(w + 0.32, 0.07, 0.16), frame, 0, -h / 2 - 0.08, 0.08));
  grp.add(mesh(bx(w + 0.3, 0.1, 0.1), frame, 0, h / 2 + 0.1, 0.05)); // head board
  grp.position.set(x, y, z);
  grp.rotation.y = ry;
  g.add(grp);
}
/** Wreath on a door: pine torus + red bow, facing +Z. */
function wreath(g: THREE.Group, x: number, y: number, z: number, r = 0.22, ry = 0) {
  const grp = new THREE.Group();
  grp.add(mesh(new THREE.TorusGeometry(r, r * 0.33, 8, 16), M('pine')));
  grp.add(mesh(sph(r * 0.22, 8, 6), M('felt-red'), -r * 0.25, -r * 0.85, r * 0.2));
  grp.add(mesh(sph(r * 0.22, 8, 6), M('felt-red'), r * 0.25, -r * 0.85, r * 0.2));
  grp.position.set(x, y, z);
  grp.rotation.y = ry;
  g.add(grp);
}
/** Flag pole with a Norwegian flag flying along +X from the top (the flag is a merged mesh). */
function flagPole(g: THREE.Group, x: number, z: number, h: number, white: THREE.Material) {
  g.add(mesh(cyl(0.05, 0.08, h, 8), white, x, h / 2, z));
  g.add(mesh(sph(0.1, 10, 8), M('gold'), x, h + 0.06, z));
  const red: THREE.BufferGeometry[] = [];
  const wh: THREE.BufferGeometry[] = [];
  const blue: THREE.BufferGeometry[] = [];
  const fw = h * 0.3;
  const m = new THREE.Matrix4().makeTranslation(x + fw / 2 + 0.06, h - 0.08, z);
  flagParts(red, wh, blue, fw, fw * (16 / 22), m);
  g.add(mesh(mergeGeometries(red)!, M('felt-red', NO.red)));
  g.add(mesh(mergeGeometries(wh)!, M('felt-red', NO.white)));
  g.add(mesh(mergeGeometries(blue)!, M('felt-red', NO.blue)));
}

// ---- lighthouse ----------------------------------------------------------------------------------

/** Lantern-room centre (where a round's rotating beam should start), in prop space. */
const LH_TOWER = 15.2;
export const LIGHTHOUSE_BEAM_ORIGIN = new THREE.Vector3(0, 0.6 + LH_TOWER + 0.3 + 0.75 + 0.875, 0);

/** Homborsund-fyr style: square concrete tower (axis at the ORIGIN) built against the west gable
 *  of a white two-family keeper's house (house extends along +X), red lantern room. ~20 m. */
export function buildLighthouse(): THREE.Object3D {
  const g = new THREE.Group();
  const render = F('stone', RENDER, 1.4);
  const plinth = F('stone', '#9c958f', 1.0);
  const iron = M('metal', '#2a2f38');
  const red = F('painted', '#b3221c', 0.8);
  const glow = M('glow-warm', '#fff1b8');
  const white = F('painted', WHITE, 1.2);
  const roof = F('painted', ROOF, 0.9);
  const snow = M('snow');
  const winGlow = M('glow-warm');

  // tower: concrete plinth, square tapered shaft, cornice
  g.add(mesh(rbox(4.2, 0.6, 4.2, 0.1), plinth, 0, 0.3, 0));
  const TH = LH_TOWER;
  g.add(mesh(squareFrustum(3.4, 2.8, TH), render, 0, 0.6, 0));
  // vertical corner pilasters (sells the concrete tower silhouette)
  for (const sx of [1, -1])
    for (const sz of [1, -1]) {
      const p = squareFrustum(0.36, 0.3, TH);
      p.translate(sx * 1.55, 0.6, sz * 1.55);
      // lean the pilasters in with the taper
      const pos = p.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const t = (pos.getY(i) - 0.6) / TH;
        pos.setX(i, pos.getX(i) - sx * 0.3 * t);
        pos.setZ(i, pos.getZ(i) - sz * 0.3 * t);
      }
      p.computeVertexNormals();
      g.add(mesh(p, render));
    }
  // narrow windows up the tower (front + side faces), the top ones lit
  for (const [y, lit] of [
    [3.4, false],
    [7.2, true],
    [11.0, true],
  ] as const) {
    const inset = 1.7 - (0.3 * (y - 0.6)) / TH + 0.02;
    for (const ry of [0, Math.PI / 2, Math.PI]) {
      const w = new THREE.Group();
      w.add(mesh(archGeo(0.55, 1.05, 0.06), lit ? winGlow : iron, 0, 0, 0.03));
      w.add(mesh(bx(0.8, 0.08, 0.16), render, 0, -0.05, 0.06));
      w.position.set(Math.sin(ry) * inset, y, Math.cos(ry) * inset);
      w.rotation.y = ry;
      g.add(w);
    }
  }
  const top = 0.6 + TH;
  // gallery: cornice slab, snow on it, railing
  g.add(mesh(rbox(3.9, 0.4, 3.9, 0.06), render, 0, top + 0.1, 0));
  g.add(mesh(rbox(3.6, 0.12, 3.6, 0.05), snow, 0, top + 0.34, 0));
  const railH = 0.95;
  for (let i = 0; i < 4; i++) {
    const ry = (i * Math.PI) / 2;
    const side = new THREE.Group();
    side.add(mesh(bx(3.8, 0.06, 0.06), iron, 0, top + 0.3 + railH, 1.88));
    side.add(mesh(bx(3.8, 0.04, 0.04), iron, 0, top + 0.3 + railH * 0.5, 1.88));
    for (let k = 0; k < 6; k++) side.add(mesh(bx(0.05, railH, 0.05), iron, -1.88 + (k * 3.76) / 5, top + 0.3 + railH / 2, 1.88));
    side.rotation.y = ry;
    g.add(side);
  }
  // lantern room: red base wall, glowing glass, iron mullions, red dome + vent ball
  const LB = top + 0.3;
  g.add(mesh(prism(1.25, 1.2, 0.75, 8, Math.PI / 8), red, 0, LB, 0));
  g.add(mesh(prism(1.08, 1.08, 1.75, 8, Math.PI / 8), glow, 0, LB + 0.75, 0));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(mesh(bx(0.07, 1.75, 0.07), iron, Math.cos(a) * 1.1, LB + 0.75 + 0.875, Math.sin(a) * 1.1));
  }
  const dome = new THREE.SphereGeometry(1.3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.75, 1);
  g.add(mesh(prism(1.32, 1.32, 0.14, 16), red, 0, LB + 2.5, 0));
  g.add(mesh(dome, red, 0, LB + 2.62, 0));
  const cap = new THREE.SphereGeometry(1.36, 16, 6, 0, Math.PI * 2, 0, 0.75);
  cap.scale(1, 0.75, 1);
  g.add(mesh(cap, snow, 0, LB + 2.62, 0));
  g.add(mesh(cyl(0.14, 0.2, 0.5, 10), red, 0, LB + 3.6, 0));
  g.add(mesh(sph(0.22, 12, 8), red, 0, LB + 4.0, 0));
  g.add(mesh(cyl(0.025, 0.025, 0.9, 5), iron, 0, LB + 4.5, 0)); // lightning rod
  // tower door (+Z) with a wreath
  g.add(mesh(archGeo(1.0, 2.1, 0.12), F('painted', '#2f5d50', 0.8), 0, 0.6, 1.66));
  wreath(g, 0, 2.15, 1.76, 0.2);

  // keeper's house: two-family, white, against the tower's +X face; ridge along X
  const W = 9.4;
  const D = 6.4;
  const H = 5.0;
  const R = 2.6;
  const x0 = 1.45 + W / 2; // gable touches the tower
  g.add(mesh(rbox(W + 0.4, 0.6, D + 0.4, 0.1), plinth, x0, 0.3, 0));
  g.add(mesh(rbox(W, H, D, 0.04), white, x0, 0.6 + H / 2, 0));
  battens(g, white, W, H, 0.6, x0, D / 2 + 0.02, 0, 0.42);
  battens(g, white, W, H, 0.6, x0, -D / 2 - 0.02, Math.PI, 0.42);
  const ht = 0.6 + H;
  g.add(mesh(gableEnd(D, R, 0.16), white, x0 + W / 2 - 0.08, ht, 0));
  g.add(mesh(gableEnd(D, R, 0.16), white, x0 - W / 2 + 0.08, ht, 0));
  for (const sz of [1, -1]) g.add(mesh(bx(W + 0.2, 0.18, 0.14), white, x0, ht - 0.05, (sz * D) / 2 + 0.05));
  gableRoof(g, W, D, ht, R, 0.4, 0.18, roof, snow, 0.3, x0, 0);
  for (const cx of [x0 - 2.4, x0 + 2.4]) {
    g.add(mesh(rbox(0.6, 1.4, 0.6, 0.05), F('painted', '#e9e4da', 0.6), cx, ht + R - 0.1, 0));
    g.add(mesh(rbox(0.74, 0.2, 0.74, 0.06), snow, cx, ht + R + 0.66, 0));
  }
  // two front doors (+Z), windows on two floors, star + candle arch in the windows
  const door = F('painted', '#2a4d69', 0.8);
  for (const dx of [-2.4, 2.4]) {
    const cx = x0 + dx;
    g.add(mesh(bx(1.2, 2.15, 0.1), white, cx, 0.6 + 1.07, D / 2 + 0.05));
    g.add(mesh(rbox(0.95, 1.95, 0.1, 0.03), door, cx, 0.6 + 0.98, D / 2 + 0.11));
    g.add(mesh(rbox(1.5, 0.25, 0.8, 0.05), plinth, cx, 0.12, D / 2 + 0.45));
    wreath(g, cx, 2.25, D / 2 + 0.2, 0.2);
  }
  for (const dx of [-3.8, -1.0, 1.0, 3.8]) {
    paneWindow(g, x0 + dx, 2.0, D / 2 + 0.02, 0.85, 1.1, white, winGlow);
    paneWindow(g, x0 + dx, 4.2, D / 2 + 0.02, 0.85, 1.1, white, winGlow);
  }
  for (const dx of [-3.4, -1.1, 1.1, 3.4]) paneWindow(g, x0 + dx, 2.8, -D / 2 - 0.02, 0.8, 1.05, white, winGlow, Math.PI);
  for (const dz of [-1.3, 1.3]) paneWindow(g, x0 + W / 2 + 0.02, 3.0, dz, 0.8, 1.05, white, winGlow, Math.PI / 2);
  paneWindow(g, x0 + W / 2 + 0.02, ht + 0.9, 0, 0.6, 0.75, white, winGlow, Math.PI / 2);
  const stars = mesh(starGeo(0.24), winGlow, x0 - 1.0, 4.2, D / 2 + 0.22);
  g.add(stars);
  g.add(mesh(starGeo(0.24), winGlow, x0 + 3.8, 4.2, D / 2 + 0.22));
  for (const dx of [-3.8, 1.0]) g.add(mesh(candleArch(0.7), winGlow, x0 + dx, 1.5, D / 2 + 0.22));
  // flag pole beside the house
  flagPole(g, x0 + W / 2 + 1.6, D / 2 + 0.6, 7.5, white);
  // snow drifts
  for (const sz of [1, -1]) g.add(mesh(sph(1, 12, 6).scale(2.2, 0.25, 0.5), snow, x0 + sz * 2, 0.62, sz * (D / 2 + 0.25)));
  return g;
}

// ---- white Sørlandet house -------------------------------------------------------------------------

/** Two-storey white wooden house, dark tiled roof with a central dormer ("ark"), classic
 *  entrance with pilasters, warm windows with advent stars and candle arches. ~8 m. */
export function buildWhiteHouse(): THREE.Object3D {
  const g = new THREE.Group();
  const W = 8.6;
  const D = 6.4;
  const H = 5.4;
  const R = 2.7;
  const white = F('painted', WHITE, 1.2);
  const roof = F('painted', ROOF, 0.9);
  const snow = M('snow');
  const glow = M('glow-warm');
  const stone = F('stone', '#8d8a86');
  g.add(mesh(rbox(W + 0.3, 0.6, D + 0.3, 0.08), stone, 0, 0.3, 0));
  g.add(mesh(rbox(W, H, D, 0.04), white, 0, 0.6 + H / 2, 0));
  battens(g, white, W, H, 0.6, 0, D / 2 + 0.02, 0, 0.4);
  battens(g, white, W, H, 0.6, 0, -D / 2 - 0.02, Math.PI, 0.4);
  const top = 0.6 + H;
  for (const x of [W / 2 - 0.08, -W / 2 + 0.08]) g.add(mesh(gableEnd(D, R, 0.16), white, x, top, 0));
  // corner boards, storey band, eave boards
  for (const sx of [1, -1]) for (const sz of [1, -1]) g.add(mesh(bx(0.24, H, 0.24), white, (sx * W) / 2, 0.6 + H / 2, (sz * D) / 2));
  for (const sz of [1, -1]) {
    g.add(mesh(bx(W + 0.2, 0.2, 0.14), white, 0, top - 0.06, (sz * D) / 2 + 0.05));
    g.add(mesh(bx(W + 0.1, 0.1, 0.1), white, 0, 0.6 + H / 2 + 0.1, (sz * D) / 2 + 0.04));
  }
  gableRoof(g, W, D, top, R, 0.45, 0.18, roof, snow, 0.3);
  // dormer (ark) on the front roof: walls + small gable roof with the ridge along Z
  {
    const ark = new THREE.Group();
    const aw = 2.6;
    const ad = 2.4;
    const ah = 1.75;
    ark.add(mesh(bx(aw, ah, ad), white, 0, top + ah / 2, D / 2 - ad / 2 + 0.05));
    const tri = gableEnd(aw, 1.0, 0.14);
    tri.rotateY(Math.PI / 2);
    ark.add(mesh(tri, white, 0, top + ah, D / 2 - 0.02));
    const sub = new THREE.Group();
    gableRoof(sub, ad, aw, 0, 1.0, 0.3, 0.14, roof, snow, 0.22);
    sub.rotation.y = Math.PI / 2;
    sub.position.set(0, top + ah, D / 2 - ad / 2 + 0.05);
    ark.add(sub);
    paneWindow(ark, -0.55, top + 1.0, D / 2 + 0.07, 0.65, 0.85, white, glow);
    paneWindow(ark, 0.55, top + 1.0, D / 2 + 0.07, 0.65, 0.85, white, glow);
    ark.add(mesh(starGeo(0.22), glow, 0, top + ah + 0.4, D / 2 + 0.1));
    g.add(ark);
  }
  // chimneys on the ridge
  for (const x of [-2.2, 2.2]) {
    g.add(mesh(rbox(0.6, 1.3, 0.6, 0.05), F('painted', '#e9e4da', 0.6), x, top + R - 0.05, -0.3));
    g.add(mesh(rbox(0.74, 0.2, 0.74, 0.06), snow, x, top + R + 0.66, -0.3));
  }
  // entrance: pilasters + pediment, door, steps, wreath, lantern glow
  const door = F('painted', '#2a4d69', 0.8);
  g.add(mesh(bx(1.6, 2.45, 0.12), white, 0, 0.6 + 1.2, D / 2 + 0.06));
  for (const sx of [1, -1]) g.add(mesh(bx(0.2, 2.4, 0.22), white, sx * 0.8, 0.6 + 1.2, D / 2 + 0.12));
  {
    const ped = new THREE.Shape();
    ped.moveTo(-1.05, 0);
    ped.lineTo(1.05, 0);
    ped.lineTo(0, 0.5);
    ped.closePath();
    g.add(mesh(new THREE.ExtrudeGeometry(ped, { depth: 0.25, bevelEnabled: false }), white, 0, 0.6 + 2.45, D / 2 + 0.02));
    g.add(mesh(bx(2.1, 0.08, 0.32), snow, 0, 0.6 + 2.5, D / 2 + 0.17));
  }
  g.add(mesh(rbox(1.1, 2.05, 0.1, 0.03), door, 0, 0.6 + 1.02, D / 2 + 0.13));
  g.add(mesh(sph(0.05, 8, 6), M('gold'), 0.36, 1.65, D / 2 + 0.2));
  wreath(g, 0, 2.3, D / 2 + 0.22, 0.22);
  g.add(mesh(rbox(1.9, 0.3, 1.0, 0.05), stone, 0, 0.15, D / 2 + 0.55));
  g.add(mesh(rbox(1.6, 0.3, 0.6, 0.05), stone, 0, 0.42, D / 2 + 0.4));
  // windows: 2 storeys × 4 on the front (door bay skipped downstairs), backs, sides
  for (const x of [-3.2, -1.7, 1.7, 3.2]) paneWindow(g, x, 2.1, D / 2 + 0.02, 0.8, 1.15, white, glow);
  for (const x of [-3.2, -1.7, 0, 1.7, 3.2]) paneWindow(g, x, 4.5, D / 2 + 0.02, 0.8, 1.05, white, glow);
  for (const x of [-2.8, -0.9, 0.9, 2.8]) {
    paneWindow(g, x, 2.1, -D / 2 - 0.02, 0.8, 1.15, white, glow, Math.PI);
    paneWindow(g, x, 4.5, -D / 2 - 0.02, 0.8, 1.05, white, glow, Math.PI);
  }
  for (const sx of [1, -1]) {
    for (const z of [-1.4, 1.4]) {
      paneWindow(g, (sx * W) / 2 + sx * 0.02, 2.1, z, 0.8, 1.15, white, glow, (sx * Math.PI) / 2);
      paneWindow(g, (sx * W) / 2 + sx * 0.02, 4.5, z, 0.8, 1.05, white, glow, (sx * Math.PI) / 2);
    }
    paneWindow(g, (sx * W) / 2 + sx * 0.02, top + 1.0, 0, 0.6, 0.75, white, glow, (sx * Math.PI) / 2);
  }
  // Christmas in the windows: advent stars upstairs, candle arches downstairs
  for (const x of [-3.2, 3.2]) g.add(mesh(starGeo(0.22), glow, x, 4.55, D / 2 + 0.22));
  for (const x of [-1.7, 1.7]) g.add(mesh(candleArch(0.66), glow, x, 1.6, D / 2 + 0.22));
  // snow drifts
  for (const sx of [1, -1]) g.add(mesh(sph(1, 12, 6).scale(1.5, 0.24, 0.45), snow, sx * 2.9, 0.6, D / 2 + 0.25));
  return g;
}

// ---- red sea shed (sjøbu) --------------------------------------------------------------------------

/** Falu-red sea shed on a granite footing, gable with big doors + loft hatch facing +Z (the water),
 *  hoist beam over the hatch, small landing. ~5 m. */
export function buildBoathouse(): THREE.Object3D {
  const g = new THREE.Group();
  const b = new THREE.Group(); // built with the ridge along X and the front gable at +X…
  b.rotation.y = -Math.PI / 2; // …then turned so +X → +Z
  g.add(b);
  const L = 5.6;
  const D = 4.2;
  const H = 2.6;
  const R = 1.9;
  const F0 = 1.0; // footing height
  const red = F('painted', FALU, 1.1);
  const white = F('painted', WHITE, 1.0);
  const stone = F('stone', GRANITE, 1.4);
  const roof = F('painted', '#3a2c26', 0.9);
  const snow = M('snow');
  const dark = M('dark-wood', '#4a3426', 1.0);
  // dry-stone footing: base slab + a few protruding boulders
  b.add(mesh(rbox(L + 0.4, F0, D + 0.4, 0.2), stone, 0, F0 / 2, 0));
  for (const [x, z, s] of [
    [-2.4, 2.2, 0.55],
    [-0.6, 2.25, 0.45],
    [1.3, 2.2, 0.5],
    [2.6, -1.4, 0.5],
    [2.65, 1.0, 0.42],
    [-2.5, -2.2, 0.5],
    [0.8, -2.25, 0.45],
  ] as const)
    b.add(mesh(sph(1, 8, 6).scale(s * 1.3, s * 0.9, s), stone, x, F0 * 0.45, z));
  // walls + battens
  b.add(mesh(rbox(L, H, D, 0.04), red, 0, F0 + H / 2, 0));
  battens(b, red, L, H, F0, 0, D / 2 + 0.02, 0, 0.32);
  battens(b, red, L, H, F0, 0, -D / 2 - 0.02, Math.PI, 0.32);
  const top = F0 + H;
  for (const x of [L / 2 - 0.08, -L / 2 + 0.08]) b.add(mesh(gableEnd(D, R, 0.16), red, x, top, 0));
  for (const sx of [1, -1]) for (const sz of [1, -1]) b.add(mesh(bx(0.16, H, 0.16), white, (sx * L) / 2, F0 + H / 2, (sz * D) / 2));
  // white barge boards on the front gable
  const a = Math.atan2(R, D / 2);
  const bl = Math.hypot(D / 2, R) + 0.3;
  for (const s of [1, -1]) b.add(mesh(bx(0.1, 0.18, bl), white, L / 2 + 0.08, top + R / 2 - 0.02, (s * D) / 4 + s * 0.06, s * a));
  gableRoof(b, L, D, top, R, 0.35, 0.16, roof, snow, 0.28);
  // front gable (+X): double door, loft hatch, hoist beam with a pulley
  const front = new THREE.Group();
  front.position.set(L / 2 + 0.02, 0, 0);
  front.rotation.y = Math.PI / 2; // local +Z = world(b) +X
  b.add(front);
  front.add(mesh(bx(2.1, 2.05, 0.08), white, 0, F0 + 1.0, 0.02));
  for (const s of [1, -1]) front.add(mesh(bx(0.92, 1.85, 0.08), dark, s * 0.48, F0 + 0.95, 0.07));
  front.add(mesh(bx(0.06, 1.85, 0.1), white, 0, F0 + 0.95, 0.1));
  for (const s of [1, -1]) front.add(mesh(bx(0.85, 0.08, 0.04), white, s * 0.48, F0 + 0.95, 0.12, 0, 0, s * 0.9)); // Z-brace
  front.add(mesh(bx(1.05, 0.95, 0.08), white, 0, top + 0.55, 0.02));
  front.add(mesh(bx(0.85, 0.78, 0.08), dark, 0, top + 0.55, 0.07));
  front.add(mesh(bx(0.16, 0.16, 1.4), dark, 0, top + R - 0.45, 0.6));
  front.add(mesh(new THREE.TorusGeometry(0.1, 0.035, 6, 12), M('metal', '#3a3f46'), 0, top + R - 0.62, 1.15));
  wreath(front, 0, F0 + 2.3, 0.14, 0.2);
  front.add(mesh(bx(0.18, 0.28, 0.18), M('glow-warm'), 1.25, F0 + 1.9, 0.14)); // lantern by the door
  front.add(mesh(new THREE.ConeGeometry(0.16, 0.14, 4), dark, 1.25, F0 + 2.1, 0.14));
  // side window (+Z long side of b) and the landing in front of the doors
  windowOn(b, -0.8, F0 + 1.55, D / 2 + 0.02, 0.6, 0.6, white, M('glow-warm'));
  for (let i = 0; i < 5; i++) b.add(mesh(rbox(0.3, 0.1, 2.6, 0.02), M('wood', '#c8a070', 1.0), L / 2 + 0.3 + i * 0.32, F0 - 0.05, 0));
  for (const s of [1, -1]) b.add(mesh(cyl(0.1, 0.1, F0 + 0.4, 8), dark, L / 2 + 1.75, (F0 + 0.4) / 2 - 0.2, s * 1.15));
  b.add(mesh(rbox(1.7, 0.08, 2.5, 0.03), snow, L / 2 + 0.95, F0 + 0.02, 0));
  return g;
}

// ---- medieval stone church (Fjære style) ------------------------------------------------------------

/** Grey fieldstone church: long nave, lower chancel (east, +X), west tower (−X) with a tall dark
 *  spire, arched glowing windows, snowy roofs, a few headstones in front. Backdrop ~12 m. */
export function buildStoneChurch(): THREE.Object3D {
  const g = new THREE.Group();
  const stone = F('stone', '#9d978f', 1.0);
  const quoin = F('stone', '#c9c3b8', 0.8);
  const roof = F('painted', '#3b3330', 0.9);
  const snow = M('snow');
  const glow = M('glow-warm');
  const door = F('painted', '#6e2a20', 0.8);
  // nave
  const NW = 11;
  const ND = 7;
  const NH = 5;
  g.add(mesh(rbox(NW, NH, ND, 0.12), stone, 0, NH / 2, 0));
  for (const x of [NW / 2 - 0.1, -NW / 2 + 0.1]) g.add(mesh(gableEnd(ND, 3.6, 0.2), stone, x, NH, 0));
  gableRoof(g, NW, ND, NH, 3.6, 0.4, 0.22, roof, snow, 0.34);
  // chancel (east, +X), lower and narrower
  const CW = 5;
  const CD = 5.2;
  const CH = 4.2;
  const cx = NW / 2 + CW / 2 - 0.2;
  g.add(mesh(rbox(CW, CH, CD, 0.12), stone, cx, CH / 2, 0));
  g.add(mesh(gableEnd(CD, 2.6, 0.2), stone, cx + CW / 2 - 0.1, CH, 0));
  gableRoof(g, CW, CD, CH, 2.6, 0.35, 0.2, roof, snow, 0.3, cx, 0);
  // west tower + tall octagonal spire
  const TW = 4.4;
  const TH = 9.5;
  const tx = -NW / 2 - TW / 2 + 0.3;
  g.add(mesh(rbox(TW, TH, TW, 0.12), stone, tx, TH / 2, 0));
  for (const sx of [1, -1]) for (const sz of [1, -1]) g.add(mesh(bx(0.4, TH, 0.4), quoin, tx + (sx * TW) / 2, TH / 2, (sz * TW) / 2));
  g.add(mesh(rbox(TW + 0.4, 0.35, TW + 0.4, 0.08), quoin, tx, TH + 0.1, 0));
  g.add(mesh(prism(TW * 0.62, 0.08, 9, 8, Math.PI / 8), roof, tx, TH + 0.25, 0));
  // snow streaks on the spire's lower flare
  g.add(mesh(prism(2.85, 2.47, 1.0, 8, Math.PI / 8), snow, tx, TH + 0.27, 0));
  g.add(mesh(sph(0.22, 10, 8), M('gold'), tx, TH + 9.35, 0));
  g.add(mesh(bx(0.08, 1.1, 0.08), M('gold'), tx, TH + 10.0, 0));
  g.add(mesh(bx(0.55, 0.08, 0.08), M('gold'), tx, TH + 10.2, 0));
  // belfry openings
  for (const ry of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const o = new THREE.Group();
    for (const dx of [-0.55, 0.55]) o.add(mesh(archGeo(0.6, 1.4, 0.1), M('metal', '#1d1f24'), dx, TH - 2.4, TW / 2 + 0.02));
    o.position.x = tx;
    o.rotation.y = ry;
    g.add(o);
  }
  // arched windows (nave + chancel, both long sides), glowing
  for (const sz of [1, -1]) {
    for (const x of [-3.2, 0, 3.2]) g.add(mesh(archGeo(0.85, 2.0, 0.1), glow, x, 2.1, sz * (ND / 2 + 0.02)));
    g.add(mesh(archGeo(0.7, 1.6, 0.1), glow, cx, 1.9, sz * (CD / 2 + 0.02)));
  }
  g.add(mesh(archGeo(0.7, 1.6, 0.1).rotateY(Math.PI / 2), glow, cx + CW / 2 + 0.02, 1.9, 0));
  // west door in the tower (−X), round-arched, plus a south porch door (+Z)
  const wd = archGeo(1.4, 2.6, 0.12);
  wd.rotateY(-Math.PI / 2);
  g.add(mesh(wd, door, tx - TW / 2 - 0.02, 0, 0));
  g.add(mesh(archGeo(1.3, 2.4, 0.12), door, -1.6, 0, ND / 2 + 0.03));
  g.add(mesh(archGeo(1.8, 2.8, 0.1), quoin, -1.6, -0.05, ND / 2 + 0.0));
  wreath(g, -1.6, 2.0, ND / 2 + 0.15, 0.24);
  // headstones + snow mounds in front (+Z)
  for (const [x, z, r] of [
    [-5, 6, 0.1],
    [-3.2, 7.2, -0.12],
    [0.6, 6.4, 0.05],
    [2.6, 7.4, 0.15],
    [4.6, 6.2, -0.08],
  ] as const) {
    g.add(mesh(archGeo(0.6, 0.85, 0.16), quoin, x, 0, z, 0, r));
    g.add(mesh(sph(1, 10, 6).scale(0.5, 0.14, 0.4), snow, x, 0.02, z + 0.15));
    g.add(mesh(sph(0.07, 6, 5), glow, x + 0.3, 0.07, z + 0.25)); // grave candle
  }
  return g;
}

// ---- old pharmacy corner house (Grimstad) ----------------------------------------------------------

/** Old white corner house with a cut corner (+X+Z) holding a green door, a hanging sign with a
 *  mortar & pestle, small-paned glowing windows, red-brown tiled roof, dormer. ~8 m. */
export function buildPharmacyHouse(): THREE.Object3D {
  const g = new THREE.Group();
  const W = 7.6;
  const D = 6.4;
  const H = 4.2;
  const R = 3.0;
  const C = 1.4; // corner cut
  const white = F('painted', WHITE, 1.1);
  const roof = F('painted', '#7a3326', 0.9);
  const snow = M('snow');
  const glow = M('glow-warm');
  const stone = F('stone', '#8d8a86');
  const green = F('painted', '#2f6b45', 0.8);
  g.add(mesh(rbox(W + 0.3, 0.55, D + 0.3, 0.08), stone, 0, 0.27, 0));
  // walls: footprint with a chamfered front-right corner, extruded up
  const fp = new THREE.Shape();
  fp.moveTo(-W / 2, D / 2);
  fp.lineTo(-W / 2, -D / 2);
  fp.lineTo(W / 2, -D / 2);
  fp.lineTo(W / 2, D / 2 - C);
  fp.lineTo(W / 2 - C, D / 2);
  fp.closePath();
  const walls = new THREE.ExtrudeGeometry(fp, { depth: H, bevelEnabled: false });
  walls.rotateX(Math.PI / 2); // shape y → z, extrusion → −y
  walls.translate(0, 0.55 + H, 0);
  g.add(mesh(walls, white));
  battens(g, white, W - C, H, 0.55, -C / 2, D / 2 + 0.02, 0, 0.36);
  battens(g, white, W, H, 0.55, 0, -D / 2 - 0.02, Math.PI, 0.36);
  const top = 0.55 + H;
  for (const x of [W / 2 - 0.08, -W / 2 + 0.08]) g.add(mesh(gableEnd(D, R, 0.16), white, x, top, 0));
  for (const sz of [1, -1]) g.add(mesh(bx(W + 0.2, 0.2, 0.14), white, 0, top - 0.06, (sz * D) / 2 + 0.05));
  // corner boards (incl. both edges of the cut corner)
  for (const [x, z] of [
    [-W / 2, D / 2],
    [-W / 2, -D / 2],
    [W / 2, -D / 2],
    [W / 2, D / 2 - C],
    [W / 2 - C, D / 2],
  ] as const)
    g.add(mesh(bx(0.22, H, 0.22), white, x, 0.55 + H / 2, z));
  gableRoof(g, W, D, top, R, 0.45, 0.18, roof, snow, 0.3);
  // fill the roof eave over the cut corner with a little hip of snow (reads as a cosy overhang)
  // dormer
  {
    const ark = new THREE.Group();
    ark.add(mesh(bx(1.8, 1.3, 2.0), white, -1.2, top + 0.65, D / 2 - 1.0));
    const tri = gableEnd(1.8, 0.8, 0.12);
    tri.rotateY(Math.PI / 2);
    ark.add(mesh(tri, white, -1.2, top + 1.3, D / 2 - 0.02));
    const sub = new THREE.Group();
    gableRoof(sub, 2.0, 1.8, 0, 0.8, 0.25, 0.12, roof, snow, 0.2);
    sub.rotation.y = Math.PI / 2;
    sub.position.set(-1.2, top + 1.3, D / 2 - 1.0);
    ark.add(sub);
    paneWindow(ark, -1.2, top + 0.65, D / 2 + 0.02, 0.8, 0.8, white, glow);
    g.add(ark);
  }
  g.add(mesh(rbox(0.6, 1.4, 0.6, 0.05), F('painted', '#e9e4da', 0.6), 2.0, top + R - 0.1, -0.6));
  g.add(mesh(rbox(0.74, 0.2, 0.74, 0.06), snow, 2.0, top + R + 0.66, -0.6));
  // corner door on the chamfer: frame, green door, transom light, steps, wreath, lantern
  {
    const d = new THREE.Group();
    d.position.set(W / 2 - C / 2 + 0.03, 0, D / 2 - C / 2 + 0.03);
    d.rotation.y = Math.PI / 4;
    d.add(mesh(bx(1.25, 2.6, 0.08), white, 0, 0.55 + 1.3, 0));
    d.add(mesh(rbox(0.9, 1.95, 0.1, 0.03), green, 0, 0.55 + 0.98, 0.05));
    d.add(mesh(bx(0.9, 0.38, 0.06), glow, 0, 0.55 + 2.25, 0.06));
    d.add(mesh(sph(0.045, 8, 6), M('gold'), 0.3, 1.55, 0.12));
    d.add(mesh(rbox(1.5, 0.28, 0.9, 0.05), stone, 0, 0.14, 0.5));
    wreath(d, 0, 1.95, 0.14, 0.18);
    // hanging sign on an iron bracket over the door: white board, gold rim, green mortar & pestle
    const iron = M('metal', '#2a2f38');
    d.add(mesh(bx(0.05, 0.05, 1.2), iron, 0, 0.55 + 3.15, 0.6));
    d.add(mesh(bx(0.04, 0.45, 0.04), iron, 0, 0.55 + 2.95, 0.12, 0.9, 0, 0));
    const sign = new THREE.Group();
    sign.position.set(0, 0.55 + 2.65, 0.95);
    sign.rotation.y = Math.PI / 2;
    sign.add(mesh(rbox(0.95, 0.75, 0.07, 0.03), white, 0, 0, 0));
    sign.add(mesh(rbox(1.03, 0.83, 0.05, 0.03), M('gold'), 0, 0, 0));
    for (const s of [1, -1]) {
      const bowl = new THREE.CircleGeometry(0.2, 12, Math.PI, Math.PI);
      if (s < 0) bowl.rotateY(Math.PI);
      sign.add(mesh(bowl, green, 0, 0.0, s * 0.045));
      sign.add(mesh(bx(0.34, 0.05, 0.02), green, 0, 0.0, s * 0.045));
      sign.add(mesh(bx(0.07, 0.36, 0.02), green, 0.1, 0.13, s * 0.045, 0, 0, -0.5));
      sign.add(mesh(bx(0.14, 0.05, 0.02), green, 0, -0.2, s * 0.045));
    }
    for (const sx of [-0.3, 0.3]) sign.add(mesh(cyl(0.01, 0.01, 0.2, 4), iron, sx, 0.45, 0));
    d.add(sign);
    g.add(d);
  }
  // windows (small panes), shop window by the door with a candle arch, sides + back
  for (const x of [-2.9, -1.2, 0.6]) paneWindow(g, x, 2.25, D / 2 + 0.02, 0.85, 1.25, white, glow, 0, 4);
  for (const z of [-2.2, -0.6]) paneWindow(g, W / 2 + 0.02, 2.25, z, 0.85, 1.25, white, glow, Math.PI / 2, 4);
  for (const x of [-2.4, 0, 2.4]) paneWindow(g, x, 2.25, -D / 2 - 0.02, 0.85, 1.25, white, glow, Math.PI, 4);
  for (const z of [-1.4, 1.4]) paneWindow(g, -W / 2 - 0.02, 2.25, z, 0.85, 1.25, white, glow, -Math.PI / 2, 4);
  for (const sx of [1, -1]) paneWindow(g, (sx * W) / 2 + sx * 0.02, top + 1.0, 0, 0.6, 0.75, white, glow, (sx * Math.PI) / 2);
  g.add(mesh(candleArch(0.66), glow, -1.2, 1.75, D / 2 + 0.22));
  g.add(mesh(starGeo(0.22), glow, -2.9, 2.3, D / 2 + 0.22));
  g.add(mesh(starGeo(0.22), glow, 0.6, 2.3, D / 2 + 0.22));
  // wall lantern by the door + snow drift
  g.add(mesh(bx(0.2, 0.3, 0.2), glow, W / 2 - C - 0.35, 2.75, D / 2 + 0.22));
  g.add(mesh(new THREE.ConeGeometry(0.18, 0.16, 4), M('metal', '#2a2f38'), W / 2 - C - 0.35, 2.98, D / 2 + 0.22));
  g.add(mesh(sph(1, 12, 6).scale(1.6, 0.24, 0.45), snow, -2.2, 0.55, D / 2 + 0.25));
  return g;
}

// ---- granite skerry ---------------------------------------------------------------------------------

/** Smooth rounded granite islet (svaberg), ~6 m wide. Origin = waterline centre; the near-flat
 *  walkable top sits at y≈1 (radius ~2.2 m flat-ish), the rock continues 2 m BELOW the origin
 *  (darker wet band at the waterline) so it never floats. Snow patches on top. */
export function buildSkerry(): THREE.Object3D {
  const g = new THREE.Group();
  const SEG = 40;
  // profile: [rho (0..1 of the edge radius), y]
  const prof: [number, number][] = [
    [0, 1.04],
    [0.2, 1.035],
    [0.4, 1.02],
    [0.58, 1.0],
    [0.7, 0.96],
    [0.8, 0.86],
    [0.88, 0.68],
    [0.94, 0.45],
    [0.98, 0.22],
    [1.0, 0.02],
    [1.03, -0.5],
    [1.08, -1.2],
    [1.14, -2.0],
  ];
  const SPLIT = 8; // rings >= SPLIT go into the wet/underwater mesh
  const edge = (a: number) => 3.0 * (1 + 0.1 * Math.sin(2 * a + 1.1) + 0.06 * Math.sin(3 * a + 2.3) + 0.035 * Math.sin(5 * a + 0.4));
  const build = (from: number, to: number) => {
    const pos: number[] = [];
    const idx: number[] = [];
    const rings = to - from + 1;
    for (let r = from; r <= to; r++) {
      const [rho, y] = prof[r];
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        const R = edge(a) * rho;
        // gentle undulation on the top, stronger lumps on the shoulder
        const bump = rho < 0.6 ? 0.015 * Math.sin(a * 4 + rho * 9) : 0.05 * Math.sin(a * 7 + r) * (1 - Math.abs(y) / 2.2);
        pos.push(Math.cos(a) * R * 1.05, y + bump, Math.sin(a) * R * 0.95);
      }
    }
    for (let r = 0; r < rings - 1; r++)
      for (let k = 0; k < SEG; k++) {
        const a = r * (SEG + 1) + k;
        const b = a + SEG + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  g.add(mesh(build(0, SPLIT), F('stone', GRANITE, 1.4)));
  g.add(mesh(build(SPLIT, prof.length - 1), F('stone', WET, 1.0)));
  // a few granite seams/cracks (thin darker strips) + snow patches on the top
  const snow = M('snow');
  for (const [x, z, sx, sz, ry] of [
    [-0.6, 0.4, 1.3, 0.85, 0.3],
    [1.0, -0.7, 0.9, 0.6, -0.5],
    [0.5, 1.2, 0.6, 0.4, 1.2],
    [-1.6, -0.9, 0.55, 0.4, 0.8],
  ] as const) {
    const s = sph(1, 14, 6);
    s.scale(sx, 0.09, sz);
    g.add(mesh(s, snow, x, 1.03, z, 0, ry));
  }
  for (const [x, z, ry] of [
    [0.2, -0.2, 0.6],
    [-1.2, 0.9, -0.4],
  ] as const)
    g.add(mesh(bx(1.4, 0.03, 0.06), F('stone', WET, 1.0), x, 1.04, z, 0, ry));
  return g;
}

// ---- small wooden sailboat (snekke) -----------------------------------------------------------------

/** Double-ended wooden boat with a small foredeck, mast + boom with the sail furled, pennant and a
 *  string of Christmas lights from the masthead. ~4.2 m long (bow toward +Z). Keel at y=0,
 *  waterline ≈ 0.35 m. */
export function buildSailboat(): THREE.Object3D {
  const g = new THREE.Group();
  const L = 4.2;
  const B = 1.55;
  const Dp = 0.75;
  const seg = 24;
  const rad = 10;
  const outer: number[] = [];
  const inner: number[] = [];
  const station = (t: number, k: number, inset: number, out: number[]) => {
    const zz = (t - 0.5) * 2; // -1 stern .. +1 bow
    const shape = zz > 0 ? Math.pow(Math.max(0, 1 - zz * zz), 0.7) : Math.pow(Math.max(0, 1 - zz * zz), 0.45);
    const half = (B / 2) * shape - inset;
    const sheer = 0.1 * zz * zz * 1.6 + (zz > 0 ? 0.08 * zz : 0);
    const a = (k / rad) * Math.PI;
    const x = -Math.cos(a) * Math.max(half, 0);
    const depth = (Dp - inset) * (1 - 0.3 * zz * zz);
    out.push(x, Dp + sheer - Math.sin(a) * depth, (t - 0.5) * L * (1 - inset * 0.3));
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
  const hullWhite = F('painted', '#f3efe4', 0.5);
  const varnish = M('wood', '#e0a868', 0.6);
  const blue = F('painted', '#2a4d69', 0.5);
  const snow = M('snow');
  g.add(mesh(mk(outer, idx), hullWhite));
  g.add(mesh(mk(inner, idxIn), varnish));
  // varnished rubrail + a blue boot stripe at the waterline
  for (const sx of [1, -1]) {
    const rail: THREE.Vector3[] = [];
    const boot: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const zz = (t - 0.5) * 2;
      const shape = zz > 0 ? Math.pow(Math.max(0, 1 - zz * zz), 0.7) : Math.pow(Math.max(0, 1 - zz * zz), 0.45);
      const half = (B / 2) * shape;
      rail.push(new THREE.Vector3(sx * (half + 0.01), Dp + 0.1 * zz * zz * 1.6 + (zz > 0 ? 0.08 * zz : 0) - 0.03, (t - 0.5) * L));
      boot.push(new THREE.Vector3(sx * (half * 0.86 + 0.01), 0.36, (t - 0.5) * L * 0.9));
    }
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), 32, 0.045, 6), varnish));
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(boot), 32, 0.035, 5), blue));
  }
  // stem posts, keel, foredeck with snow, thwart, tiller
  g.add(mesh(bx(0.08, 0.5, 0.08), varnish, 0, Dp + 0.2, L / 2 - 0.02, 0.3, 0, 0));
  g.add(mesh(bx(0.08, 0.45, 0.08), varnish, 0, Dp + 0.05, -L / 2 + 0.05, -0.25, 0, 0));
  g.add(mesh(bx(0.08, 0.1, L * 0.8), varnish, 0, 0.03, 0));
  g.add(mesh(rbox(B * 0.62, 0.06, 1.1, 0.02), varnish, 0, Dp + 0.08, L / 2 - 0.75));
  g.add(mesh(rbox(B * 0.55, 0.05, 0.95, 0.02), snow, 0, Dp + 0.13, L / 2 - 0.78));
  g.add(mesh(rbox(B * 0.8, 0.06, 0.24, 0.02), varnish, 0, Dp - 0.12, -0.3));
  g.add(mesh(bx(0.06, 0.06, 0.7), varnish, 0, Dp + 0.05, -L / 2 - 0.15, -0.25, 0, 0));
  // mast, boom with furled sail, pennant
  const mastX = 0;
  const mastZ = L / 2 - 1.15;
  const MH = 3.8;
  g.add(mesh(cyl(0.05, 0.07, MH, 8), varnish, mastX, Dp + MH / 2 - 0.2, mastZ));
  g.add(mesh(cyl(0.035, 0.035, 2.0, 6), varnish, 0, Dp + 0.75, mastZ - 1.0, Math.PI / 2, 0, 0));
  const sail = cyl(0.13, 0.08, 1.85, 8);
  sail.rotateX(Math.PI / 2);
  g.add(mesh(sail, F('cloth', '#efe6d2', 0.5), 0, Dp + 0.9, mastZ - 1.0));
  g.add(mesh(sph(0.06, 8, 6), M('gold'), mastX, Dp + MH - 0.15, mastZ));
  {
    const p = new THREE.Shape();
    p.moveTo(0, 0);
    p.lineTo(0.75, -0.07);
    p.lineTo(0, -0.16);
    p.closePath();
    const pg = new THREE.ExtrudeGeometry(p, { depth: 0.02, bevelEnabled: false });
    g.add(mesh(pg, M('felt-red', NO.red), mastX + 0.04, Dp + MH - 0.25, mastZ, 0, -0.4, 0));
  }
  // Christmas lights: masthead → bow and masthead → stern (glowing bulbs, one merged mesh)
  const bulbs: THREE.BufferGeometry[] = [];
  const head = new THREE.Vector3(mastX, Dp + MH - 0.25, mastZ);
  for (const end of [new THREE.Vector3(0, Dp + 0.45, L / 2 + 0.05), new THREE.Vector3(0, Dp + 0.35, -L / 2 - 0.05)]) {
    const n = 11;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const p = head.clone().lerp(end, t);
      p.y -= Math.sin(t * Math.PI) * 0.12;
      const b = new THREE.SphereGeometry(0.045, 6, 4);
      b.translate(p.x, p.y, p.z);
      bulbs.push(b);
    }
    const line = new THREE.CylinderGeometry(0.008, 0.008, head.distanceTo(end), 3);
    line.translate(0, head.distanceTo(end) / 2, 0);
    line.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(head).normalize()));
    line.translate(head.x, head.y, head.z);
    g.add(mesh(line, M('rubber', '#22262c')));
  }
  g.add(mesh(mergeGeometries(bulbs)!, M('glow-warm', '#ffd27a')));
  return g;
}

// ---- signal flag --------------------------------------------------------------------------------------

/** Unique cloth colour so the cloth gets its own material (and its own mesh after finalize). */
export const SIGNAL_CLOTH_COLOR = '#d81f37';
let clothTemplate: THREE.Material | null = null;
/** A fresh, uncached cloth material for one signal flag (rounds may recolour it freely). */
export function signalClothMaterial(color: THREE.ColorRepresentation = SIGNAL_CLOTH_COLOR): THREE.MeshStandardMaterial {
  const m = createFinish('cloth', color, 0.5);
  m.name = 'art:signal-cloth';
  return m;
}
export function signalClothTemplate(): THREE.Material {
  clothTemplate ??= signalClothMaterial();
  return clothTemplate;
}

/** White flag pole (~3 m) on a small granite block, gold finial, and a waving cloth (child mesh
 *  named 'cloth' after finalize, own material). The cloth flies along +X from the pole. */
export function buildSignalFlag(): THREE.Object3D {
  const g = new THREE.Group();
  const white = F('painted', WHITE, 0.8);
  g.add(mesh(rbox(0.6, 0.35, 0.6, 0.08), F('stone', GRANITE, 1.4), 0, 0.17, 0));
  g.add(mesh(rbox(0.66, 0.08, 0.66, 0.04), M('snow'), 0, 0.37, 0));
  g.add(mesh(cyl(0.04, 0.06, 2.8, 8), white, 0, 0.35 + 1.4, 0));
  g.add(mesh(sph(0.08, 10, 8), M('gold'), 0, 3.2, 0));
  // waving cloth: a segmented thin box bent into a wave
  const CW = 1.25;
  const CH = 0.82;
  const cloth = new THREE.BoxGeometry(CW, CH, 0.025, 14, 2, 1);
  const pos = cloth.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + CW / 2) / CW; // 0 at the pole
    pos.setZ(i, pos.getZ(i) + Math.sin(u * 5.2) * 0.11 * u);
    pos.setY(i, pos.getY(i) - u * u * 0.08);
  }
  cloth.computeVertexNormals();
  cloth.translate(CW / 2 + 0.05, 0, 0);
  g.add(mesh(cloth, signalClothTemplate(), 0, 3.0 - CH / 2, 0));
  return g;
}
