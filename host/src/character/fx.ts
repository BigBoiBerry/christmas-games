// Tiny per-character sprite FX (one THREE.Points draw call, only visible while active):
// sparkles, dizzy stars, tears, music notes, hearts, rain cloud, "!" and "HA!".
import * as THREE from 'three';
import { shared } from './geometry';

export const GLYPH = { sparkle: 0, star: 1, drop: 2, note: 3, heart: 4, cloud: 5, bang: 6, ha: 7, puff: 8, confetti: 9 } as const;
export type Glyph = keyof typeof GLYPH;

function drawAtlas(): HTMLCanvasElement {
  const C = 128;
  const cv = document.createElement('canvas');
  cv.width = C * 4;
  cv.height = C * 4;
  const g = cv.getContext('2d')!;
  const outline = 'rgba(30,24,48,0.9)';
  const cell = (i: number, fn: () => void) => {
    g.save();
    g.translate((i % 4) * C + C / 2, Math.floor(i / 4) * C + C / 2);
    fn();
    g.restore();
  };
  const starPath = (pts: number, r0: number, r1: number) => {
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = (i / (pts * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? r1 : r0;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
  };
  // 0 sparkle
  cell(0, () => {
    const rg = g.createRadialGradient(0, 0, 0, 0, 0, 60);
    rg.addColorStop(0, 'rgba(255,255,255,0.9)');
    rg.addColorStop(0.25, 'rgba(255,250,220,0.35)');
    rg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = rg;
    g.fillRect(-64, -64, 128, 128);
    g.fillStyle = '#ffffff';
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const b = a + Math.PI / 4;
      g.lineTo(Math.cos(a) * 58, Math.sin(a) * 58);
      g.lineTo(Math.cos(b) * 10, Math.sin(b) * 10);
    }
    g.closePath();
    g.fill();
  });
  // 1 star
  cell(1, () => {
    starPath(5, 54, 24);
    g.lineWidth = 10;
    g.lineJoin = 'round';
    g.strokeStyle = outline;
    g.stroke();
    const sg = g.createLinearGradient(0, -50, 0, 50);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(1, '#d9d9d9');
    g.fillStyle = sg;
    g.fill();
  });
  // 2 drop
  cell(2, () => {
    g.beginPath();
    g.moveTo(0, -52);
    g.bezierCurveTo(18, -22, 36, 4, 36, 22);
    g.arc(0, 22, 36, 0, Math.PI);
    g.bezierCurveTo(-36, 4, -18, -22, 0, -52);
    g.closePath();
    g.lineWidth = 7;
    g.strokeStyle = outline;
    g.stroke();
    g.fillStyle = '#f2f6ff';
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(-13, 18, 8, 13, 0.4, 0, Math.PI * 2);
    g.fill();
  });
  // 3 note
  cell(3, () => {
    g.lineWidth = 9;
    g.strokeStyle = outline;
    g.fillStyle = '#ffffff';
    const note = () => {
      g.beginPath();
      g.ellipse(-16, 30, 22, 16, -0.4, 0, Math.PI * 2);
      g.moveTo(4, 26);
      g.lineTo(4, -46);
      g.quadraticCurveTo(28, -30, 36, -8);
    };
    note();
    g.stroke();
    g.beginPath();
    g.ellipse(-16, 30, 22, 16, -0.4, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#ffffff';
    g.beginPath();
    g.moveTo(4, 26);
    g.lineTo(4, -46);
    g.quadraticCurveTo(28, -30, 36, -8);
    g.stroke();
  });
  // 4 heart
  cell(4, () => {
    g.beginPath();
    g.moveTo(0, 44);
    g.bezierCurveTo(-60, 0, -40, -50, 0, -22);
    g.bezierCurveTo(40, -50, 60, 0, 0, 44);
    g.closePath();
    g.lineWidth = 8;
    g.strokeStyle = outline;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fill();
  });
  // 5 cloud
  cell(5, () => {
    g.beginPath();
    for (const [x, y, r] of [
      [-30, 8, 26],
      [0, -6, 34],
      [32, 6, 26],
      [12, 18, 24],
      [-14, 20, 22],
    ]) {
      g.moveTo(x + r, y);
      g.arc(x, y, r, 0, Math.PI * 2);
    }
    g.lineWidth = 8;
    g.strokeStyle = outline;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fill();
  });
  // 6 "!"  7 "HA!"
  for (const [i, text, size] of [
    [6, '!', 100],
    [7, 'HA!', 50],
  ] as const) {
    cell(i, () => {
      g.font = `900 ${size}px "Arial Black", "Arial", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 12;
      g.lineJoin = 'round';
      g.strokeStyle = outline;
      g.strokeText(text, 0, 4);
      g.fillStyle = '#ffffff';
      g.fillText(text, 0, 4);
    });
  }
  // 8 soft snow puff (no outline)
  cell(8, () => {
    for (const [x, y, r] of [
      [-18, 8, 34],
      [16, 4, 38],
      [0, -14, 36],
    ]) {
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,0.95)');
      rg.addColorStop(0.6, 'rgba(255,255,255,0.7)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  // 9 confetti ribbon
  cell(9, () => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(-40, -14);
    g.quadraticCurveTo(-14, -34, 0, -10);
    g.quadraticCurveTo(14, 14, 40, -6);
    g.lineTo(40, 12);
    g.quadraticCurveTo(14, 32, 0, 8);
    g.quadraticCurveTo(-14, -16, -40, 4);
    g.closePath();
    g.fill();
  });
  return cv;
}

const atlas = shared(() => {
  const t = new THREE.CanvasTexture(drawAtlas());
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
});

const VERT = /* glsl */ `
attribute float aSize;
attribute vec4 aColor;
attribute float aCell;
attribute float aRot;
uniform float uViewH;
varying vec4 vColor;
varying float vCell;
varying float vRot;
void main() {
  vColor = aColor;
  vCell = aCell;
  vRot = aRot;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float persp = projectionMatrix[3][3] > 0.5 ? 1.0 : -mv.z;
  gl_PointSize = aSize * projectionMatrix[1][1] * uViewH * 0.5 / persp;
  if (aColor.a <= 0.001) gl_PointSize = 0.0;
}
`;
const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec4 vColor;
varying float vCell;
varying float vRot;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vRot), s = sin(vRot);
  p = mat2(c, -s, s, c) * p + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
  float col = mod(vCell, 4.0);
  float row = floor(vCell / 4.0);
  vec2 uv = vec2((col + p.x) / 4.0, 1.0 - (row + p.y) / 4.0);
  vec4 t = texture2D(uAtlas, uv);
  gl_FragColor = vec4(t.rgb * vColor.rgb, t.a * vColor.a);
  if (gl_FragColor.a < 0.01) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const MAX = 64;

interface P {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  grow: number;
  color: THREE.Color;
  alpha: number;
  cell: number;
  rot: number;
  spin: number;
  gravity: number;
  drag: number;
  pop: boolean;
}

export interface EmitOpts {
  pos: THREE.Vector3;
  vel?: THREE.Vector3;
  life?: number;
  size?: number;
  grow?: number;
  color?: THREE.ColorRepresentation;
  gravity?: number;
  drag?: number;
  spin?: number;
  rot?: number;
  pop?: boolean;
}

export class CharacterFX {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private geo: THREE.BufferGeometry;
  private mat: THREE.ShaderMaterial;
  private aPos: Float32Array;
  private aSize: Float32Array;
  private aColor: Float32Array;
  private aCell: Float32Array;
  private aRot: Float32Array;
  private active = 0;
  /** 0..1, dizzy stars orbiting the head. */
  dizzy = 0;
  private dizzyT = 0;
  /** 0..1, sad rain cloud above the head. */
  cloud = 0;
  private rainT = 0;

  constructor() {
    for (let i = 0; i < MAX; i++)
      this.ps.push({
        alive: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        max: 1,
        size: 0.1,
        grow: 0,
        color: new THREE.Color(),
        alpha: 1,
        cell: 0,
        rot: 0,
        spin: 0,
        gravity: 0,
        drag: 0,
        pop: false,
      });
    const n = MAX + 5;
    this.aPos = new Float32Array(n * 3);
    this.aSize = new Float32Array(n);
    this.aColor = new Float32Array(n * 4);
    this.aCell = new Float32Array(n);
    this.aRot = new Float32Array(n);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.aPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.aSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.aColor, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aCell', new THREE.BufferAttribute(this.aCell, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aRot', new THREE.BufferAttribute(this.aRot, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uAtlas: { value: atlas.acquire() }, uViewH: { value: 1080 } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    this.points.visible = false;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(size);
      this.mat.uniforms.uViewH.value = size.y;
    };
  }

  emit(glyph: Glyph, o: EmitOpts) {
    const p = this.ps.find((q) => !q.alive) ?? this.ps[Math.floor(Math.random() * MAX)];
    p.alive = true;
    p.pos.copy(o.pos);
    p.vel.copy(o.vel ?? new THREE.Vector3());
    p.life = 0;
    p.max = o.life ?? 1;
    p.size = o.size ?? 0.12;
    p.grow = o.grow ?? 0;
    p.color.set(o.color ?? '#ffffff');
    p.cell = GLYPH[glyph];
    p.rot = o.rot ?? (Math.random() - 0.5) * 0.6;
    p.spin = o.spin ?? 0;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    p.pop = o.pop ?? true;
  }

  sparkleBurst(
    center: THREE.Vector3,
    n: number,
    radius = 0.35,
    colors: THREE.ColorRepresentation[] = ['#fff6c8', '#ffffff', '#ffd76a'],
    glyph: Glyph = 'sparkle',
  ) {
    for (let i = 0; i < n; i++) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 - 0.2, Math.random() - 0.5).normalize();
      this.emit(glyph, {
        pos: center.clone().addScaledVector(dir, radius * (0.6 + Math.random() * 0.5)),
        vel: dir.multiplyScalar(0.6 + Math.random() * 0.8),
        life: 0.5 + Math.random() * 0.5,
        size: 0.12 + Math.random() * 0.12,
        color: colors[i % colors.length],
        drag: 2.5,
        spin: (Math.random() - 0.5) * 6,
      });
    }
  }

  update(dt: number, headPos: THREE.Vector3, time: number) {
    let k = 0;
    const write = (pos: THREE.Vector3, size: number, color: THREE.Color, alpha: number, cell: number, rot: number) => {
      this.aPos[k * 3] = pos.x;
      this.aPos[k * 3 + 1] = pos.y;
      this.aPos[k * 3 + 2] = pos.z;
      this.aSize[k] = size;
      this.aColor[k * 4] = color.r;
      this.aColor[k * 4 + 1] = color.g;
      this.aColor[k * 4 + 2] = color.b;
      this.aColor[k * 4 + 3] = alpha;
      this.aCell[k] = cell;
      this.aRot[k] = rot;
      k++;
    };
    for (const p of this.ps) {
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.max) {
        p.alive = false;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.spin * dt;
      const t = p.life / p.max;
      const popIn = p.pop ? Math.min(1, p.life / 0.08) : 1;
      const fade = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      const s = p.size * (1 + p.grow * t) * (p.pop ? 0.6 + 0.4 * popIn : 1);
      write(p.pos, s, p.color, fade * popIn, p.cell, p.rot);
    }
    // dizzy stars
    if (this.dizzy > 0.01) {
      this.dizzyT += dt * 5.5;
      for (let i = 0; i < 3; i++) {
        const a = this.dizzyT + (i / 3) * Math.PI * 2;
        _v.set(Math.cos(a) * 0.32, 0.36 + Math.sin(a * 2 + i) * 0.03, Math.sin(a) * 0.32).add(headPos);
        write(_v, 0.15 * this.dizzy, _yellow, Math.min(1, this.dizzy * 1.5), GLYPH.star, a * 0.5);
      }
    }
    // rain cloud
    if (this.cloud > 0.01) {
      _v.copy(headPos).add(_cloudOff);
      _v.y += Math.sin(time * 2) * 0.02;
      write(_v, 0.62 * this.cloud, _grey, Math.min(1, this.cloud * 1.4), GLYPH.cloud, 0);
      this.rainT += dt;
      if (this.rainT > 0.07 && this.cloud > 0.6) {
        this.rainT = 0;
        this.emit('drop', {
          pos: _v.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.36, -0.08, (Math.random() - 0.5) * 0.2)),
          vel: new THREE.Vector3(0, -2.2, 0),
          life: 0.28,
          size: 0.07,
          color: '#8fc6ff',
          pop: false,
          rot: 0,
        });
      }
    }
    for (let i = k; i < k + 1 && i < MAX + 5; i++) this.aColor[i * 4 + 3] = 0;
    this.geo.setDrawRange(0, k);
    this.active = k;
    this.points.visible = k > 0;
    if (k > 0) {
      for (const name of ['position', 'aSize', 'aColor', 'aCell', 'aRot']) {
        (this.geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
      }
    }
  }

  get activeCount() {
    return this.active;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    atlas.release();
  }
}

const _v = new THREE.Vector3();
const _yellow = new THREE.Color('#ffd84a');
const _grey = new THREE.Color('#8d97ab');
const _cloudOff = new THREE.Vector3(0, 0.62, 0);
