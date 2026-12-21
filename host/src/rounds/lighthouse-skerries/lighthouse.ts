// The lighthouse rock at the back: the keeper's lighthouse (art-kit prop), a signal mast with
// the big hoisted flag (string of Christmas lights down its stays, a wreath, the nisse keeper),
// lanterns, and the sweeping beam with its light pool.
import * as THREE from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { LIGHTHOUSE, WATER_Y } from './layout';
import { rockGeometry } from './rock';
import { flagTexture, MARKINGS } from './symbols';

export const lighthouseProps: PropName[] = ['lighthouse', 'nisse', 'lantern', 'wreath', 'tree-decorated', 'sailboat', 'boathouse'];

const ROCK_TOP = 1.3;
const LH_SCALE = 0.8;
const FLAG_W = 2.7;
const FLAG_H = 1.8;
const FLAG_SEG_X = 14;
const FLAG_SEG_Y = 6;

export interface LighthouseRig {
  beamOrigin: THREE.Vector3;
  /** Point the beam at a world position with an intensity 0..1. */
  aim(target: THREE.Vector3, intensity: number): void;
  /** Hoist (0 = down, 1 = at the top) and which marking the flag shows (−1 = blank). */
  setFlag(hoist: number, marking: number): void;
  update(dt: number, time: number): void;
  dispose(): void;
}

