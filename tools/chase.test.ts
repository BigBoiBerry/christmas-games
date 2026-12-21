import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { Scene, Vector3 } from 'three';
import { CameraDirector } from '../host/src/engine/camera';
import { RoundRuntime, type RuntimeServices } from '../host/src/engine/runtime';
import { PlayerController } from '../host/src/player/controller';
import { computeResults, finalWinner } from '../host/src/show/results';
import { applyAwards, newStanding, pointsFormat } from '../host/src/show/format';
import { NetInput } from '../host/src/player/input';

await RAPIER.init();
const noop = () => {};
const at = (s: number, x = 0, y = 0.02) => new Vector3(x, y, -s);

async function load(kind: 'race' | 'final', count = 4) {
  const players = Array.from({ length: count }, (_, i) => new PlayerController({
    id: String(i), name: String(i), color: '#ddd', colorIndex: i, avatar: { status: 'none' }, connected: true,
  }, new NetInput(), false));
  const statuses: string[] = [];
  const rt = new RoundRuntime({
    id: 'chase-test', title: '', kind, tagline: '', howTo: '', environment: 'snowy-day', timeLimitSec: 10,
    raceQualifyCount: () => 1,
    create(ctx) {
      ctx.physics.addStatic(RAPIER.ColliderDesc.cuboid(10, 1, 60), { position: at(50, 0, -1) });
      return {
        killY: -4, fixedUpdate: noop, dispose: noop,
        getSpawnPoints: n => Array.from({ length: n }, (_, i) => ({ position: at(1, i), yaw: 0 })),
        camera: { mode: 'chase', rail: [at(0), at(100)], chase: { speed: () => 5, graceSec: 0, catchDistance: 6, maxLead: 8 } },
      };
    },
  }, players, {
    scene: new Scene(), camera: new CameraDirector(16 / 9), seed: 1,
    art: { applyEnvironment: () => null, effects: { sparkle: noop, puff: noop } }, audio: { play: noop },
    announce: noop, floatText: noop, feed: noop, haptic: noop,
    statusChanged: (p: PlayerController) => statuses.push(p.id + '/' + p.status),
  } as unknown as RuntimeServices);
  await rt.load();
  rt.fixedStep(1 / 60);
  assert.equal(rt.chase!.progress, 0);
  rt.startPlaying();
  return { rt, players, statuses };
}

for (const kind of ['race', 'final'] as const) test(kind + ' catches current positions and checks the actual checkpoint before respawning', async t => {
  const { rt, players: [leader, caught, safe, stale], statuses } = await load(kind);
  t.after(() => rt.dispose());
  leader.teleport(at(20));
  caught.teleport(at(12, 1));
  safe.teleport(at(10, 2));
  stale.teleport(at(10, 3));
  rt.fixedStep(1 / 60);
  assert.equal(rt.chase!.catchLine, 6);
  caught.teleport(at(5, 1));
  safe.setCheckpoint(at(8, 2));
  stale.setCheckpoint(at(7.9, 3));
  safe.teleport(at(12, 2, -5));
  stale.teleport(at(12, 3, -5));
  leader.teleport(at(19));
  // Keep the line exactly at six for the boundary check.
  rt.instance!.camera.chase!.speed = () => 0;
  rt.fixedStep(1 / 60);
  assert.deepEqual(statuses, ['1/eliminated', '3/eliminated']);
  assert(!caught.body.isEnabled());
  assert.deepEqual(rt.framed(), [leader, safe]);
  assert.equal(safe.progress, 8);
  assert.equal(safe.falls, 1);
  rt.finish(leader);
  rt.fixedStep(1 / 60);
  assert.equal(rt.phase, 'playing');
  rt.finish(safe);
  rt.fixedStep(1 / 60);
  assert.equal(rt.endReason, 'done');
});

