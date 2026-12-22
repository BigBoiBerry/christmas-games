// The eight skerry markings: a colour AND a shape each, so the signal reads for everyone
// (colour-blind players go by the shape). Shapes are unit-sized (about 1 m across, centred) and
// shared by the painted rock symbols (ShapeGeometry), the little sea-mark pennants and the big
// signal flag on the lighthouse (both drawn on canvases).
import * as THREE from 'three';

export interface Marking {
  key: string;
  /** Spoken name for captions, e.g. "RED HEART". */
  name: string;
  color: string;
  shapes: THREE.Shape[];
}

function heart(): THREE.Shape[] {
  const s = new THREE.Shape();
  s.moveTo(0, -0.46);
  s.bezierCurveTo(-0.08, -0.36, -0.5, -0.08, -0.5, 0.17);
  s.bezierCurveTo(-0.5, 0.4, -0.3, 0.48, -0.2, 0.48);
  s.bezierCurveTo(-0.08, 0.48, 0, 0.38, 0, 0.3);
  s.bezierCurveTo(0, 0.38, 0.08, 0.48, 0.2, 0.48);
  s.bezierCurveTo(0.3, 0.48, 0.5, 0.4, 0.5, 0.17);
  s.bezierCurveTo(0.5, -0.08, 0.08, -0.36, 0, -0.46);
  return [s];
}

function star(): THREE.Shape[] {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    const r = i % 2 ? 0.22 : 0.52;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r - 0.03;
    if (i) s.lineTo(x, y);
    else s.moveTo(x, y);
  }
  s.closePath();
  return [s];
}

function tree(): THREE.Shape[] {
  const s = new THREE.Shape();
  const pts: [number, number][] = [
    [0, 0.5], [0.24, 0.2], [0.13, 0.2], [0.34, -0.08], [0.2, -0.08], [0.44, -0.34], [0.09, -0.34],
    [0.09, -0.5], [-0.09, -0.5], [-0.09, -0.34], [-0.44, -0.34], [-0.2, -0.08], [-0.34, -0.08], [-0.13, 0.2], [-0.24, 0.2],
  ];
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return [s];
}

function bar(len: number, w: number, angle: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const corners: [number, number][] = [[-len / 2, -w / 2], [len / 2, -w / 2], [len / 2, w / 2], [-len / 2, w / 2]];
  corners.forEach(([x, y], i) => {
    const px = cx + x * c - y * n;
    const py = cy + x * n + y * c;
    if (i) s.lineTo(px, py);
    else s.moveTo(px, py);
  });
  s.closePath();
  return s;
}

function snowflake(): THREE.Shape[] {
  const out: THREE.Shape[] = [];
  for (let i = 0; i < 3; i++) out.push(bar(1.0, 0.11, Math.PI / 2 + (i * Math.PI) / 3));
  // little V branches near each arm tip
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    const cx = Math.cos(a) * 0.3;
    const cy = Math.sin(a) * 0.3;
    out.push(bar(0.28, 0.09, a + 0.75, cx + Math.cos(a + 0.75) * 0.1, cy + Math.sin(a + 0.75) * 0.1));
    out.push(bar(0.28, 0.09, a - 0.75, cx + Math.cos(a - 0.75) * 0.1, cy + Math.sin(a - 0.75) * 0.1));
  }
  return out;
}

function moon(): THREE.Shape[] {
  // Crescent: outer circle arc minus an offset circle, traced as one outline.
  const s = new THREE.Shape();
  const R = 0.48;
  const r = 0.4;
  const ox = 0.2;
  // Intersection angles of the two circles (centres 0 and ox, radii R and r).
  const x = (R * R - r * r + ox * ox) / (2 * ox);
  const y = Math.sqrt(Math.max(0, R * R - x * x));
  const aOuter = Math.atan2(y, x);
  const aInner = Math.atan2(y, x - ox);
  s.absarc(-0.06, 0, R, aOuter, Math.PI * 2 - aOuter, false);
  s.absarc(ox - 0.06, 0, r, -aInner, aInner, true);
  return [s];
}

function diamond(): THREE.Shape[] {
  const s = new THREE.Shape();
  s.moveTo(0, 0.52);
  s.lineTo(0.38, 0);
  s.lineTo(0, -0.52);
  s.lineTo(-0.38, 0);
  s.closePath();
  return [s];
}

