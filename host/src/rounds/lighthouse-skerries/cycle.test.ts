// npx tsx --test host/src/rounds/lighthouse-skerries/cycle.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JUMPABLE_GAP, MAX_HOPS_3_FROM, SignalSchedule } from './cycle';
import { countdownFor, gap, SKERRIES, spawnSpots, SUNK, TIME_LIMIT, TOP } from './layout';

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('layout: rocks never touch, every rock is one jump from a neighbour, field is connected', () => {
  for (let i = 0; i < SKERRIES.length; i++) {
    let nearest = Infinity;
    for (let j = 0; j < SKERRIES.length; j++) {
      if (i === j) continue;
      const g = gap(SKERRIES[i], SKERRIES[j]);
      assert.ok(g >= 1.2, `rocks ${i},${j} too close (${g.toFixed(2)} m)`);
      nearest = Math.min(nearest, g);
    }
    assert.ok(nearest <= JUMPABLE_GAP, `rock ${i} is isolated (${nearest.toFixed(2)} m)`);
  }
  const s = new SignalSchedule(() => 0.5);
  const seen = new Set([0]);
  const stack = [0];
  while (stack.length) for (const j of s.neighbours(stack.pop()!)) if (!seen.has(j)) { seen.add(j); stack.push(j); }
  assert.equal(seen.size, SKERRIES.length);
});

test('spawns: distinct spots on rock tops for up to 12 players', () => {
  const spots = spawnSpots(12);
  for (let i = 0; i < spots.length; i++) {
    const onRock = SKERRIES.some((r) => Math.hypot(spots[i].x - r.x, spots[i].z - r.z) < r.r - 0.5);
    assert.ok(onRock, `spawn ${i} not on a rock`);
    for (let j = 0; j < i; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 0.9, `spawns ${i},${j} overlap`);
  }
});

test('schedule: fair, escalating cycles for 90 s across many seeds', () => {
  assert.equal(countdownFor(0), 6);
  assert.ok(countdownFor(12) === 3);
  for (let seed = 1; seed <= 200; seed++) {
    const s = new SignalSchedule(mulberry(seed));
    s.begin(0);
    let lastSafe = -1;
    let lastIndex = -1;
    let fakes = 0;
    let swells = 0;
    let twoHops = 0;
    const dt = 1 / 60;
    for (let t = 0; t <= TIME_LIMIT; t += dt) {
      const ev = s.step(t, { x: 0, z: 0 });
      const c = s.cycle!;
      if (ev.includes('signal')) {
        assert.ok(c.up[c.safe], 'safe rock must be standing');
        assert.notEqual(c.safe, lastSafe, 'safe rock never repeats');
        if (lastSafe >= 0) {
          assert.ok(c.up[lastSafe], 'previous safe rock stays up (everyone is on it)');
          // reachable from the previous safe rock across standing rocks
          const seen = new Set([lastSafe]);
          const stack = [lastSafe];
          while (stack.length) for (const j of s.neighbours(stack.pop()!, c.up)) if (!seen.has(j)) { seen.add(j); stack.push(j); }
          assert.ok(seen.has(c.safe), `seed ${seed}: safe rock unreachable`);
          const h = s.hops(lastSafe, c.up)[c.safe];
          assert.ok(h >= 1 && h <= (c.countdown >= MAX_HOPS_3_FROM ? 3 : 2), `seed ${seed}: ${h} hops`);
          if (h === 2) twoHops++;
        }
        if (c.fake >= 0) fakes++;
        // The beam goes straight to the safe rock and stays there (no fake-outs).
        const settled = s.beam(c.settle)!;
        assert.equal(settled.to, c.safe);
        assert.equal(settled.k, 1);
        for (let k = 0; k <= 10; k++) {
          const b = s.beam(c.start + (k / 10) * (c.settle - c.start))!;
          assert.equal(b.to, c.safe, 'beam only ever heads for the safe rock');
        }
        assert.ok(c.index === lastIndex + 1);
        lastIndex = c.index;
      }
      if (ev.includes('swell')) swells++;
      if (ev.includes('rise')) lastSafe = c.safe;
      if (c.safe >= 0) {
        assert.equal(s.level(c.safe, t).y, TOP, 'safe rock never moves');
        if (t > c.down + 0.01 && t < c.rise) {
          c.up.forEach((u, i) => {
            if (i !== c.safe) assert.equal(s.level(i, t).y, SUNK, `rock ${i} should be down`);
          });
        }
      }
    }
    assert.ok(lastIndex >= 7 && lastIndex <= 11, `seed ${seed}: ${lastIndex + 1} cycles in 90 s`);
    assert.equal(fakes, 0, 'no fake-outs');
    void twoHops;
    assert.ok(swells <= 8);
  }
});
