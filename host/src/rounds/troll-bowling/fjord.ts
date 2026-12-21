import * as THREE from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { WATER_Y } from './arena';
import type { ModelKit } from './models';

// Grimstad harbour at Christmas: white Sørlandet houses up the shore, red sea sheds (sjøbuer) at the
// waterline, a rowboat and a little sailboat moored by the dock (Terje Vigen's brygge).
const props = [
  ['white-house', 6.9, -0.12, 14.6, 0.46, 3.03],
  ['white-house', -10.3, 0.0, 16.0, 0.4, 3.12],
  ['white-house', 13.4, 0.1, 16.4, 0.38, 2.9],
  ['boathouse', -6.4, -0.2, 13.0, 0.55, 3.3],
  ['boathouse', 10.1, -0.2, 12.9, 0.5, 2.95],
  ['rowboat', 7.65, WATER_Y - 0.06, 3.38, 0.95, 0.63],
  ['sailboat', -11.2, WATER_Y - 0.21, 8.6, 0.6, 0.35],
  ['lantern', 5.77, 0.45, -4.09, 0.9, 0.1],
  ['lantern', -5.78, 0.45, 6.24, 0.9, 0.3],
  ['flag-garland', 3.65, 1.31, 12.18, 0.74, 0],
  ['julenek', 8.55, -0.24, 12.91, 0.61, 3.18],
] as const satisfies ReadonlyArray<readonly [PropName, number, number, number, number, number]>;

export const fjordProps = [...new Set(props.map(([name]) => name))];

function water(ctx: RoundContext) {
  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        p = world.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      varying vec2 p;
      uniform float clock;
      void main() {
        float phase = p.y * 5.1 + 1.3 * sin(p.x * 0.78 + p.y * 0.18) + 0.8 * sin(p.x * 1.78 - p.y * 1.1) - clock * 1.45;
        float broad = sin(p.y * 0.8 + p.x * 0.6 - clock * 0.5) * sin(p.x * 1.55 - p.y * 0.54 + clock * 0.3);
        float ripple = smoothstep(0.8, 1.0, sin(phase)) * smoothstep(-0.1, 0.65, broad);
        float band = smoothstep(0.1, 0.76, cos(p.y * 0.18 + p.x * 0.09));
        vec3 color = mix(vec3(0.026,0.09,0.131), vec3(0.043,0.136,0.189), band);
        color += ripple * vec3(0.023,0.043,0.049);
        vec2 pier = abs(p - vec2(0.0, 1.0)) - vec2(6.0, 5.75);
        float underPier = max(pier.x, pier.y);
        color *= mix(0.64, 1.0, smoothstep(-0.05, 1.4, underPier));
        float shore = 11.42 + sin(p.x * 0.42) * 0.74 + sin(p.x * 1.16) * 0.22;
        float foam = 1.0 - smoothstep(0.0, 0.24, abs(p.y - shore - sin(phase) * 0.11));
        color = mix(color, vec3(0.16,0.27,0.32), foam * 0.42);
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(192, 192), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = WATER_Y;
  ctx.root.add(mesh);
  return material;
}

function addShore(ctx: RoundContext, kit: ModelKit, material: THREE.Material) {
  const land = kit.parts(material);
  const coastPositions: number[] = [];
  const coastColors: number[] = [];
  const coastIndices: number[] = [];
  // Smooth pink-grey granite (svaberg) at the waterline, snow above.
  const bands = [
    [-0.37, -1.49, '#5a5250'],
    [0.44, -0.52, '#8a7d78'],
    [1.15, -0.20, '#b3a49c'],
    [2.55, -0.14, '#d6e0e7'],
    [4.6, 0.01, '#b4c9dc'],
    [6.7, 0.18, '#a2bbc9'],
    [8.1, 1.48, '#8ca9bc'],
    [10.4, 2.86, '#9aafc1'],
    [13.0, 4.28, '#a7bccc'],
    [30.0, 7.3, '#b9c8d5'],
  ] as const;
  const tint = new THREE.Color();
  for (let i = 0; i <= 42; i++) {
    const x = (i - 21) * 1.35;
    const shore = 11.42 + Math.sin(x * 0.42) * 0.74 + Math.sin(x * 1.16) * 0.22;
    for (const [j, [depth, y, color]] of bands.entries()) {
      const rise = j < 3 ? 0.12 : j < 6 ? 0.35 : 0.74 + j * 0.063;
      // rounded hills up the back instead of a jagged crest
      const wave = j < 6 ? Math.sin(i * 2.91 + j * 0.8) : 0.6 * Math.sin(i * 0.42 + j * 0.9) + 0.4 * Math.sin(i * 0.17 + 1.3);
      coastPositions.push(x, y + wave * rise, shore + depth + Math.sin(i * 0.73 + j) * 0.2);
      tint.set(color).multiplyScalar(0.91 + 0.12 * Math.sin(i * 17.2 + j));
      tint.toArray(coastColors, coastColors.length);
      if (i === 0 || j === 0) continue;
      const right = i * bands.length + j;
      const left = right - bands.length;
      coastIndices.push(left - 1, left, right - 1, left, right, right - 1);
    }
  }
  const coastGeometry = new THREE.BufferGeometry();
  coastGeometry.setAttribute('position', new THREE.Float32BufferAttribute(coastPositions, 3));
  coastGeometry.setAttribute('color', new THREE.Float32BufferAttribute(coastColors, 3));
  coastGeometry.setIndex(coastIndices);
  coastGeometry.computeVertexNormals();
  const coast = new THREE.Mesh(coastGeometry, material);
  coast.receiveShadow = true;
  ctx.root.add(coast);

  for (const [x, z, height] of [
    [-14, 14.6, 2.48], [-11.6, 16.2, 1.83], [-9.8, 13.3, 1.88], [-3.86, 16.6, 2.17], [0.42, 14.5, 1.73],
    [10.6, 15.4, 2.3], [14.5, 14.2, 1.9], [12.4, 16.9, 2.45], [16.8, 16.4, 2.9], [17.9, 13.5, 1.84],
  ]) {
    land.add('box', '#575849', x, height * 0.36, z, height * 0.064, height * 0.69, height * 0.063);
    for (let i = 0; i < 4; i++) {
      const crown = height * (0.24 - i * 0.039);
      const y = height * (0.36 + i * 0.15);
      land.add('round', '#405f61', x, y, z, crown, height * 0.18, crown * 0.91);
      land.add('round', i % 2 ? '#c2d5de' : '#afc6d1', x - 0.035, y + height * 0.055, z, crown * 0.88, height * 0.137, crown * 0.81);
    }
  }
  const shoreline = land.mesh();
  shoreline.receiveShadow = true;
  ctx.root.add(shoreline);

  const poles = kit.parts(material);
  for (const x of [2.2, 5.1]) {
    poles.add('box', '#695144', x, 0.52, 12.18, 0.095, 1.68, 0.102);
    poles.add('small', '#deb076', x, 1.34, 12.18, 0.082, 0.078, 0.084);
  }
  ctx.root.add(poles.mesh());
}

export async function addFjord(ctx: RoundContext, kit: ModelKit, material: THREE.Material) {
  addShore(ctx, kit, material);
  const surface = water(ctx);
  await Promise.all(fjordProps.map(async (name) => {
    const transforms = props.filter(([prop]) => prop === name).map(([, x, y, z, scale, yaw]) =>
      new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, y, z));
    const group = await ctx.art.propInstanced(name, transforms);
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry = object.geometry.clone();
      object.castShadow = false;
    });
    ctx.root.add(group);
  }));
  return surface;
}
