import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Line3, Vector3 } from 'three';
import { CameraDirector } from '../host/src/engine/camera';
import { slopeCamera } from '../host/src/rounds/snowball-slope';
import { at, stretch } from '../host/src/rounds/snowball-slope/mountain';
import { climbView, courseRail, RAIL_LIFT, summitPath } from '../host/src/rounds/star-on-top/course';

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

test('chase scroll uses playing time, clamps rail samples, and never rewinds', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'chase', rail: [new Vector3(), new Vector3(3, 4, 0), new Vector3(3, 4, -50)],
    chase: { speed: t => t < 5 ? 4 : -1 } });
  const chase = camera.chase!;
  assert.equal(chase.catchLine, -8);
  chase.advance(3, 3, 20);
  assert.equal(chase.progress, 0);
  chase.advance(1, 4, 0);
  assert.equal(chase.progress, 4);
  assert.deepEqual(chase.railPoint(-1), new Vector3());
  const target = new Vector3();
  assert.equal(chase.railPoint(10, target), target);
  assert.deepEqual(target, new Vector3(3, 4, -5));
  assert.deepEqual(chase.railPoint(60), new Vector3(3, 4, -50));
  chase.advance(1, 5, 27);
  chase.advance(1, 6, 0);
  assert.equal(camera.focusS, 18);
  assert.equal(chase.catchLine, 10);
  camera.spotlight({ id: 'w', position: target });
  camera.resume();
  assert.equal(camera.mode, 'chase');
  camera.setRound({ mode: 'arena' });
  assert.equal(camera.chase, null);
});

test('rear chase frames live runners and the next obstacle through grace and a running start', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'chase', rail: [new Vector3(0, 0.9, 0), new Vector3(0, 0.9, -150)], chase: { speed: () => 5 } });
  const chase = camera.chase!;
  const pack = Array.from({ length: 8 }, (_, i) => ({ id: String(i), position: new Vector3(i - 3.5, 0, 0) }));
  for (let frame = 1; frame <= 600; frame++) {
    const t = frame / 60;
    const leader = 7 * t;
    chase.advance(1 / 60, t, leader);
    for (const [i, p] of pack.entries()) p.position.z = -Math.max(0, leader - i);
    camera.update(1 / 60, pack);
    for (const p of pack) {
      assert(camera.isVisible(p.position, 0.98), 'feet visible at ' + t);
      assert(camera.isVisible(p.position.clone().setY(2), 0.98));
    }
    assert(camera.isVisible(chase.railPoint(leader + 3), 0.98));
    assert(camera.right.x > 0.99 && camera.forward.z < -0.99);
    if (t > 4) {
      const head = pack[0].position.clone().setY(1.45);
      const pixels = head.clone().setX(head.x + 0.7).project(camera.camera).sub(head.project(camera.camera)).x * 960;
      assert(pixels >= 45, 'empty track behind the pack shrank the leader to ' + pixels + ' px');
    }
  }
  assert.deepEqual(camera.stragglers(5, [{ id: 'out', position: new Vector3() }]), []);
});

test('chase spotlight stays ahead of the winner and clear of the wall on a rotated course', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'chase', rail: [new Vector3(), new Vector3(100, 0, 0)], chase: { speed: () => 5 } });
  const winner = { id: 'winner', position: new Vector3(90, 0, 0) };
  camera.spotlight(winner);
  camera.update(1 / 60, []);
  assert(camera.camera.position.x > winner.position.x);
  assert(camera.isVisible(winner.position.clone().setY(1.5), 0.8));
});

test('arena reframes a distant runner without shrinking the main group and respects zoom limits', () => {
  const camera = new CameraDirector(16 / 9);
  const offset = new Vector3(0, 5.6, 12.8);
  const pack = [-5, -2, 2, 5, 0].map((x, i) => ({ id: String(i), position: new Vector3(x, 0, i === 4 ? -12 : 5) }));
  for (const [minZoom, maxZoom] of [[0.55, 2.3], [1.8, 2.1]]) {
    camera.setRound({ mode: 'arena', offset, fov: 44, minZoom, maxZoom });
    camera.update(1 / 60, pack);
    const focus = new Vector3();
    camera.shadowFocus(focus);
    const zoom = camera.camera.position.distanceTo(focus) / offset.length();
    assert(zoom >= minZoom - 1e-6 && zoom <= maxZoom + 1e-6);
    for (const p of pack) {
      assert(camera.isVisible(p.position, 0.96));
      assert(camera.isVisible(p.position.clone().setY(2), 0.96));
      const head = p.position.clone().setY(1.45);
      const pixels = head.clone().setX(head.x + 0.7).project(camera.camera).sub(head.project(camera.camera)).x * 960;
      if (p.position.z > 0) assert(pixels >= 45);
    }
  }
});

