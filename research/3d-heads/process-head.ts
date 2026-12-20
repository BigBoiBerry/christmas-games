import { createRequire } from 'node:module';
import { getBounds, Logger, NodeIO, Primitive, type Document, type mat4 } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import {
  convertPrimitiveToTriangles, dedup, dequantize, join, prune, simplifyPrimitive, transformMesh, weld,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { Box3, Matrix4, Vector3 } from 'three';
import { clipPrimitive, findCrop } from './crop-head.js';

const maxTriangles = 15_000;
const maxBytes = 2_000_000;
const maxTextureSize = 1024;
const require = createRequire(import.meta.url);
const draco = require('draco3dgltf') as { createDecoderModule(): Promise<unknown> };
const triangleCount = (primitive: Primitive) =>
  (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')!.getCount()) / 3;

function bakeStaticMeshes(document: Document, yaw: number) {
  const root = document.getRoot();
  const source = root.getDefaultScene() ?? root.listScenes()[0];
  if (!source) throw new Error('GLB has no scene');
  const scene = document.createScene('Avatar head');
  root.setDefaultScene(scene);
  const rotation = new Matrix4().makeRotationY((yaw % 360) * Math.PI / 180);
  let droppedRig = false;

  source.traverse((node) => {
    const sourceMesh = node.getMesh();
    if (!sourceMesh) return;
    if (node.getExtension('EXT_mesh_gpu_instancing')) {
      throw new Error('Expand GPU instances to ordinary meshes before processing');
    }
    const mesh = document.createMesh(sourceMesh.getName());
    for (const primitive of sourceMesh.listPrimitives()) {
      const mode = primitive.getMode();
      if (mode !== Primitive.Mode.TRIANGLES && mode !== Primitive.Mode.TRIANGLE_STRIP &&
          mode !== Primitive.Mode.TRIANGLE_FAN) continue;
      const copy = primitive.clone();
      droppedRig ||= Boolean(node.getSkin()) || copy.listTargets().length > 0;
      for (const target of copy.listTargets()) copy.removeTarget(target);
      for (const semantic of copy.listSemantics()) {
        if (semantic.startsWith('JOINTS_') || semantic.startsWith('WEIGHTS_')) copy.setAttribute(semantic, null);
      }
      if (mode !== Primitive.Mode.TRIANGLES) convertPrimitiveToTriangles(copy);
      mesh.addPrimitive(copy);
    }
    if (!mesh.listPrimitives().length) {
      mesh.dispose();
      return;
    }
    const matrix = rotation.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()));
    transformMesh(mesh, matrix.toArray() as mat4);
    scene.addChild(document.createNode(node.getName()).setMesh(mesh));
  });

  if (!scene.listChildren().length) throw new Error('GLB has no triangle meshes');
  for (const oldScene of root.listScenes()) if (oldScene !== scene) oldScene.dispose();
  for (const animation of root.listAnimations()) animation.dispose();
  return { scene, droppedRig };
}