function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uIntensity: { value: 1 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vAlong = -position.y; // 0 at the lamp, 1 at the far end
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlong;
      varying vec3 vN;
      varying vec3 vView;
      uniform float uIntensity;
      uniform float uTime;
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vView)));
        float core = pow(facing, 1.6);
        float fade = (1.0 - smoothstep(0.55, 1.0, vAlong)) * 0.75 + 0.25;
        float flicker = 0.92 + 0.08 * sin(uTime * 9.0 + vAlong * 12.0);
        float a = core * fade * uIntensity * flicker * (0.35 + 0.65 * smoothstep(0.0, 0.08, vAlong));
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.62) * a * 0.55, 1.0);
      }
    `,
  });
}

function poolMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uIntensity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uIntensity;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float a = exp(-d * d * 2.6) * (1.0 - smoothstep(0.85, 1.0, d));
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.55) * a * uIntensity * 0.5, 1.0);
      }
    `,
  });
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,245,210,1)');
  grad.addColorStop(0.25, 'rgba(255,220,150,0.6)');
  grad.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function buildLighthouse(ctx: RoundContext, owned: { dispose(): void }[], disposed: { value: boolean }): Promise<LighthouseRig> {
  const { root, art } = ctx;
  const L = LIGHTHOUSE;
  const base = new THREE.Group();
  base.position.set(L.x, WATER_Y, L.z);
  root.add(base);

  // ---- the rock (scenery only: >10 m of open water keeps players off it) -------------------
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const rockGeo = rockGeometry({ r: L.rockR, top: ROCK_TOP, bottom: -3, seed: 41, snow: 0.7, segments: 44 });
  owned.push(rockMat, rockGeo);
  const rock = new THREE.Mesh(rockGeo, rockMat);
  rock.scale.set(1.25, 1, 0.9);
  rock.receiveShadow = true;
  base.add(rock);

  // ---- props --------------------------------------------------------------------------------
  const place = async (name: PropName, x: number, y: number, z: number, s: number, yaw = 0) => {
    try {
      const o = await art.prop(name);
      if (disposed.value) return null;
      o.position.set(x, y, z);
      o.scale.multiplyScalar(s);
      o.rotation.y = yaw;
      base.add(o);
      return o;
    } catch {
      return null;
    }
  };
  // Lighthouse faces the camera (+Z).
  const tower = await place('lighthouse', 0, ROCK_TOP - 0.1, -1.5, LH_SCALE, 0);
  const beamOrigin = new THREE.Vector3(L.x, WATER_Y + ROCK_TOP + 20 * LH_SCALE - 1.6, L.z - 1.5);
  if (tower) {
    tower.updateWorldMatrix(true, true);
    const marker = tower.getObjectByName('beam-origin');
    const ud = tower.userData.beamOrigin as number[] | undefined;
    if (marker) marker.getWorldPosition(beamOrigin);
    else if (Array.isArray(ud) && ud.length === 3) tower.localToWorld(beamOrigin.fromArray(ud));
    else {
      const box = new THREE.Box3().setFromObject(tower);
      beamOrigin.set((box.min.x + box.max.x) / 2, box.max.y - Math.max(1.2, (box.max.y - box.min.y) * 0.07), (box.min.z + box.max.z) / 2);
    }
  }
  // Mast in front-right of the lighthouse, flag facing the camera.
  const mastX = 5.6;
  const mastZ = 4.9;
  const mastH = 4.5;
  void place('nisse', mastX + 1.4, ROCK_TOP, mastZ + 0.3, 1.7, -0.3);
  void place('tree-decorated', -6.8, ROCK_TOP - 0.05, 1.6, 1.25, 0);
  void place('boathouse', -9.4, ROCK_TOP - 0.3, -2.4, 0.9, 0.5);
  void place('sailboat', 11.2, WATER_Y - 0.15, 3.4, 1.4, -0.9);
  void place('wreath', mastX, ROCK_TOP + 1.5, mastZ + 0.2, 0.8, 0);
  const lanterns: [number, number][] = [[-4.6, 4.9], [-1.6, 5.4], [1.6, 5.4], [3.6, 5.3], [-7.6, 3.0]];
  try {
    const mats = lanterns.map(([x, z]) => new THREE.Matrix4().compose(new THREE.Vector3(x, ROCK_TOP - 0.05, z), new THREE.Quaternion(), new THREE.Vector3(1.8, 1.8, 1.8)));
    const lan = await art.propInstanced('lantern', mats);
    if (!disposed.value) base.add(lan);
  } catch { /* optional */ }

  // ---- mast, yard, stays with Christmas lights ---------------------------------------------
  const mastMat = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.6 });
  owned.push(mastMat);
  const mastGeo = new THREE.CylinderGeometry(0.09, 0.16, mastH, 8).translate(0, mastH / 2, 0);
  const knobGeo = new THREE.SphereGeometry(0.22, 12, 8).translate(0, mastH + 0.15, 0);
  owned.push(mastGeo, knobGeo);
  const mast = new THREE.Mesh(mastGeo, mastMat);
  mast.position.set(mastX, ROCK_TOP, mastZ);
  mast.castShadow = true;
  base.add(mast);
  const knob = new THREE.Mesh(knobGeo, art.material('gold'));
  mast.add(knob);

  // Christmas lights spiralling down two stays from the mast top to the rock.
  const bulbs = 46;
  const bulbGeo = new THREE.SphereGeometry(0.11, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  owned.push(bulbGeo, bulbMat);
  const lights = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbs);
  const palette = ['#ff5a4a', '#ffd25a', '#5aff8a', '#5ab4ff', '#ff8af0'].map((c) => new THREE.Color(c).multiplyScalar(2.2));
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < bulbs; i++) {
    const side = i % 2 ? 1 : -1;
    const k = Math.floor(i / 2) / (bulbs / 2 - 1);
    const y = mastH * (1 - k) + 0.1;
    const x = side * (k * 2.0);
    const z = -k * 0.4 + Math.sin(k * Math.PI) * 0.25;
    const sag = Math.sin(k * Math.PI) * 0.6;
    m4.makeTranslation(mastX + x, ROCK_TOP + y - sag, mastZ + z);
    lights.setMatrixAt(i, m4);
    lights.setColorAt(i, palette[i % palette.length]);
  }
  lights.frustumCulled = false;
  base.add(lights);

  // ---- the flag ------------------------------------------------------------------------------
  const flagTextures = MARKINGS.map((m) => flagTexture(m, 384, 260));
  owned.push(...flagTextures);
  const flagMat = new THREE.MeshStandardMaterial({
    map: flagTextures[0], side: THREE.DoubleSide, roughness: 0.85, emissive: '#ffffff', emissiveMap: flagTextures[0], emissiveIntensity: 0.55,
  });
  const flagGeo = new THREE.PlaneGeometry(FLAG_W, FLAG_H, FLAG_SEG_X, FLAG_SEG_Y).translate(-FLAG_W / 2 - 0.12, -FLAG_H / 2, 0);
  owned.push(flagMat, flagGeo);
  const flagRest = Float32Array.from(flagGeo.attributes.position.array as Float32Array);
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.visible = false;
  flag.castShadow = false;
  // The cloth flies off the mast toward the lighthouse (camera-left), front face to the camera.
  mast.add(flag);
  let hoist = 0;
  let shown = -1;

  // ---- beam ----------------------------------------------------------------------------------
  const beamGeo = new THREE.CylinderGeometry(0.35, 2.6, 1, 24, 1, true).translate(0, -0.5, 0);
  const beamMat = beamMaterial();
  owned.push(beamGeo, beamMat);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.frustumCulled = false;
  beam.renderOrder = 5;
  root.add(beam);
  const poolGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const poolMat = poolMaterial();
  owned.push(poolGeo, poolMat);
  const pool = new THREE.Mesh(poolGeo, poolMat);
  pool.renderOrder = 4;
  pool.frustumCulled = false;
  root.add(pool);
  const glowTex = glowTexture();
  const glowMat = new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, color: new THREE.Color(2.2, 2.0, 1.6) });
  owned.push(glowTex, glowMat);
  const glow = new THREE.Sprite(glowMat);
  glow.position.copy(beamOrigin);
  glow.scale.setScalar(5);
  root.add(glow);

  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const down = new THREE.Vector3(0, -1, 0);

  return {
    beamOrigin,
    aim(target, intensity) {
      dir.subVectors(target, beamOrigin);
      const len = dir.length();
      dir.divideScalar(len);
      q.setFromUnitVectors(down, dir);
      beam.quaternion.copy(q);
      beam.position.copy(beamOrigin);
      beam.scale.set(1, len, 1);
      beamMat.uniforms.uIntensity.value = intensity;
      beam.visible = intensity > 0.01;
      pool.position.set(target.x, target.y + 0.08, target.z);
      pool.scale.setScalar(6.2);
      poolMat.uniforms.uIntensity.value = intensity;
      pool.visible = beam.visible;
      void up;
    },
    setFlag(h, marking) {
      hoist = h;
      if (marking !== shown && marking >= 0) {
        shown = marking;
        flagMat.map = flagTextures[marking];
        flagMat.emissiveMap = flagTextures[marking];
        flagMat.needsUpdate = true;
      }
      flag.visible = h > 0.02 && marking >= 0;
      flag.position.y = 1.0 + (mastH - 1.05) * h;
    },
    update(_dt, time) {
      beamMat.uniforms.uTime.value = time;
      glow.material.opacity = 0.85 + 0.15 * Math.sin(time * 3.1);
      if (flag.visible) {
        // Cheap cloth flutter: travelling wave that grows away from the mast.
        const pos = flagGeo.attributes.position as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        for (let i = 0; i < pos.count; i++) {
          const x = -flagRest[i * 3] - 0.12;
          const y = flagRest[i * 3 + 1];
          const k = x / FLAG_W;
          arr[i * 3 + 2] = Math.sin(x * 2.1 - time * 6.5 + y * 0.6) * 0.22 * k + Math.sin(x * 4.3 - time * 9.1) * 0.05 * k;
          arr[i * 3 + 1] = y - k * k * 0.18 * (1 - hoist * 0.5);
        }
        pos.needsUpdate = true;
      }
      void time;
    },
    dispose() {
      beam.removeFromParent();
      pool.removeFromParent();
      glow.removeFromParent();
    },
  };
}