test('fixed survival shot keeps the front rim and back row readable', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'fixed', position: new Vector3(0, 18, 22), lookAt: new Vector3(), fov: 38 });
  camera.update(1 / 60, []);
  assert(camera.isVisible(new Vector3(9, 0, 9), 1));
  const back = new Vector3(0.7, 1.45, -4.2).project(camera.camera);
  assert(back.x * 960 >= 45);
});

test('downhill chase keeps the avalanche stripe below the runners at maximum separation', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound(slopeCamera());
  const chase = camera.chase!;
  for (let i = 0; i < 300; i++) {
    const lead = 40 + i * 7 / 60;
    chase.advance(1 / 60, 6 + i / 60, lead);
    const front = chase.catchLine / stretch - 5;
    const runner = at(0, front + 18 / stretch);
    camera.update(1 / 60, [{ id: 'lead', position: runner }]);
    const stripe = at(0, front, 0.1).project(camera.camera);
    assert(stripe.y > -0.93 && stripe.y < -0.65, 'stripe at ' + stripe.y);
    const head = runner.clone().setY(runner.y + 1.45);
    assert(head.setX(0.7).project(camera.camera).x * 960 >= 49);
  }
});

test('summit rail stays behind the runner through the turn, a retry and the star', () => {
  const camera = new CameraDirector(16 / 9);
  const summit = summitPath();
  camera.setRound({ mode: 'chase', ...climbView, rail: courseRail(summit), chase: { speed: () => 4 } });
  const chase = camera.chase!;
  const end = chase.rail.total;
  assert(chase.railPoint(end).setY(0).length() < 0.01);
  const runner = { id: 'solo', position: new Vector3(), progress: end - 32 };
  function move(s: number) {
    runner.progress = s;
    chase.railPoint(s, runner.position).y -= RAIL_LIFT;
    chase.advance(1 / 60, 45, s);
    camera.update(1 / 60, [runner]);
    assert(camera.isVisible(runner.position, 0.95), 'feet at ' + s);
    assert(camera.isVisible(runner.position.clone().add(new Vector3(0, 1.9, 0)), 0.95));
    const tangent = chase.railPoint(s + 1).sub(chase.railPoint(s - 1)).setY(0).normalize();
    assert(camera.forward.dot(tangent) > 0, 'course reversed at ' + s);
  }
  for (let s = end - 32; s < end - 2; s += 0.1) move(s);
  const retry = chase.rail.project(summit[1]).s;
  for (let i = 0; i < 45; i++) move(retry);
  const start = camera.camera.position.clone();
  for (let s = retry; s < end; s += 0.1) move(s);
  assert(camera.camera.position.distanceTo(start) > 1, 'camera locked on the island');
});

test('cutting the inside of the ornament turn does not lock progress on the launch ramp', () => {
  const camera = new CameraDirector(16 / 9);
  const summit = summitPath();
  camera.setRound({ mode: 'chase', ...climbView, rail: courseRail(summit), chase: { speed: () => 4 } });
  const chase = camera.chase!;
  const inside = summit[0].clone().lerp(summit[1], 0.5).add(new Vector3(2, 0, -1));
  let progress = chase.rail.total - 13;
  for (let frame = 0; frame < 15; frame++) progress = chase.track(inside, progress);
  assert(Math.abs(progress - chase.rail.project(inside).s) < 0.01);
});

test('a spread pack has sightlines past the trunk on the upper turns', () => {
  const camera = new CameraDirector(16 / 9);
  camera.setRound({ mode: 'chase', ...climbView, rail: courseRail(summitPath()), chase: { speed: () => 4 } });
  const chase = camera.chase!;
  const origin = new Vector3();
  for (let s = 200; s < 260; s += 0.1) {
    const pack = Array.from({ length: 12 }, (_, i) => {
      const progress = s + i * 18 / 11;
      const position = chase.railPoint(progress);
      position.y -= RAIL_LIFT;
      return { id: String(i), progress, position };
    });
    camera.update(1 / 60, pack);
    for (const p of pack) {
      assert(camera.isVisible(p.position, 1));
      const sightline = new Line3(camera.camera.position.clone().setY(0), p.position.clone().setY(0));
      assert(sightline.closestPointToPoint(origin, true, new Vector3()).length() > 2.1, 'trunk at ' + s);
    }
  }
});
