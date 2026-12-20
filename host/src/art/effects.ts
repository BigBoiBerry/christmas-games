// Pooled particle effects: snow/dust puffs, confetti bursts, magic sparkles.
// At most 3 draw calls (only while something is alive). All CPU-simulated, fixed pools.
import * as THREE from 'three';

const pointsVert = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aSpin;
attribute vec3 aColor;
uniform float uPixel;
varying float vAlpha;
varying vec3 vColor;
varying float vSpin;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uPixel / max(-mv.z, 0.1), 0.0, 256.0);
  vAlpha = aAlpha;
  vColor = aColor;
  vSpin = aSpin;
}`;

const puffFrag = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.0, d);
  a = a * a * vAlpha;
  if (a < 0.01) discard;
  // fake lighting: brighter on top
  vec3 col = vColor * (0.85 + 0.3 * (0.5 - gl_PointCoord.y));
  gl_FragColor = vec4(col, a);
}`;

const sparkleFrag = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
varying float vSpin;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float cs = cos(vSpin), sn = sin(vSpin);
  c = mat2(cs, -sn, sn, cs) * c;
  float d = length(c);
  float cross = max(smoothstep(0.06, 0.0, abs(c.x)) * smoothstep(0.5, 0.0, abs(c.y)), smoothstep(0.06, 0.0, abs(c.y)) * smoothstep(0.5, 0.0, abs(c.x)));
  float core = smoothstep(0.18, 0.0, d);
  float a = (cross + core) * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor * a, a);
}`;

interface P {
  life: number;
  max: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  size0: number;
  size1: number;
  color: THREE.Color;
  spin: number;
  spinV: number;
  drag: number;
  grav: number;
}

class PointPool {
  readonly points: THREE.Points;
  private ps: P[] = [];
  private next = 0;
  private alive = 0;
  private pos: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private spin: Float32Array;
  private color: Float32Array;
  private mat: THREE.ShaderMaterial;

  constructor(
    private n: number,
    frag: string,
    additive: boolean,
    private fade: 'puff' | 'sparkle',
  ) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.color = new Float32Array(n * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSpin', new THREE.BufferAttribute(this.spin, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: pointsVert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uPixel: { value: 1000 } },
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 20;
    this.points.onBeforeRender = (renderer, _s, camera) => {
      const pc = camera as THREE.PerspectiveCamera;
      const h = renderer.getDrawingBufferSize(_tmp2).y;
      this.mat.uniforms.uPixel.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(pc.fov ?? 50) / 2));
    };
    for (let i = 0; i < n; i++)
      this.ps.push({ life: 0, max: 1, pos: new THREE.Vector3(), vel: new THREE.Vector3(), size0: 0, size1: 0, color: new THREE.Color(), spin: 0, spinV: 0, drag: 0, grav: 0 });
  }

  spawn(init: (p: P) => void) {
    const p = this.ps[this.next];
    this.next = (this.next + 1) % this.n;
    p.spin = 0;
    p.spinV = 0;
    p.drag = 2;
    p.grav = 0;
    init(p);
    p.life = p.max;
    this.points.visible = true;
  }

  update(dt: number) {
    if (!this.points.visible) return;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      const p = this.ps[i];
      if (p.life <= 0) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      p.life -= dt;
      alive++;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.grav * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.spin += p.spinV * dt;
      const t = 1 - Math.max(0, p.life) / p.max; // 0 → 1
      this.pos[i * 3] = p.pos.x;
      this.pos[i * 3 + 1] = p.pos.y;
      this.pos[i * 3 + 2] = p.pos.z;
      const e = 1 - (1 - t) * (1 - t);
      this.size[i] = p.size0 + (p.size1 - p.size0) * e;
      this.alpha[i] = this.fade === 'puff' ? (1 - t) * (1 - t) * Math.min(1, t * 12) * 0.9 : Math.sin(Math.PI * Math.min(1, t * 1.15)) * (0.75 + 0.25 * Math.sin(p.spin * 3));
      this.spin[i] = p.spin;
      this.color[i * 3] = p.color.r;
      this.color[i * 3 + 1] = p.color.g;
      this.color[i * 3 + 2] = p.color.b;
    }
    this.alive = alive;
    const g = this.points.geometry;
    for (const k of ['position', 'aSize', 'aAlpha', 'aSpin', 'aColor']) (g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
    if (alive === 0) this.points.visible = false;
  }

  get count() {
    return this.alive;
  }

  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
const _tmp2 = new THREE.Vector2();

const CONFETTI_COLORS = ['#ff3b4f', '#ffd23f', '#3fd17a', '#3fa2ff', '#ff7ad9', '#ffffff', '#ff9a3f'];

class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private ps: { life: number; pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; phase: number }[] = [];
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3(1, 1, 1);

  constructor(private n: number) {
    const geo = new THREE.PlaneGeometry(0.09, 0.15);
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: '#222222' });
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.count = n;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.mesh.setColorAt(i, c.set(CONFETTI_COLORS[i % CONFETTI_COLORS.length]));
      this.mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
      this.ps.push({ life: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: new THREE.Vector3(), phase: 0 });
    }
  }

  burst(at: THREE.Vector3, count = 90) {
    for (let k = 0; k < count; k++) {
      const p = this.ps[this.next];
      this.next = (this.next + 1) % this.n;
      const a = Math.random() * Math.PI * 2;
      const up = 5 + Math.random() * 6;
      const out = 1.5 + Math.random() * 3.5;
      p.pos.copy(at);
      p.vel.set(Math.cos(a) * out, up, Math.sin(a) * out);
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.spin.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      p.phase = Math.random() * 10;
      p.life = 3 + Math.random() * 1.5;
    }
    this.mesh.visible = true;
  }

  update(dt: number) {
    if (!this.mesh.visible) return;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      const p = this.ps[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        continue;
      }
      alive++;
      // paper: strong drag, flutter sideways while falling
      p.vel.y -= 9 * dt;
      const drag = p.vel.y < 0 ? 3.2 : 1.2;
      p.vel.multiplyScalar(Math.exp(-drag * dt));
      p.phase += dt * 5;
      p.pos.x += (p.vel.x + Math.sin(p.phase) * 0.6) * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += (p.vel.z + Math.cos(p.phase * 0.8) * 0.6) * dt;
      p.rot.x += p.spin.x * dt;
      p.rot.y += p.spin.y * dt;
      p.rot.z += p.spin.z * dt;
      const sc = Math.min(1, p.life * 2);
      this.s.setScalar(sc);
      this.m.compose(p.pos, this.q.setFromEuler(p.rot), this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (alive === 0) this.mesh.visible = false;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export class Effects {
  private puffs = new PointPool(384, puffFrag, false, 'puff');
  private sparkles = new PointPool(256, sparkleFrag, true, 'sparkle');
  private confettiFx = new Confetti(600);
  private scale = 1;

  setQuality(q: 'low' | 'medium' | 'high') {
    this.scale = q === 'low' ? 0.5 : q === 'medium' ? 0.8 : 1;
  }

  private attach(scene: THREE.Scene, o: THREE.Object3D) {
    if (o.parent !== scene) scene.add(o);
  }

  puff(scene: THREE.Scene, at: THREE.Vector3, opts?: { color?: THREE.ColorRepresentation; size?: number }) {
    this.attach(scene, this.puffs.points);
    const size = opts?.size ?? 1;
    const col = new THREE.Color(opts?.color ?? '#f4f8ff');
    const n = Math.max(4, Math.round(12 * this.scale * Math.min(2, size)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      this.puffs.spawn((p) => {
        p.pos.copy(at).add(_v.set(Math.cos(a) * 0.15 * size, 0.08, Math.sin(a) * 0.15 * size));
        p.vel.set(Math.cos(a) * (2.2 + Math.random()) * size, (0.6 + Math.random() * 1.2) * size, Math.sin(a) * (2.2 + Math.random()) * size);
        p.size0 = 0.25 * size;
        p.size1 = (0.75 + Math.random() * 0.35) * size;
        p.color.copy(col).multiplyScalar(0.92 + Math.random() * 0.12);
        p.max = 0.55 + Math.random() * 0.35;
        p.drag = 4.5;
        p.grav = 0.6;
      });
    }
  }

  confetti(scene: THREE.Scene, at: THREE.Vector3) {
    this.attach(scene, this.confettiFx.mesh);
    this.confettiFx.burst(at, Math.round(110 * this.scale));
    this.sparkle(scene, at);
  }

  sparkle(scene: THREE.Scene, at: THREE.Vector3) {
    this.attach(scene, this.sparkles.points);
    const n = Math.round(18 * this.scale) + 4;
    for (let i = 0; i < n; i++) {
      this.sparkles.spawn((p) => {
        const dir = _v.set(Math.random() - 0.5, Math.random() * 0.8 + 0.1, Math.random() - 0.5).normalize();
        p.pos.copy(at).addScaledVector(dir, 0.2);
        p.vel.copy(dir).multiplyScalar(2 + Math.random() * 2.5);
        p.size0 = 0.35 + Math.random() * 0.25;
        p.size1 = 0.05;
        const warm = Math.random() < 0.7;
        p.color.set(warm ? '#ffd98a' : '#bfe6ff').multiplyScalar(2.6);
        p.max = 0.6 + Math.random() * 0.6;
        p.drag = 3;
        p.grav = -1.2;
        p.spin = Math.random() * 3;
        p.spinV = (Math.random() - 0.5) * 6;
      });
    }
  }

  /** Compile the effect programs against `scene`'s lights so the first burst doesn't hitch. */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const tmp = new THREE.Scene();
    const objs = [this.puffs.points, this.sparkles.points, this.confettiFx.mesh];
    const state = objs.map((o) => ({ o, parent: o.parent, visible: o.visible }));
    for (const o of objs) {
      tmp.add(o);
      o.visible = true;
    }
    // compile into an HDR target like the post-FX scene pass does (programs differ per target)
    const prevTarget = renderer.getRenderTarget();
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    try {
      renderer.setRenderTarget(rt);
      renderer.compile(tmp, new THREE.PerspectiveCamera(), scene);
    } catch {
      /* best effort */
    } finally {
      renderer.setRenderTarget(prevTarget);
      rt.dispose();
    }
    for (const { o, parent, visible } of state) {
      o.visible = visible;
      if (parent) parent.add(o);
      else tmp.remove(o);
    }
  }

  update(dt: number) {
    const d = Math.min(dt, 0.1);
    this.puffs.update(d);
    this.sparkles.update(d);
    this.confettiFx.update(d);
  }

  dispose() {
    this.puffs.dispose();
    this.sparkles.dispose();
    this.confettiFx.dispose();
  }
}
const _v = new THREE.Vector3();
