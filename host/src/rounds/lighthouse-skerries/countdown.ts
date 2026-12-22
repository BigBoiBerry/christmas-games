// Countdown ring laid on the safe skerry's rim: glows in the marking's colour and drains clockwise.
// (The floating number lives on the SafeMarker in beacon.ts.)
import * as THREE from 'three';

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
    const geo = new THREE.RingGeometry(1, 1.22, 72, 1).rotateX(-Math.PI / 2);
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
