import * as THREE from 'three';
import type { RoundContext } from '../types';
import { Parts, type Factory, berry, brass, cherry, cream, gold, ink, present, sides, spruce } from './factory';

const pine = 0x165352, walnut = 0x713846;

function spool(p: Parts, x: number, z: number, color: number, height: number) {
  p.drum(color, x, height / 2 - 1.71, z, 1.02, height);
  for (let i = 0; i < 3; i++) {
    p.drum(cream, x, height * (0.2 + 0.3 * i) - 1.71, z, 1.03, 0.12);
  }
  for (const y of [-1.66, height - 1.71]) p.drum(brass, x, y, z, 1.22, 0.2);
  p.drum(gold, x, height - 1.58, z, 0.55, 0.19);
  p.drum(walnut, x, height - 1.48, z, 0.32, 0.02);
}

function teddy(p: Parts, x: number, z: number, color: number) {
  const fur = 0xbc704a;
  p.bead(fur, x, -0.78, z, 1.01);
  p.bead(0xffcd95, x, -0.78, z - 0.56, 0.62);
  p.bead(fur, x, 0.69, z, 1.09);
  p.bead(0xffcd95, x, 0.43, z - 0.83, 0.5);
  p.bead(ink, x, 0.59, z - 1.26, 0.15);
  p.drum(color, x, -0.03, z, 0.98, 0.32);
  for (const s of sides) {
    p.bead(fur, x + s * 0.8, 1.43, z, 0.44);
    p.bead(0xffcd95, x + s * 0.8, 1.43, z - 0.2, 0.29);
    p.bead(ink, x + s * 0.39, 0.88, z - 0.98, 0.105);
    p.bead(fur, x + s * 0.93, -0.49, z, 0.46);
    p.bead(fur, x + s * 0.62, -1.31, z - 0.65, 0.5);
  }
}

// Life-size wind-up guards stand on plinths outside the playable track.
function guard(p: Parts, x: number, y: number, z: number) {
  p.drum(walnut, x, y - 3.4, z, 1.32, 6.8);
  p.drum(gold, x, y, z, 1.39, 0.2);
  for (const s of sides) {
    p.drum(ink, x + s * 0.31, y + 0.85, z, 0.28, 1.52);
    p.box(ink, x + s * 0.31, y + 0.29, z - 0.17, 0.58, 0.4, 0.85);
    p.drum(gold, x + s * 0.31, y + 0.98, z, 0.3, 0.12);
    p.drum(cherry, x + s * 0.88, y + 2.36, z, 0.224, 1.32);
    p.drum(gold, x + s * 0.88, y + 2.91, z, 0.31, 0.26);
    p.bead(cream, x + s * 0.88, y + 1.69, z, 0.26);
    p.bead(ink, x + s * 0.29, y + 3.78, z - 0.64, 0.088);
    p.bead(0xff7362, x + s * 0.48, y + 3.54, z - 0.51, 0.142);
    p.box(ink, x + s * 0.18, y + 3.43, z - 0.71, 0.44, 0.145, 0.14, 0, -s * 0.28);
  }
  p.drum(cherry, x, y + 2.3, z, 0.76, 1.55);
  p.drum(ink, x, y + 1.76, z, 0.78, 0.22);
  for (let j = 0; j < 3; j++) p.box(gold, x, y + 2.16 + j * 0.3, z - 0.735, 0.85, 0.09, 0.12);
  p.drum(0xffc693, x, y + 3.7, z, 0.706, 1.26);
  p.drum(ink, x, y + 4.86, z, 0.83, 1.34);
  p.drum(gold, x, y + 4.29, z, 0.88, 0.16);
  p.drum(cherry, x, y + 5.45, z, 0.87, 0.17);
  p.box(gold, x, y + 4.86, z - 0.82, 0.45, 0.45, 0.1, 0, Math.PI / 4);
}

