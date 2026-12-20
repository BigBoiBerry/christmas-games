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

test('tight front camera keeps the leading pack close enough to read faces', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'rail', rail: [new Vector3(), new Vector3(0, 0, -200)], offset: new Vector3(0, 6.5, -11.5), fov: 52, window: 8, minZoom: 0.8 });
  const pack = Array.from({ length: 8 }, (_, i) => ({ id: String(i), position: new Vector3((i % 4) * 1.6 - 2.4, 0, -40 - (i >> 2) * 2) }));
  for (let frame = 0; frame < 240; frame++) camera.update(1 / 60, pack);
  const focus = new Vector3();
  assert(camera.shadowFocus(focus));
  assert(camera.camera.position.distanceTo(focus) < 15, 'pack of 8 within 3 m should be framed from < 15 m');
  for (const p of pack) assert(camera.isVisible(p.position, 0.93));
});

test('a runner far behind does not zoom the camera out from the leaders', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'rail', rail: [new Vector3(), new Vector3(0, 0, -200)], offset: new Vector3(0, 6.5, -11.5), fov: 52, window: 8, minZoom: 0.8 });
  const lead = [0, 1, 2].map(i => ({ id: `l${i}`, position: new Vector3(i - 1, 0, -60) }));
  const pack = [...lead, { id: 'far', position: new Vector3(0, 0, -47) }]; // 13 m behind: inside respawn range, outside the fit window
  for (let frame = 0; frame < 300; frame++) camera.update(1 / 60, pack);
  const focus = new Vector3();
  camera.shadowFocus(focus);
  assert(camera.camera.position.distanceTo(focus) < 15);
  assert(camera.camera.position.distanceTo(focus) < 15, 'zoom is set by the leaders, not the straggler');
});

test('spotlight sits behind the winner, close, and resume returns to the rail', () => {
  const camera = frontCamera();
  const winner = { id: 'w', position: new Vector3(0, 3, -50) };
  camera.update(1 / 60, [winner]);
  camera.spotlight(winner);
  for (let frame = 0; frame < 240; frame++) camera.update(1 / 60, [winner]);
  assert.equal(camera.mode, 'spotlight');
  const d = camera.camera.position.distanceTo(winner.position);
  assert(d > 3 && d < 7, `close-up distance ${d}`);
  assert(camera.camera.position.z > winner.position.z, 'camera is behind the winner (course runs toward -Z)');
  assert(camera.isVisible(winner.position.clone().setY(4.5), 0.8));
  camera.resume();
  assert.equal(camera.mode, 'rail');
});