function ring(): THREE.Shape[] {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.46, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.25, 0, Math.PI * 2, true);
  s.holes.push(hole);
  return [s];
}

function bell(): THREE.Shape[] {
  const s = new THREE.Shape();
  s.moveTo(-0.08, 0.42);
  s.bezierCurveTo(-0.3, 0.38, -0.3, 0.1, -0.33, -0.12);
  s.bezierCurveTo(-0.36, -0.26, -0.46, -0.3, -0.46, -0.34);
  s.lineTo(0.46, -0.34);
  s.bezierCurveTo(0.46, -0.3, 0.36, -0.26, 0.33, -0.12);
  s.bezierCurveTo(0.3, 0.1, 0.3, 0.38, 0.08, 0.42);
  s.lineTo(0.08, 0.5);
  s.lineTo(-0.08, 0.5);
  s.closePath();
  const clapper = new THREE.Shape();
  clapper.absarc(0, -0.42, 0.1, 0, Math.PI * 2, false);
  return [s, clapper];
}

export const MARKINGS: Marking[] = [
  { key: 'heart', name: 'RED HEART', color: '#e8323c', shapes: heart() },
  { key: 'star', name: 'YELLOW STAR', color: '#ffcf1f', shapes: star() },
  { key: 'tree', name: 'GREEN TREE', color: '#27b04a', shapes: tree() },
  { key: 'snowflake', name: 'BLUE SNOWFLAKE', color: '#2f78ff', shapes: snowflake() },
  { key: 'moon', name: 'PURPLE MOON', color: '#9a4ee6', shapes: moon() },
  { key: 'diamond', name: 'ORANGE DIAMOND', color: '#ff7a1a', shapes: diamond() },
  { key: 'ring', name: 'PINK RING', color: '#ff5fb4', shapes: ring() },
  { key: 'bell', name: 'TEAL BELL', color: '#12c3b6', shapes: bell() },
];

/** Flat symbol geometry in the XZ plane (facing +Y), `size` metres across. */
export function symbolGeometry(m: Marking, size: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(m.shapes, 6);
  g.rotateX(-Math.PI / 2);
  g.scale(size, 1, size);
  return g;
}

function tracePath(ctx: CanvasRenderingContext2D, pts: THREE.Vector2[], cx: number, cy: number, s: number) {
  pts.forEach((p, i) => (i ? ctx.lineTo(cx + p.x * s, cy - p.y * s) : ctx.moveTo(cx + p.x * s, cy - p.y * s)));
  ctx.closePath();
}

/** Draw a marking's symbol on a canvas, centred at (cx, cy), `s` px across. */
export function drawSymbol(ctx: CanvasRenderingContext2D, m: Marking, cx: number, cy: number, s: number, fill: string) {
  ctx.fillStyle = fill;
  for (const shape of m.shapes) {
    ctx.beginPath();
    tracePath(ctx, shape.getPoints(10), cx, cy, s);
    for (const h of shape.holes) tracePath(ctx, h.getPoints(10), cx, cy, s);
    ctx.fill('evenodd');
  }
}

/** Draw a marking's symbol with a soft dark halo so light colours (yellow) read on white. */
export function haloSymbol(c: CanvasRenderingContext2D, m: Marking, x: number, y: number, s: number) {
  c.save();
  c.shadowColor = 'rgba(10,20,40,0.55)';
  c.shadowBlur = s * 0.06;
  drawSymbol(c, m, x, y, s, m.color);
  drawSymbol(c, m, x, y, s, m.color);
  c.restore();
}

/** A flag cloth: coloured field, white border stripe and a big white symbol. */
export function flagTexture(m: Marking, w = 256, h = 176): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  c.fillStyle = m.color;
  c.fillRect(0, 0, w, h);
  // soft fabric shading
  const g = c.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.12)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(0,0,0,0.1)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.lineWidth = h * 0.05;
  c.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
  // dark halo so the symbol pops even on the yellow flag
  c.save();
  c.shadowColor = 'rgba(0,0,0,0.45)';
  c.shadowBlur = h * 0.05;
  drawSymbol(c, m, w / 2, h / 2, h * 0.72, '#ffffff');
  c.restore();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