test('unattended chase scrolls without renders, ends on the last catch and stops', async t => {
  const { rt } = await load('race', 1);
  t.after(() => rt.dispose());
  for (let i = 0; i < 120; i++) rt.fixedStep(1 / 60);
  assert.equal(rt.endReason, 'done');
  assert.equal(rt.elimOrder.length, 1);
  assert(Math.abs(rt.elapsed - 1.4) < 0.02);
  assert(Math.abs(rt.chase!.progress - 5 * rt.elapsed) < 1e-6);
});

const final = { index: 1, total: 1, isFinal: true };
test('finish order beats distance and score, then runners, then last caught first', async t => {
  const { rt, players: [a, b, c, d, e, f] } = await load('final', 6);
  t.after(() => rt.dispose());
  rt.eliminate(d);
  rt.finish(b);
  rt.finish(a);
  rt.eliminate(c);
  rt.addScore(d, 100);
  rt.addScore(e, 50);
  f.teleport(at(8, 5));
  rt.fixedStep(1 / 60);
  rt.endRound();
  const result = computeResults(rt, final);
  assert.deepEqual(result.placements.map(p => p.playerId), [b, a, f, e, c, d].map(p => p.id));
  assert.deepEqual(result.placements.map(p => p.outcome), ['finished', 'finished', 'dnf', 'dnf', 'eliminated', 'eliminated']);
  assert.equal(pointsFormat.crown(result), b.id);
  assert.equal(finalWinner(rt), b);
});

for (const timeout of [false, true]) test('last caught wins a finisherless final ' + (timeout ? 'at timeout' : 'after a wipeout'), async t => {
  const { rt, players: [a, b, c] } = await load('final', 3);
  t.after(() => rt.dispose());
  rt.eliminate(b);
  if (!timeout) rt.eliminate(c);
  rt.eliminate(a);
  if (timeout) rt.def.timeLimitSec = 0.01;
  rt.fixedStep(1 / 60);
  assert.equal(rt.endReason, timeout ? 'time' : 'done');
  const result = computeResults(rt, final);
  assert.equal(result.placements[0].playerId, timeout ? c.id : a.id);
  assert.equal(finalWinner(rt), a);
  const standings = new Map(rt.players.map(p => [p.id, newStanding(p.id)]));
  const awards = applyAwards(pointsFormat, standings, result);
  assert.equal(standings.get(a.id)?.crown, true);
  assert.equal(standings.get(a.id)?.wins, 1);
  assert.equal(awards.get(a.id)?.note, undefined); // no crown bonus (user decision)
});

test('a single sweep catches the furthest behind first, leaving anyone on the line in play', async t => {
  const { rt, players: [leader, ahead, behind, onLine] } = await load('race');
  t.after(() => rt.dispose());
  leader.teleport(at(20));
  ahead.teleport(at(5, 1));
  behind.teleport(at(2, 2));
  onLine.teleport(at(6, 3));
  rt.fixedStep(1 / 60);
  assert.deepEqual(rt.elimOrder.map(p => p.id), [behind.id, ahead.id]);
  assert.equal(onLine.status, 'playing');
});

test('airborne runners keep their own turn of a spiral in both directions', () => {
  const camera = new CameraDirector(16 / 9);
  const rail = Array.from({ length: 97 }, (_, i) => {
    const a = i * Math.PI / 16;
    return new Vector3(5 * Math.cos(a), i / 8, -5 * Math.sin(a));
  });
  camera.setRound({ mode: 'chase', rail, chase: { speed: () => 4 } });
  const chase = camera.chase!;
  const middle = chase.rail.cum[48];
  for (const turn of [16, 80]) {
    const airborne = rail[turn];
    assert(Math.abs(chase.rail.project(airborne).s - middle) > 30);
    let progress = middle;
    for (let i = 0; i < 60; i++) progress = chase.track(airborne, progress);
    assert(Math.abs(progress - middle) < 1);
    assert(Math.abs(chase.track(rail[48], progress) - middle) < 1e-6);
  }
  assert.equal(chase.track(rail[50], middle), middle + 1);
  assert.equal(chase.track(rail[46], middle), middle - 0.6);
});
