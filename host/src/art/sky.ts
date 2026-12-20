// Gradient sky dome: sun/moon disc + glow, procedural stars, aurora curtains, soft cloud bands.
// One draw call; follows the camera. Also used (in a tiny scene) to bake the PMREM env map.
import * as THREE from 'three';

export interface SkyParams {
  zenith: THREE.ColorRepresentation;
  mid?: THREE.ColorRepresentation; // colour at ~20° elevation (defaults to a mix)
  horizon: THREE.ColorRepresentation;
  ground: THREE.ColorRepresentation;
  glow: THREE.ColorRepresentation; // sun/moon halo colour
  glowStrength: number;
  disc: THREE.ColorRepresentation;
  discStrength: number; // HDR, >1 blooms
  discSize: number; // radians
  moon?: boolean;
  stars?: number; // 0..1
  aurora?: number; // 0..1
  clouds?: number; // 0..1
  cloudColor?: THREE.ColorRepresentation;
}

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // on the far plane
}`;

const frag = /* glsl */ `
varying vec3 vDir;
uniform vec3 uZenith, uMid, uHorizon, uGround, uGlow, uDisc, uCloudColor;
uniform float uGlowStrength, uDiscStrength, uDiscSize, uMoon, uStars, uAurora, uClouds, uTime;
uniform vec3 uSunDir;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p) { return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.3) * 0.15; }

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col;
  if (h > 0.0) {
    float t1 = smoothstep(0.0, 0.28, h);
    float t2 = smoothstep(0.15, 0.95, h);
    col = mix(mix(uHorizon, uMid, t1), uZenith, t2);
  } else {
    col = mix(uHorizon, uGround, smoothstep(0.0, 0.12, -h));
  }
  float sd = dot(d, uSunDir);
  // halo
  float g = max(sd, 0.0);
  col += uGlow * (pow(g, 6.0) * 0.55 + pow(g, 40.0) * 0.6) * uGlowStrength;
  // horizon brightening toward the sun
  col += uGlow * pow(g, 2.0) * (1.0 - smoothstep(0.0, 0.35, abs(h))) * 0.35 * uGlowStrength;

  // stars
  if (uStars > 0.0 && h > 0.0) {
    vec3 sp = d * 160.0;
    vec3 cell = floor(sp);
    float r = h31(cell);
    vec3 c = cell + 0.5 + (vec3(h31(cell + 1.3), h31(cell + 2.7), h31(cell + 4.1)) - 0.5) * 0.6;
    float dist = length(sp - c);
    float star = smoothstep(0.16, 0.0, dist) * step(1.0 - 0.09 * uStars, r);
    float tw = 0.65 + 0.35 * sin(uTime * (1.5 + r * 4.0) + r * 40.0);
    float big = step(0.985, h31(cell + 9.0));
    col += vec3(0.85, 0.9, 1.0) * star * tw * (1.2 + big * 3.0) * smoothstep(0.02, 0.25, h) * uStars;
  }

  // aurora: wavy ribbons seen on stacked layers, with vertical ray streaks
  if (uAurora > 0.0 && h > 0.0) {
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      float fi = float(i);
      vec2 q = d.xz / (h + 0.18) * (1.0 + fi * 0.035);
      float wave = q.y * 1.1 + sin(q.x * 0.55 + uTime * 0.06) * 0.9 + (fbm2(q * 0.45 + vec2(uTime * 0.02, 0.0)) - 0.5) * 1.6 - 1.4;
      float ribbon = exp(-abs(wave) * 5.5);
      float rays = 0.55 + 0.45 * vn(vec2(q.x * 9.0 + q.y * 2.0, fi * 0.5 + uTime * 0.15));
      vec3 ac = mix(vec3(0.1, 1.0, 0.55), vec3(0.6, 0.25, 1.0), smoothstep(2.0, 9.0, fi));
      acc += ac * ribbon * rays * (1.0 - fi / 11.0) * 0.14;
    }
    float aMask = smoothstep(0.02, 0.2, h) * (1.0 - smoothstep(0.6, 0.95, h));
    col += acc * aMask * uAurora;
  }

  // cloud bands (soft, near the horizon)
  if (uClouds > 0.0 && h > 0.0) {
    vec2 cp = d.xz / (h + 0.12) * 1.6;
    float n = fbm2(cp + vec2(uTime * 0.01, 0.0));
    float c = smoothstep(0.5, 0.78, n) * smoothstep(0.0, 0.08, h) * (1.0 - smoothstep(0.25, 0.6, h));
    vec3 cc = uCloudColor + uGlow * pow(g, 4.0) * 0.6 * uGlowStrength;
    col = mix(col, cc, c * uClouds);
  }

  // sun / moon disc
  float cs = cos(uDiscSize);
  float disc = smoothstep(cs, mix(cs, 1.0, 0.25), sd);
  if (uMoon > 0.5) {
    // moon: craters + a soft shaded limb
    vec3 up = abs(uSunDir.y) < 0.99 ? vec3(0, 1, 0) : vec3(1, 0, 0);
    vec3 tx = normalize(cross(up, uSunDir));
    vec3 ty = cross(uSunDir, tx);
    vec2 mp = vec2(dot(d, tx), dot(d, ty)) / uDiscSize;
    float crat = fbm2(mp * 3.0 + 5.0);
    float shade = 0.75 + 0.25 * smoothstep(-1.0, 0.6, mp.x + mp.y);
    col = mix(col, uDisc * uDiscStrength * (0.75 + 0.25 * crat) * shade, disc);
  } else {
    col += uDisc * disc * uDiscStrength;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly sunDir = new THREE.Vector3(0, 0.3, -1).normalize();

  constructor(p: SkyParams, radius = 500) {
    const c = (x: THREE.ColorRepresentation) => new THREE.Color(x);
    const mid = p.mid !== undefined ? c(p.mid) : c(p.horizon).lerp(c(p.zenith), 0.5);
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uZenith: { value: c(p.zenith) },
        uMid: { value: mid },
        uHorizon: { value: c(p.horizon) },
        uGround: { value: c(p.ground) },
        uGlow: { value: c(p.glow) },
        uDisc: { value: c(p.disc) },
        uCloudColor: { value: c(p.cloudColor ?? '#ffffff') },
        uGlowStrength: { value: p.glowStrength },
        uDiscStrength: { value: p.discStrength },
        uDiscSize: { value: p.discSize },
        uMoon: { value: p.moon ? 1 : 0 },
        uStars: { value: p.stars ?? 0 },
        uAurora: { value: p.aurora ?? 0 },
        uClouds: { value: p.clouds ?? 0 },
        uTime: { value: 0 },
        uSunDir: { value: this.sunDir },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), this.material);
    this.mesh.name = 'art:sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1e6; // after opaques: early-z skips covered pixels
    this.mesh.matrixAutoUpdate = true;
  }

  update(dt: number, camera: THREE.Camera) {
    this.material.uniforms.uTime.value += dt;
    this.mesh.position.copy(camera.position);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
