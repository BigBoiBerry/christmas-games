// GPU snowfall (or warm dust motes indoors): one Points draw call. Flakes live in a box that
// wraps around the camera in the vertex shader, so they never run out and cost no CPU.
import * as THREE from 'three';

export interface SnowParams {
  count: number;
  color: THREE.ColorRepresentation;
  size: number; // world metres
  fall: number; // m/s
  sway: number;
  opacity: number;
  box?: [number, number, number];
}

const vert = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uSize, uFall, uSway, uPixel;
uniform vec3 uBox, uCam;
varying float vAlpha;
void main() {
  vec3 p = aSeed.xyz * uBox;
  p.y -= uTime * uFall * (0.75 + aSeed.w * 0.5);
  p.x += sin(uTime * (0.6 + aSeed.w) + aSeed.w * 30.0) * uSway;
  p.z += cos(uTime * (0.5 + aSeed.w * 0.7) + aSeed.y * 20.0) * uSway;
  // wrap into a box centred on the camera
  vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
  vec3 world = uCam + rel;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = -mv.z;
  gl_PointSize = clamp(uSize * (0.6 + aSeed.w * 0.8) * uPixel / max(dist, 0.1), 1.0, 48.0);
  // fade very near (no giant blobs) and toward the box edge
  vAlpha = smoothstep(1.2, 4.0, dist) * (1.0 - smoothstep(0.32, 0.5, max(abs(rel.x) / uBox.x, abs(rel.z) / uBox.z)));
}`;

const frag = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.15, d) * vAlpha * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

export class Snowfall {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private base: number;

  constructor(p: SnowParams) {
    const n = p.count;
    this.base = n;
    const seeds = new Float32Array(n * 4);
    let s = 12345;
    const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < n * 4; i++) seeds[i] = rnd();
    const g = new THREE.BufferGeometry();
    g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const box = p.box ?? [60, 34, 60];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: p.size },
        uFall: { value: p.fall },
        uSway: { value: p.sway },
        uPixel: { value: 800 },
        uBox: { value: new THREE.Vector3(...box) },
        uCam: { value: new THREE.Vector3() },
        uColor: { value: new THREE.Color(p.color) },
        uOpacity: { value: p.opacity },
      },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.name = 'art:snowfall';
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  /** 0..1 fraction of flakes drawn (quality). */
  setDensity(f: number) {
    this.points.geometry.setDrawRange(0, Math.max(0, Math.floor(this.base * f)));
  }

  update(dt: number, camera: THREE.Camera, viewportHeight: number) {
    const u = this.mat.uniforms;
    u.uTime.value += dt;
    u.uCam.value.copy(camera.position);
    const pc = camera as THREE.PerspectiveCamera;
    const fov = pc.isPerspectiveCamera ? pc.fov : 50;
    u.uPixel.value = viewportHeight / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
  }

  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
