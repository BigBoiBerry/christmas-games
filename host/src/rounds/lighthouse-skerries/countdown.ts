// Big floating countdown over the safe skerry: the symbol's colour ring drains, the number counts.
import * as THREE from 'three';
import { drawSymbol, type Marking } from './symbols';

const SIZE = 256;

export class Countdown {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private mat: THREE.SpriteMaterial;
  private key = '';

  constructor() {
    this.canvas.width = this.canvas.height = SIZE;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.renderOrder = 20;
    this.sprite.visible = false;
    this.sprite.scale.setScalar(1.55);
  }

  /** `left` seconds remaining of `total`. */
  draw(m: Marking, left: number, total: number) {
    const n = Math.max(0, Math.ceil(left - 1e-3));
    const frac = Math.max(0, Math.min(1, left / total));
    const key = `${m.key}|${n}|${Math.round(frac * 48)}`;
    if (key === this.key) return;
    this.key = key;
    const c = this.canvas.getContext('2d')!;
    const h = SIZE / 2;
    c.clearRect(0, 0, SIZE, SIZE);
    // backing disc
    c.beginPath();
    c.arc(h, h, h * 0.86, 0, Math.PI * 2);
    c.fillStyle = 'rgba(12,22,40,0.72)';
    c.fill();
    // draining ring in the marking's colour
    c.lineWidth = SIZE * 0.085;
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.beginPath();
    c.arc(h, h, h * 0.78, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = m.color;
    c.beginPath();
    c.arc(h, h, h * 0.78, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    c.stroke();
    // faint symbol behind the number
    c.globalAlpha = 0.35;
    drawSymbol(c, m, h, h, SIZE * 0.6, m.color);
    c.globalAlpha = 1;
    c.font = `900 ${Math.round(SIZE * 0.5)}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = SIZE * 0.05;
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.strokeText(String(n), h, h + SIZE * 0.03);
    c.fillStyle = n <= 1 ? '#ff6b5a' : '#ffffff';
    c.fillText(String(n), h, h + SIZE * 0.03);
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose();
    this.mat.dispose();
    this.sprite.removeFromParent();
  }
}

/** Flat glowing ring laid on the safe rock's rim that drains clockwise as time runs out. */
export class RimTimer {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      uniforms: { uFrac: { value: 1 }, uColor: { value: new THREE.Color() }, uPulse: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform float uFrac;
        uniform vec3 uColor;
        uniform float uPulse;
        void main() {
          // 0 at the back (12 o'clock as seen from the camera), clockwise.
          float a = atan(vP.x, -vP.y) / 6.28318 + 0.5;
          a = fract(a + 0.5);
          float lit = step(a, uFrac);
          vec3 c = mix(vec3(0.08, 0.1, 0.14), uColor * (1.6 + uPulse), lit);
          gl_FragColor = vec4(c, mix(0.45, 1.0, lit));
        }
      `,
    });
    const geo = new THREE.RingGeometry(1, 1.16, 72, 1).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 3;
  }

  set(radius: number, color: string, frac: number, pulse: number) {
    this.mesh.scale.setScalar(radius);
    (this.mat.uniforms.uColor.value as THREE.Color).set(color);
    this.mat.uniforms.uFrac.value = frac;
    this.mat.uniforms.uPulse.value = pulse;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}