export async function processHead(
  input: Uint8Array,
  options: { crop: 'auto' | number; yaw: number; requireTexture: boolean },
) {
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const logger = new Logger(Logger.Verbosity.ERROR);
  const io = new NodeIO().setLogger(logger).registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco.createDecoderModule(),
    'meshopt.decoder': MeshoptDecoder,
  });
  const document = (await io.readBinary(input)).setLogger(logger);
  const root = document.getRoot();
  for (const extension of ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression']) {
    document.disposeExtension(extension);
  }
  await document.transform(dequantize());
  const { scene, droppedRig } = bakeStaticMeshes(document, options.yaw);
  if (droppedRig) console.error('Using static base geometry. Skinning, morphs and animations were removed.');
  await document.transform(prune(), dedup(), join(), weld());
  const listPrimitives = () => root.listMeshes().flatMap((mesh) => mesh.listPrimitives());

  const sourceBounds = getBounds(scene);
  const bounds = new Box3(new Vector3(...sourceBounds.min), new Vector3(...sourceBounds.max));
  const height = bounds.max.y - bounds.min.y;
  if (!Number.isFinite(height) || height <= 0) throw new Error('GLB has invalid or flat geometry');
  const trianglesBefore = listPrimitives().reduce((sum, primitive) => sum + triangleCount(primitive), 0);
  const cut = findCrop(listPrimitives(), bounds, options.crop);
  if (cut.fraction > 0) {
    const cutY = bounds.min.y + cut.fraction * height;
    for (const primitive of listPrimitives()) clipPrimitive(document, primitive, cutY);
    await document.transform(prune());
  } else if (options.crop === 'auto') {
    console.error('No clear shoulder-to-neck transition detected. Check the silhouette or set --crop.');
  }

  const primitives = listPrimitives();
  for (const error of [0.008, 0.03, 0.12]) {
    const total = primitives.reduce((sum, primitive) => sum + triangleCount(primitive), 0);
    if (total <= maxTriangles) break;
    const ratio = (maxTriangles - primitives.length * 2) / total;
    if (ratio <= 0) break;
    for (const primitive of primitives) {
      if (triangleCount(primitive) <= 2) continue;
      // Keep small disconnected features and the neck edge while attempting gentle reductions.
      const targetRatio = Math.max(ratio, 2 / triangleCount(primitive));
      simplifyPrimitive(primitive, { simplifier: MeshoptSimplifier, ratio: targetRatio, error, lockBorder: error < 0.12 });
    }
  }
  const triangles = listPrimitives().reduce((sum, primitive) => sum + triangleCount(primitive), 0);
  if (triangles < 1 || triangles > maxTriangles) {
    throw new Error(`Mesh has ${triangles} triangles after simplification (limit ${maxTriangles}). Try a lower-poly source.`);
  }

  // Normalize after decimation so the final world-space height and lower edge are exact.
  const { min, max } = getBounds(scene);
  const scale = 1 / (max[1] - min[1]);
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('The resulting head has invalid bounds');
  const pivot = cut.center ?? new Vector3((min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2);
  const head = document.createNode('Neck origin')
    .setTranslation([-pivot.x * scale, -min[1] * scale, -pivot.z * scale])
    .setScale([scale, scale, scale]);
  for (const child of scene.listChildren()) head.addChild(child);
  scene.addChild(head);
  await document.transform(prune(), dedup());

  if (options.requireTexture && !listPrimitives().some((primitive) => primitive.getMaterial()?.getBaseColorTexture())) {
    throw new Error('The generated GLB has no base-color texture');
  }
  const textures = await Promise.all(root.listTextures().map(async (texture) => {
    const image = texture.getImage();
    if (!image) throw new Error('GLB texture is missing its image data');
    const metadata = await sharp(image).metadata();
    return { texture, image, alpha: metadata.hasAlpha };
  }));

  // Re-encode from the originals at each step. Prefer keeping face detail at 1024 px.
  for (const [size, quality] of [[maxTextureSize, 86], [maxTextureSize, 72], [768, 77], [512, 76], [256, 68]]) {
    const useWebP = textures.some(({ alpha }) => alpha);
    document.disposeExtension('KHR_texture_basisu');
    document.disposeExtension('EXT_texture_avif');
    if (useWebP) document.createExtension(EXTTextureWebP).setRequired(true);
    else document.disposeExtension('EXT_texture_webp');
    await Promise.all(textures.map(async ({ texture, image, alpha }) => {
      const raster = sharp(image).resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true });
      const bytes = await (alpha ? raster.webp({ quality }) : raster.jpeg({ quality, chromaSubsampling: '4:4:4' })).toBuffer();
      texture.setImage(bytes).setMimeType(alpha ? 'image/webp' : 'image/jpeg').setURI('');
    }));
    const bytes = await io.writeBinary(document);
    if (bytes.byteLength > maxBytes) continue;

    const checked = await io.readBinary(bytes);
    const outputScene = checked.getRoot().getDefaultScene()!;
    const finalBounds = getBounds(outputScene);
    const finalTextures = checked.getRoot().listTextures();
    const textureSizes = finalTextures.map((texture) => {
      const size = texture.getSize();
      if (!size || Math.max(...size) > maxTextureSize) throw new Error('Output texture exceeds 1024 px');
      return `${size[0]}×${size[1]} ${texture.getMimeType()}`;
    });
    if (Math.abs(finalBounds.min[1]) > 1e-5 || Math.abs(finalBounds.max[1] - 1) > 1e-5) {
      throw new Error('GLB did not round-trip to the required Y bounds [0, 1]');
    }
    return {
      bytes,
      stats: { trianglesBefore, triangles, textures: textureSizes, crop: cut.fraction, yaw: options.yaw, bounds: finalBounds },
    };
  }

  throw new Error('Could not write the GLB within 2 MB at the supported texture settings');
}