export async function dress(ctx: RoundContext, f: Factory) {
  const bulbs = ctx.art.material('glow-warm');
  const paper = [0x119788, cherry, 0x406bae, berry, gold, 0x76b854];
  // A sunken packing floor and lit service bays give depth cues through the gaps.
  // Keep all tall scenery outside the camera rail, even in the flyover.
  for (let d = -16; d < 448; d += 16) {
    const z = -d, p = f.bay(z);
    const height = d >= 400 ? -2.2 : 0;
    const lamps = new Parts();
    for (let i = 0; i < 4; i++) {
      p.box(i % 2 ? 0x362b41 : 0x3d3043, 0, -8.6, z + i * 4 - 6, 34, 0.4, 4);
    }
    for (const s of sides) {
      p.box(walnut, s * 15, -0.2, z, 0.8, 18, 16);
      p.box(0x40283c, s * 14.2, 0, z, 0.95, 16, 1.1);
      p.box(0x91483a, s * 13.97, height - 1.8, z, 1.36, 0.5, 16);
      for (const dz of [-4, 4]) {
        p.box(0x294166, s * 14.5, height + 2.32, z + dz, 0.4, 7.8, 5.8);
        p.box(walnut, s * 14.25, height + 2.32, z + dz, 0.14, 7.8, 0.16);
        p.box(walnut, s * 14.25, height + 3.42, z + dz, 0.14, 0.15, 5.8);
        p.box(0xdda269, s * 14.2, height + 6.22, z + dz, 0.41, 0.26, 6.18);
      }
      p.drum(brass, s * 13.24, height + 2.2, z, 0.22, 16, 'z');
      p.drum(gold, s * 13.24, height + 2.2, z, 0.36, 0.55, 'z');
      for (let j = -3; j <= 4; j++) {
        const y = height + 2.7 - Math.sin(Math.abs(j) * Math.PI / 8) * 1.3;
        p.drum(ink, s * 12.95, y, z + j * 2, 0.11, 0.44);
        lamps.bead(cream, s * 12.95, y - 0.22, z + j * 2, 0.19);
      }
      // Counter-height side belts. Crossing gates interrupt the rows of parcels.
      p.box(ink, s * 9.99, height - 2.23, z, 3.8, 0.93, 16);
      p.box(brass, s * 8.12, height - 1.96, z, 0.23, 0.52, 16);
      p.box(pine, s * 10, height - 5.44, z, 2.5, 6.1, 1.5);
      for (let j = 0; j < 4; j++) {
        const at = z + j * 4 - 6;
        if ([259, 301, 343].some(track => Math.abs(at + track) < 3.2)) continue;
        const size = 1.2 + ctx.rng() * 1.35;
        const color = paper[Math.floor(ctx.rng() * paper.length)];
        const x = s * (9.7 + ctx.rng() * 0.6);
        if (d > 165 && d < 255) spool(p, x, at, color, size + 1.4);
        else if (d > 80 && d < 165 && j % 2) teddy(p, x, at, color);
        else {
          p.box(0x172235, x, height - 1.76, at, size * 1.1, 0.02, size * 1.1);
          present(p, x, height - 1.76, at, size, color, color === gold ? cherry : cream);
        }
      }
    }
    lamps.mesh(bulbs, ctx.root);
  }

  for (const track of [259, 301, 343]) for (const s of sides) {
    const p = f.bay(-track);
    p.box(0x271f30, 13.72 * s, 1.52, -track, 0.47, 3.68, 3.8);
    p.box(cherry, 13.28 * s, 3.46, -track, 1.32, 0.54, 4.38);
    p.box(gold, 13.28 * s, 3.8, -track, 1.49, 0.19, 4.52);
    for (const end of sides) p.box(cherry, 13.32 * s, 1.5, -track + 1.86 * end, 0.99, 3.53, 0.46);
  }

  const rear = f.bay(7);
  rear.box(0x4a263b, 0, 2, 9, 32, 24, 2);
  for (let i = -9; i <= 9; i++) rear.box(i % 2 ? 0x9e4a3c : 0x8c3a37, i * 1.6, 3, 7.86, 1.52, 18, 0.2);
  rear.box(pine, 0, 1.3, 7.49, 11.9, 5.2, 0.58);
  for (const s of sides) {
    guard(rear, s * 7.26, -0.32, 3.1);
    guard(f.bay(-418), s * 6.99, -2.6, -417.2);
    for (let j = 0; j < 15; j++) rear.drum(j % 2 ? cherry : cream, s * 5.7, j * 0.37, 6.85, 0.24, 0.37);
    rear.drum(gold, s * 5.7, 5.57, 6.85, 0.33, 0.16);
    rear.bead(gold, s * 5.7, 5.84, 6.85, 0.27);
    for (let i = 0; i < 4; i++) present(rear, s * (4.6 - i * 0.94), 0, 5.91, 0.85, paper[i], cream);
    const dock = f.bay(-421);
    dock.box(spruce, s * 8.3, -3, -421, 4.6, 1.55, 5);
    for (let i = 0; i < 12; i++) dock.drum(i % 2 ? cream : cherry, s * 6, -2 + i * 0.35, -421, 0.18, 0.35);
    dock.bead(gold, s * 6, 2.25, -421, 0.33);
  }
  rear.box(gold, 0, 2.87, 6.97, 10.8, 2.36, 0.43);
  rear.box(berry, 0, 2.87, 6.69, 10.49, 2.07, 0.22);
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ffefbf';
  c.font = '900 128px "Fredoka Variable", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('TOY WORKS', 512, 104, 820);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 1.95), sign);
  plaque.position.set(0, 2.87, 6.55);
  plaque.rotation.y = Math.PI;
  ctx.root.add(plaque);
  const marquee = new Parts();
  for (let i = -9; i <= 9; i++) {
    marquee.bead(cream, i * 0.55, 4.08, 6.65, 0.097);
    marquee.bead(cream, i * 0.55, 1.7, 6.65, 0.097);
  }
  marquee.mesh(bulbs, ctx.root);
  const sleigh = await ctx.art.prop('sleigh');
  sleigh.position.set(8.45, -2.2, -420.8);
  sleigh.scale.setScalar(1.7);
  ctx.root.add(sleigh);
  return () => { sign.dispose(); texture.dispose(); };
}
