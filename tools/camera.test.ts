import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { CameraDirector } from '../host/src/engine/camera';

function frontCamera() {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'rail', rail: [new Vector3(), new Vector3(0, 0, -100)], offset: new Vector3(0, 9, -12) });
  return camera;
}

test('front rail frames a spread pack with room for the next jump and screen-relative input', () => {
  const camera = frontCamera();
  const pack = Array.from({ length: 12 }, (_, i) => ({
    id: String(i), position: new Vector3(i % 2 ? -6 : 6, 0, -i - 10),
  }));
  for (let frame = 0; frame < 180; frame++) {
    for (const p of pack) p.position.z -= 7 / 60;
    camera.update(1 / 60, pack);
    for (const p of pack) {
      assert(camera.isVisible(p.position, 0.93));
      assert(camera.isVisible(p.position.clone().setY(2), 0.93));
    }
    assert(camera.isVisible(pack.at(-1)!.position.clone().add(new Vector3(0, 0, -3)), 1));
    assert(camera.right.x < -0.99 && camera.forward.z > 0.99);
  }
});

test('only a sustained trailing runner is sent back to the pack', () => {
  const camera = frontCamera();
  const leader = { id: 'leader', position: new Vector3(0, 0, -35) };
  const last = { id: 'last', position: new Vector3() };
  const pack = [leader, last];
  camera.update(1 / 60, pack);
  assert.deepEqual(camera.stragglers(1.5, pack), []);
  last.position.copy(leader.position);
  assert.deepEqual(camera.stragglers(1, pack), []);
  last.position.z = 0;
  assert.deepEqual(camera.stragglers(1.5, pack), []);
  assert.deepEqual(camera.stragglers(0.6, pack), [last]);
});
