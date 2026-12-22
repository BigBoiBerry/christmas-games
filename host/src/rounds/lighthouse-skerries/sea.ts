// Cold winter sea: dark green-grey swell with ripples, foam around every standing skerry, churning
// foam where one sinks, pale shoals where they lie under water, the lighthouse beam's light pool
// and the white crest of a swell. One draw call.
import * as THREE from 'three';
import { WATER_Y } from './layout';

export const MAX_ROCKS = 8;

export function makeSea(lighthouse: { x: number; z: number; r: number }) {
  const rocks = Array.from({ length: MAX_ROCKS }, () => new THREE.Vector4(0, 0, 0, -9));
  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uBeam: { value: new THREE.Vector4(0, 0, 3, 0) },
      uSwell: { value: new THREE.Vector4(0, 1, 0, 0) },
      uLighthouse: { value: new THREE.Vector3(lighthouse.x, lighthouse.z, lighthouse.r) },
      uShake: { value: new Array(MAX_ROCKS).fill(0) },
    },
  ]);
  (uniforms as Record<string, THREE.IUniform>).uRocks = { value: rocks };
  const material = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vP;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vP = world.xz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      varying vec2 vP;
      uniform float uTime;
      uniform vec4 uRocks[${MAX_ROCKS}];
      uniform vec4 uBeam;
      uniform vec4 uSwell;
      uniform vec3 uLighthouse;
      uniform float uShake[${MAX_ROCKS}];

      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
      }

      void main() {
        vec2 p = vP;
        float t = uTime;
        // Long swell bands + chop.
        float swell = sin(p.y * 0.42 + p.x * 0.11 - t * 0.9) * 0.5 + 0.5;
        float chopPhase = p.y * 3.1 + 1.4 * sin(p.x * 0.63 + p.y * 0.21) + 0.9 * sin(p.x * 1.41 - p.y * 0.9) - t * 1.6;
        float broad = vnoise(p * 0.18 + vec2(t * 0.05, -t * 0.03));
        float chop = smoothstep(0.82, 1.0, sin(chopPhase)) * smoothstep(0.25, 0.8, broad);
        vec3 deep = vec3(0.030, 0.085, 0.105);
        vec3 mid = vec3(0.055, 0.135, 0.150);
        vec3 color = mix(deep, mid, swell * 0.7 + broad * 0.3);
        color += chop * vec3(0.06, 0.09, 0.10);

        float foam = 0.0;
        float shoal = 0.0;
        // Nearest rock only needs the foam noise: find the closest rock edge first (cheap), then
        // evaluate the noise once per pixel instead of once per rock.
        float bestEdge = 1e5;
        int best = -1;
        for (int i = 0; i < ${MAX_ROCKS}; i++) {
          vec4 r = uRocks[i];
          if (r.z <= 0.0) continue;
          float e = length(p - r.xy) - r.z;
          if (e < bestEdge) { bestEdge = e; best = i; }
        }
        if (best >= 0 && bestEdge < 2.2) {
          vec4 r = uRocks[best];
          float d = bestEdge + r.z;
          float top = r.w;
          float n = 0.65 * vnoise(p * 2.3 + t * 0.6) + 0.35 * vnoise(p * 5.1 - t * 0.9);
          if (top > 0.15) {
            // Standing: foam collar where the rock meets the sea; churning while doomed.
            float sh = uShake[best];
            float edge = r.z + 0.5 + 0.12 * sin(t * 1.7 + float(best)) + sh * 0.25;
            float band = 1.0 - smoothstep(0.0, 0.55 + 0.25 * n + sh * 0.45, abs(d - edge) + 0.15 * n);
            float amt = 0.55 + 0.45 * n;
            if (sh > 0.0) {
              float n2 = 0.6 * vnoise(p * 3.0 - t * 3.0) + 0.4 * vnoise(p * 6.5 + t * 2.0);
              amt = mix(amt, 0.45 + 0.55 * n2, sh);
            }
            foam = band * amt;
          } else if (top > -2.4) {
            // Sinking / just under: churning foam disc.
            float k = 1.0 - clamp(-top / 2.4, 0.0, 1.0);
            float disc = 1.0 - smoothstep(r.z * 0.6, r.z + 1.0, d);
            foam = disc * k * (0.35 + 0.65 * smoothstep(0.35, 0.75, n));
          }
          if (top < 0.0) {
            // Pale shoal of the drowned rock.
            float k = 1.0 - clamp(-top / 3.6, 0.0, 1.0);
            shoal = (1.0 - smoothstep(r.z - 0.4, r.z + 0.8, d)) * (0.35 + 0.65 * k);
          }
        }
        // Lighthouse rock collar.
        {
          float d = abs(length(p - uLighthouse.xy) - uLighthouse.z - 0.8);
          if (d < 1.5) {
            float n = vnoise(p * 1.7 + t * 0.4);
            float band = 1.0 - smoothstep(0.0, 0.9 + 0.4 * n, d);
            foam = max(foam, band * 0.6 * n);
          }
        }
        color = mix(color, vec3(0.09, 0.23, 0.24), shoal * 0.75);

        // Swell crest: a moving foam line across the whole field.
        if (uSwell.z > 0.0) {
          float dx = (p.x - uSwell.x) * uSwell.y;
          float n = vnoise(vec2(p.y * 0.9, t * 2.0));
          // x*x, not pow(x, 2.0): pow of a negative base is undefined in GLSL (NaN → black bloom boxes).
          float cq = (dx + 0.3 * n) / 0.55;
          float bq = (dx + 2.0) / 1.6;
          float crest = exp(-cq * cq);
          float back = exp(-bq * bq) * 0.4;
          color += vec3(0.10, 0.16, 0.18) * back * uSwell.z;
          foam = max(foam, crest * uSwell.z * (0.6 + 0.4 * n));
        }

        color = mix(color, vec3(0.80, 0.88, 0.92), clamp(foam, 0.0, 1.0) * 0.85);

        // Beam light pool.
        if (uBeam.w > 0.0) {
          float d = length(p - uBeam.xy) / uBeam.z;
          color += vec3(1.0, 0.86, 0.55) * exp(-d * d * 2.2) * uBeam.w * 0.55;
        }

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(240, 240, 1, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = WATER_Y;
  mesh.receiveShadow = false;
  return { mesh, material, rocks };
}
