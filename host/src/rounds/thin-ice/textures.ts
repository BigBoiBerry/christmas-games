// Procedural canvas textures owned by the thin-ice round (disposed with it).
// The art kit has no textures for cracks or water, so we draw them here.
import * as THREE from 'three';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A radial crack web on transparent background, clipped to a disc so the square plane
 * never shows cracks hanging past the hex tile edge.
 */
export function makeCrackTexture(seed = 11, size = 512): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = seeded(seed);
  const cx = size / 2;
  const cy = size / 2;

  const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    let px = x;
    let py = y;
    const steps = 4 + Math.floor(rnd() * 3);
    for (let i = 0; i < steps; i++) {
      const a = ang + (rnd() - 0.5) * 0.85;
      const l = len / steps;
      const nx = px + Math.cos(a) * l;
      const ny = py + Math.sin(a) * l;
      const k = 1 - i / steps;
      g.strokeStyle = `rgba(14,38,62,${0.42 + 0.3 * k})`;
      g.lineWidth = Math.max(1.1, w * k);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(nx, ny);
      g.stroke();
      // faint highlight so cracks read on dark ice too
      g.strokeStyle = `rgba(230,250,255,${0.16 * k})`;
      g.lineWidth = Math.max(0.8, w * k * 0.45);
      g.beginPath();
      g.moveTo(px - 1.5, py - 1.5);
      g.lineTo(nx - 1.5, ny - 1.5);
      g.stroke();
      if (depth > 0 && rnd() < 0.5) branch(nx, ny, a + (rnd() - 0.5) * 1.9, len * 0.42, w * 0.55, depth - 1);
      px = nx;
      py = ny;
    }
  };

  const arms = 8 + Math.floor(rnd() * 4);
  for (let i = 0; i < arms; i++) {
    branch(cx, cy, (i / arms) * Math.PI * 2 + rnd() * 0.35, size * 0.46, 8.5, 2);
  }
  // Little inner splinters around the impact point.
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2;
    branch(cx, cy, a, size * (0.06 + rnd() * 0.08), 4, 0);
  }

  // Clip everything to a soft disc (inradius of the hex tile).
  g.globalCompositeOperation = 'destination-in';
  const grad = g.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.5);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.72, 'rgba(0,0,0,0.95)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Dark, gently mottled water with a few soft glints. Tiles seamlessly enough for slow scrolling. */
export function makeWaterTexture(seed = 5, size = 256): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = seeded(seed);
  g.fillStyle = '#1b4466';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 8 + rnd() * 46;
    const light = rnd() > 0.62;
    // Draw each blob at its wrapped copies so the texture tiles without visible seams.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grd.addColorStop(0, light ? 'rgba(150,215,245,0.18)' : 'rgba(6,24,44,0.4)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}
