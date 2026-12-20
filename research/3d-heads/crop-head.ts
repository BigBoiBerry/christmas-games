import type { Document, Primitive } from '@gltf-transform/core';
import { Box3, Vector3 } from 'three';

type Triangle = [number, number, number];

function visitTriangles(primitive: Primitive, visit: (triangle: Triangle) => void) {
  const indices = primitive.getIndices()?.getArray();
  const count = indices?.length ?? primitive.getAttribute('POSITION')!.getCount();
  for (let offset = 0; offset < count; offset += 3) {
    visit(indices
      ? [indices[offset], indices[offset + 1], indices[offset + 2]]
      : [offset, offset + 1, offset + 2]);
  }
}

function intersectEdge(positions: Float32Array, a: number, b: number, height: number) {
  const startY = positions[3 * a + 1];
  return (height - startY) / (positions[3 * b + 1] - startY);
}

function section(primitives: Primitive[], height: number) {
  const bounds = new Box3();
  const point = new Vector3();
  for (const primitive of primitives) {
    const positions = primitive.getAttribute('POSITION')!.getArray() as Float32Array;
    visitTriangles(primitive, (triangle) => {
      for (let edge = 0; edge < 3; edge++) {
        const a = triangle[edge];
        const b = triangle[(edge + 1) % 3];
        if ((positions[3 * a + 1] >= height) === (positions[3 * b + 1] >= height)) continue;
        const t = intersectEdge(positions, a, b, height);
        const x = positions[3 * a] + t * (positions[3 * b] - positions[3 * a]);
        const z = positions[3 * a + 2] + t * (positions[3 * b + 2] - positions[3 * a + 2]);
        bounds.expandByPoint(point.set(x, height, z));
      }
    });
  }
  return bounds;
}

export function findCrop(primitives: Primitive[], bounds: Box3, crop: number | 'auto') {
  const height = bounds.max.y - bounds.min.y;
  const slice = (fraction: number) => section(primitives, bounds.min.y + fraction * height);
  if (crop !== 'auto') {
    const plane = crop > 0 ? slice(crop) : null;
    if (plane?.isEmpty()) throw new Error('Crop misses the mesh. Pick a cut through the neck.');
    return { fraction: crop, center: plane?.getCenter(new Vector3()) };
  }

  // A likely neck is narrower than the shoulder band below and the head above.
  const slices = Array.from({ length: 18 }, (_, index) => slice((index + 1) * 0.04));
  const widths = slices.map((box) => box.getSize(new Vector3()).x);
  let best = 0;
  let bestScore = 1.25;
  for (let index = 3; index <= 11; index++) {
    const width = widths[index];
    const below = Math.min(widths[index - 2], widths[index - 3]);
    const above = Math.min(widths[index + 3], widths[index + 4]);
    const score = Math.min(below, above) / width;
    if (width < 0.08 * height || score <= bestScore) continue;
    best = index;
    bestScore = score;
  }
  return best
    ? { fraction: (best + 1) * 0.04, center: slices[best].getCenter(new Vector3()) }
    : { fraction: 0, center: undefined };
}

/** Clip triangles against a horizontal plane while retaining vertex normals, UVs and colors. */
export function clipPrimitive(document: Document, primitive: Primitive, cutY: number) {
  const position = primitive.getAttribute('POSITION')!;
  const positions = position.getArray() as Float32Array;
  const attributes = primitive.listSemantics().map((semantic) => {
    const accessor = primitive.getAttribute(semantic)!;
    return { semantic, accessor, stride: accessor.getElementSize(), values: [] as number[] };
  });
  const vertices = new Map<number | string, number>();
  const indices: number[] = [];

  function vertex(a: number, b = a, t = 0) {
    const key = a === b ? a : `${Math.min(a, b)}:${Math.max(a, b)}`;
    const previous = vertices.get(key);
    if (previous !== undefined) return previous;

    const index = vertices.size;
    vertices.set(key, index);
    for (const { accessor, semantic, stride, values } of attributes) {
      const source = accessor.getArray()!;
      const offset = values.length;
      for (let channel = 0; channel < stride; channel++) {
        const start = source[a * stride + channel];
        const end = source[b * stride + channel];
        values.push(start + t * (end - start));
      }
      if (a === b) continue;
      if (semantic === 'POSITION') values[offset + 1] = cutY;
      if (semantic === 'NORMAL' || semantic === 'TANGENT') {
        const length = Math.hypot(values[offset], values[offset + 1], values[offset + 2]);
        if (length > 0) {
          for (let axis = 0; axis < 3; axis++) values[offset + axis] /= length;
        }
        if (semantic === 'TANGENT') values[offset + 3] = values[offset + 3] >= 0 ? 1 : -1;
      }
    }
    return index;
  }

  visitTriangles(primitive, (triangle) => {
    const poly: number[] = [];
    for (let edge = 0; edge < 3; edge++) {
      const a = triangle[edge];
      const b = triangle[(edge + 1) % 3];
      const aY = positions[3 * a + 1];
      const bY = positions[3 * b + 1];
      if (aY >= cutY) poly.push(vertex(a));
      if ((aY < cutY && bY > cutY) || (aY > cutY && bY < cutY)) {
        poly.push(vertex(a, b, intersectEdge(positions, a, b, cutY)));
      }
    }
    for (let index = 1; index < poly.length - 1; index++) {
      indices.push(poly[0], poly[index], poly[index + 1]);
    }
  });

  if (!indices.length) {
    primitive.dispose();
    return;
  }
  const buffer = position.getBuffer();
  for (const { semantic, accessor, values } of attributes) {
    primitive.setAttribute(semantic, document.createAccessor()
      .setType(accessor.getType()).setBuffer(buffer).setArray(new Float32Array(values)));
  }
  primitive.setIndices(document.createAccessor().setType('SCALAR').setBuffer(buffer)
    .setArray(vertices.size > 65_535 ? Uint32Array.from(indices) : Uint16Array.from(indices)));
}
