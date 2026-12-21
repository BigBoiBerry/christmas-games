import * as THREE from 'three';
import type { PropName } from '../../art/types';
import type { RoundContext } from '../types';
import { WATER_Y } from './arena';
import type { ModelKit } from './models';

const props = [
  ['red-cabin', 6.65, -0.19, 14, 0.57, 3.03],
  ['red-cabin', -6.65, -0.12, 14.3, 0.49, 3.36],
  ['red-cabin', -9.8, -0.06, 15.35, 0.37, 3.12],
  ['rowboat', 7.65, WATER_Y - 0.06, 3.38, 0.95, 0.63],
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
  const bands = [
    [-0.37, -1.49, '#506375'],
    [0.44, -0.52, '#667987'],
    [1.15, -0.20, '#c5d4df'],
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
      coastPositions.push(x, y + Math.sin(i * 2.91 + j * 0.8) * rise, shore + depth + Math.sin(i * 0.73 + j) * 0.2);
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

type SceneProp = typeof props[number][0];

function fallback(kit: ModelKit, material: THREE.Material, name: SceneProp) {
  const model = kit.parts(material);
  switch (name) {
    case 'red-cabin':
      model.add('box', '#9b3f39', 0, 1.50, 0, 3.52, 2.67, 2.91);
      for (const side of [-1, 1]) {
        model.add('box', '#4d4d58', side * 0.98, 3.03, 0, 2.34, 0.17, 3.25, 0, 0, -side * 0.58);
        model.add('box', '#dce5eb', side * 0.98, 3.145, 0, 2.32, 0.17, 3.28, 0, 0, -side * 0.58);
        model.add('box', '#ddd8c1', side * 1.66, 1.51, 1.47, 0.13, 2.64, 0.1);
        model.add('box', '#d9cdb7', side * 1.01, 1.56, 1.465, 0.81, 0.77, 0.093);
        model.add('box', '#e9a663', side * 1.01, 1.56, 1.527, 0.65, 0.59, 0.064);
        model.add('box', '#f5dbad', side * 1.01, 1.56, 1.565, 0.072, 0.63, 0.054);
        model.add('box', '#7b3a34', side * 1.29, -0.08, 0.94, 0.3, 0.57, 0.34);
        for (let i = 0; i < 7; i++) {
          model.add('box', '#ab4f42', side * (0.27 + i * 0.21), 1.38, 1.461, 0.046, 2.24, 0.034);
        }
      }
      model.add('box', '#793b35', 0, 2.94, 1.37, 1.08, 1.08, 0.18, 0, 0, Math.PI / 4);
      model.add('box', '#d9c6ad', 0, 0.91, 1.54, 0.73, 1.46, 0.08);
      model.add('box', '#5f4943', 0, 0.85, 1.6, 0.59, 1.36, 0.04);
      model.add('box', '#906056', 0, 0.295, 1.68, 0.97, 0.16, 0.34);
      model.add('box', '#dedbd4', 0, 2.62, 1.5, 3.48, 0.1, 0.16);
      break;
    case 'rowboat':
      model.add('round', '#894e3e', 0, 0.23, 0, 0.63, 0.35, 1.66);
      model.add('round', '#d5aa78', 0, 0.45, 0, 0.575, 0.13, 1.53);
      model.add('round', '#63463b', 0, 0.522, 0, 0.48, 0.066, 1.34);
      for (const z of [-0.71, 0, 0.73]) model.add('box', '#b38962', 0, 0.59, z, 0.91 - Math.abs(z) * 0.3, 0.077, 0.25);
      model.add('box', '#c0a27c', 0.24, 0.62, 0.54, 0.047, 0.048, 1.4, 0, -0.24);
      model.add('box', '#a97f5d', 0.09, 0.629, 1.25, 0.19, 0.069, 0.39, 0, -0.24);
      break;
    case 'lantern':
      model.add('box', '#514348', 0, 0.043, 0, 0.27, 0.086, 0.27);
      model.add('box', '#514348', 0, 0.385, 0, 0.30, 0.068, 0.3);
      model.add('round', '#ffc165', 0, 0.22, 0, 0.128, 0.17, 0.124);
      for (const x of [-0.12, 0.12]) {
        for (const z of [-0.12, 0.12]) model.add('box', '#5e4b42', x, 0.23, z, 0.028, 0.3, 0.028);
      }
      break;
    case 'flag-garland':
      for (let i = 0; i < 7; i++) {
        const x = -1.8 + i * 0.6;
        const y = x * x * 0.071 - 0.33;
        model.add('box', '#b5313f', x, y, 0, 0.38, 0.279, 0.024);
        model.add('box', '#e6e0da', x, y, -0.018, 0.38, 0.055, 0.023);
        model.add('box', '#e6e0da', x + 0.063, y, -0.018, 0.055, 0.279, 0.023);
        model.add('box', '#364867', x, y, -0.034, 0.38, 0.024, 0.018);
        model.add('box', '#364867', x + 0.063, y, -0.034, 0.025, 0.279, 0.018);
        if (i < 6) {
          const slope = Math.atan((2 * x + 0.6) * 0.071);
          model.add('box', '#9b826b', x + 0.3, y + 0.139 + Math.tan(slope) * 0.3, 0, 0.61, 0.025, 0.025, 0, 0, slope);
        }
      }
      break;
    case 'julenek':
      model.add('box', '#725441', 0, 0.91, 0, 0.11, 1.82, 0.11);
      for (let i = 0; i < 12; i++) {
        const a = i * 2.39996;
        const x = Math.cos(a);
        const z = Math.sin(a);
        model.add('small', i % 3 ? '#d3aa63' : '#e2bf78', x * 0.16, 1.56 + i % 4 * 0.08, z * 0.16, 0.052, 0.59, 0.058, z * 0.35, 0, -x * 0.35);
      }
      model.add('round', '#b33b42', 0, 1.4, 0, 0.188, 0.077, 0.184);
      break;
  }
  return model.mesh();
}

export async function addFjord(ctx: RoundContext, kit: ModelKit, material: THREE.Material) {
  addShore(ctx, kit, material);
  const surface = water(ctx);
  await Promise.all(props.map(async ([name, x, y, z, scale, yaw]) => {
    let prop = await ctx.art.prop(name).catch(() => undefined);
    // The architect's temporary entries are bare boxes. Use the local models until art ships.
    const child = prop?.children[0];
    if (!prop || (prop.children.length === 1 && child instanceof THREE.Mesh && child.geometry.getAttribute('position').count === 36)) {
      prop = fallback(kit, material, name);
    } else {
      prop.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry = object.geometry.clone();
        object.castShadow = false;
      });
    }
    prop.position.set(x, y, z);
    prop.rotation.y = yaw;
    prop.scale.setScalar(scale);
    ctx.root.add(prop);
  }));
  return surface;
}
