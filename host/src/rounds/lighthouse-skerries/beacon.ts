// The safe-rock beacon: what makes the signalled skerry unmistakable from across the room.
//   * SafePillar — a column of light in the marking's colour rising from the rock (additive, 1 draw).
//   * SafeMarker — a big bobbing sign above the rock: the marking's symbol on a white disc with a
//     coloured arrow pointing down at the rock and the countdown number inside it (1 draw).
// Only ever shown on the TRUE safe rock, and only once the signal has settled.
import * as THREE from 'three';
import { haloSymbol, type Marking } from './symbols';

export class SafePillar {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying float vFacing;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalize(normalMatrix * normal);
          vFacing = abs(dot(n, normalize(-mv.xyz)));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vFacing;
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uAlpha;
        void main() {
          float h = clamp(vUv.y, 0.0, 1.0);
          float fade = (1.0 - h) * (1.0 - h);
          float foot = 1.0 + 1.6 * exp(-h * 14.0);
          float streak = 0.72 + 0.28 * sin(vUv.x * 6.28318 * 7.0 + uTime * 1.3);
          float rise = 0.62 + 0.38 * sin(h * 16.0 - uTime * 5.0);
          float edge = 0.4 + 0.9 * (1.0 - vFacing);
          float a = fade * foot * streak * rise * edge * uAlpha;
          gl_FragColor = vec4(uColor * a * 0.9, 1.0);
        }
      `,
    });
    const geo = new THREE.CylinderGeometry(1, 1, 1, 36, 1, true).translate(0, 0.5, 0);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  /** alpha 0 hides it. */
  set(x: number, y: number, z: number, radius: number, height: number, color: string, alpha: number, time: number) {
    this.mesh.visible = alpha > 0.01;
    if (!this.mesh.visible) return;
    this.mesh.position.set(x, y, z);
    this.mesh.scale.set(radius, height, radius);
    (this.mat.uniforms.uColor.value as THREE.Color).set(color);
    this.mat.uniforms.uAlpha.value = alpha;
    this.mat.uniforms.uTime.value = time;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

const MW = 256;
const MH = 384;

export class SafeMarker {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private mat: THREE.SpriteMaterial;
  private key = '';

  constructor() {
    this.canvas.width = MW;
    this.canvas.height = MH;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    // A touch under 1 so the white disc doesn't bloom into a blob.
    this.mat.color.setScalar(0.92);
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.center.set(0.5, 0); // the arrow tip sits at the sprite's position
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
  }

  /** `left` seconds remaining of `total`. */
  draw(m: Marking, left: number, total: number) {
    const n = Math.max(0, Math.ceil(left - 1e-3));
    const frac = Math.max(0, Math.min(1, left / total));
    const key = `${m.key}|${n}|${Math.round(frac * 40)}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d')!;
    c.clearRect(0, 0, MW, MH);
    const cx = MW / 2;
    const cy = 122;
    const R = 104;

    // Arrow (drawn first so the disc overlaps its top): coloured, white outline, dark halo.
    const ay0 = cy + R * 0.55;
    const ay1 = MH - 8;
    const aw = 92;
    const arrow = () => {
      c.beginPath();
      c.moveTo(cx - aw, ay0);
      c.lineTo(cx + aw, ay0);
      c.lineTo(cx, ay1);
      c.closePath();
    };
    c.lineJoin = 'round';
    arrow();
    c.lineWidth = 22;
    c.strokeStyle = 'rgba(8,16,34,0.55)';
    c.stroke();
    arrow();
    c.lineWidth = 10;
    c.strokeStyle = '#ffffff';
    c.stroke();
    c.fillStyle = m.color;
    c.fill();

    // Disc: dark halo, white face, draining coloured ring, big coloured symbol.
    c.beginPath();
    c.arc(cx, cy, R + 8, 0, Math.PI * 2);
    c.fillStyle = 'rgba(8,16,34,0.55)';
    c.fill();
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.fillStyle = '#ffffff';
    c.fill();
    c.lineWidth = 16;
    c.strokeStyle = 'rgba(20,30,50,0.16)';
    c.beginPath();
    c.arc(cx, cy, R - 10, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = m.color;
    c.beginPath();
    c.arc(cx, cy, R - 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    c.stroke();
    haloSymbol(c, m, cx, cy, R * 1.36);

    // Countdown number inside the arrow.
    c.font = `800 72px "Fredoka Variable", "Fredoka", system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const ny = ay0 + (ay1 - ay0) * 0.36;
    c.lineWidth = 10;
    c.strokeStyle = 'rgba(8,16,34,0.75)';
    c.strokeText(String(n), cx, ny);
    c.fillStyle = '#ffffff';
    c.fillText(String(n), cx, ny);
    this.tex.needsUpdate = true;
  }

  /** Place the arrow tip at (x, y, z), `width` metres wide. */
  place(x: number, y: number, z: number, width: number) {
    this.sprite.position.set(x, y, z);
    this.sprite.scale.set(width, (width * MH) / MW, 1);
  }

  dispose() {
    this.tex.dispose();
    this.mat.dispose();
    this.sprite.removeFromParent();
  }
}
