import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { BotBrain, type BotEnv } from '../host/src/player/bot';
import type { PlayerController } from '../host/src/player/controller';

test('a nearby floe suppresses the random hop but not a necessary step up', () => {
  const p = { active: true, grounded: true, position: new Vector3(), velocity: new Vector3(3, 0, 0) } as PlayerController;
  function jump(x: number, y: number) {
    const bot = new BotBrain(() => 0); // force the random hop roll
    bot.think(p, {
      controlEnabled: true, players: [p], time: 1,
      camRight: new Vector3(1, 0, 0), camForward: new Vector3(0, 0, -1),
      instance: { botTarget: () => new Vector3(x, y, 0) },
      physics: { grabbables: [], world: { castRay: () => ({ timeOfImpact: 0.6 }) } },
    } as unknown as BotEnv, 1 / 60);
    return bot.read().jump;
  }
  assert.equal(jump(1.5, 0), false);
  assert.equal(jump(1.5, 1), true);
  assert.equal(jump(3, 0), true);
});
