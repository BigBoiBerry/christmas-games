// Blindleia — the final.
//
// The foggy skerry channel between Lillesand and Kristiansand on a winter evening. Between the
// snowy near shore (red sea-shed, lanterns) and the far shore (white house, Christmas tree, the
// crown) floats a grid of identical snowy granite stones. Only ONE hidden route (seeded per
// round) is solid: step on a real stone and it lights up warm for everyone; step on a fake and it
// cracks, sinks and you take a winter swim — back to the start shore (never eliminated). Sunk
// fakes bob back up dark and marked, so everyone learns from every splash. From 45 s the route
// glimmers row by row so the round always ends; hard cap 120 s.
//
// Ranking: finish order; the rest by how far across they got (core progress along the channel).
// First across takes the crown; the others get ~15 s to follow. Camera: fixed, behind the start,
// looking across the whole channel (players run away from it).
import * as THREE from 'three';
import type { PlayerHandle, RoundContext, RoundDefinition, RoundInstance, SpawnPoint } from '../types';
import { BotPlanner } from './bots';
import {
  FINISH_Z, ROWS, START_EDGE_Z, STONE_TOP, WATER_Y, cellAt, makeRoute,
} from './layout';
import { CROWN_AT, buildScenery } from './scenery';
import { type Stone, type StoneEvent, StoneField } from './stones';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const TIME_LIMIT = 120;
const HINT_START = 45; // was 60 s before the Dec 22 playtest
const HINT_ROW_EVERY = 2.6; // s per row the late glimmer advances
const AFTER_WINNER = 15; // s the others get once the crown is taken
const CAM_POS = V(0, 33, 29);
const CAM_LOOK = V(0, -1, -13);

function build(ctx: RoundContext): RoundInstance {
  const { art, rng } = ctx;
  const route = makeRoute(rng);
  const field = new StoneField(ctx, route.real);
  const scenery = buildScenery(ctx, CAM_POS);

  let started = false;
  let visualTime = 0;
  let now = 0;
  let winner: PlayerHandle | null = null;
  let endAt = Infinity;
  let hintRow = -1;
  let captionUntil = 0;
  let firstSplash = true;
  let halfwayCalled = false;
  let lastCrack = -9;
  let lastSplash = -9;
  const flags = new Set<string>();
  const prevY = new Map<PlayerHandle, number>();
  const bestRow = new Map<PlayerHandle, { row: number; at: number }>();
  const swims = new Map<PlayerHandle, number>();
  const events: StoneEvent[] = [];

  const hinted = (s: Stone) => s.real && s.r <= hintRow;
  const bots = new BotPlanner(field, rng, () => now, hinted);

  const say = (text: string, dur = 2, force = false) => {
    if (!force && now < captionUntil) return;
    ctx.fx.announce(text, dur);
    captionUntil = now + dur * 0.9;
  };

  function finishPlayer(p: PlayerHandle, timedOut = false) {
    if (p.status !== 'playing') return;
    ctx.finish(p);
    if (winner) {
      art.effects.sparkle(ctx.scene, p.position.clone().add(V(0, 1, 0)));
      ctx.audio.play('jingle', { volume: 0.45 });
      return;
    }
    winner = p;
    endAt = now + AFTER_WINNER;
    ctx.audio.play('fanfare');
    ctx.fx.shake(0.35, 0.5);
    art.effects.confetti(ctx.scene, timedOut ? p.position.clone().add(V(0, 1.5, 0)) : CROWN_AT.clone());
    if (timedOut) say(`${p.profile.name} got furthest — the crown is theirs!`, 3, true);
    else {
      // Core announces the first finisher; follow up with the countdown for the rest.
      flags.add('winner-follow');
    }
  }

  function onStone(p: PlayerHandle, s: Stone) {
    const best = bestRow.get(p);
    if (!best || s.r > best.row) bestRow.set(p, { row: s.r, at: now });
    const ev = field.step(s);
    if (!ev) return;
    if (ev.type === 'reveal') {
      ctx.audio.play('checkpoint', { volume: 0.45, rate: 0.85 + s.r * 0.05 });
      ctx.fx.floatText(p, 'Solid!', '#ffd27a');
      art.effects.sparkle(ctx.scene, s.centre.clone().add(V(0, 0.4, 0)));
      ctx.fx.haptic(p, [30]);
      if (!halfwayCalled && s.r >= Math.floor(ROWS / 2)) {
        halfwayCalled = true;
        say(`${p.profile.name} is halfway across!`, 2.2);
      }
      if (s.r === ROWS - 1 && !flags.has('last-row')) {
        flags.add('last-row');
        say('The far shore is one hop away!', 2.2, true);
        ctx.audio.play('jingle', { volume: 0.5 });
      }
    } else if (ev.type === 'crack') {
      if (now - lastCrack > 0.08) {
        lastCrack = now;
        ctx.audio.play('crack', { volume: 0.55, rate: 0.9 + rng() * 0.25 });
        ctx.audio.play('ice-creak', { volume: 0.3, rate: 1.1 + rng() * 0.2 });
      }
      ctx.fx.floatText(p, 'Fake!', '#ff8a7a');
      ctx.fx.haptic(p, [20, 30, 60]);
    }
  }

  function onFieldEvent(e: StoneEvent) {
    if (e.type === 'sink') {
      art.effects.puff(ctx.scene, field.splashPoint(e.stone), { color: '#cfe9ff', size: 1.6 });
      if (now - lastSplash > 0.1) {
        lastSplash = now;
        ctx.audio.play('splash-big', { volume: 0.6, rate: 0.95 + rng() * 0.15 });
      }
      ctx.fx.shake(0.12, 0.25);
    } else if (e.type === 'resurface') {
      art.effects.puff(ctx.scene, field.splashPoint(e.stone), { color: '#9fb8cc', size: 0.8 });
      ctx.audio.play('splash', { volume: 0.25, rate: 1.3 });
    }
  }

  function swim(p: PlayerHandle) {
    art.effects.puff(ctx.scene, p.position.clone().setY(WATER_Y + 0.2), { color: '#e2f3ff', size: 1.3 });
    if (now - lastSplash > 0.1) {
      lastSplash = now;
      ctx.audio.play('splash-big', { volume: 0.55 });
    }
    const n = (swims.get(p) ?? 0) + 1;
    swims.set(p, n);
    if (firstSplash) {
      firstSplash = false;
      say(`${p.profile.name} found a fake! Remember that one…`, 2.4, true);
    } else if (n === 3) say(`${p.profile.name}: third winter swim!`, 1.8);
    else if (rng() < 0.25) say(['Brrr! Back to the shore!', 'Splash! Wrong stone!', 'Cold water in Blindleia!'][Math.floor(rng() * 3)], 1.6);
  }

  const instance: RoundInstance = {
    getSpawnPoints(count: number): SpawnPoint[] {
      const perRow = Math.ceil(count / 2);
      const out: SpawnPoint[] = [];
      for (let i = 0; i < count; i++) {
        const row = i % 2;
        const k = Math.floor(i / 2);
        const n = row === 0 ? perRow : count - perRow;
        const x = (k - (n - 1) / 2) * 1.75 + (row ? 0.4 : -0.4);
        out.push({ position: V(x, STONE_TOP + 0.05, START_EDGE_Z + 1.4 + row * 1.6), yaw: 0 });
      }
      return out;
    },
    camera: {
      mode: 'fixed',
      position: CAM_POS,
      lookAt: CAM_LOOK,
      fov: 46,
      // Progress for the placings of everyone who did not get across: distance along the channel.
      rail: [V(0, 0, START_EDGE_Z + 2), V(0, 0, FINISH_Z - 1)],
    },
    killY: WATER_Y - 4.5, // a quicker trip back to the shore after a swim (was 8 m under)
    botTarget: (p) => bots.target(p),
    introFlyover: [V(-17, 3.5, 9), V(-9, 4, -4), V(-2, 5.5, -16), V(2, 7, -24), V(3, 8.5, -28)],
    start() {
      started = true;
      say('Find the hidden path! Fake stones sink.', 3, true);
    },
    onPlayerOut(p) {
      // Back to the start shore — the final never eliminates.
      void p;
      return 'respawn';
    },
    fixedUpdate(dt, time) {
      now = time;
      if (!started) return;
      events.length = 0;
      field.update(dt, events);
      for (const e of events) onFieldEvent(e);

      for (const p of ctx.players) {
        if (p.status !== 'playing') continue;
        const y = p.position.y;
        const py = prevY.get(p) ?? y;
        prevY.set(p, y);
        if (py >= WATER_Y && y < WATER_Y && p.position.z < START_EDGE_Z) swim(p);
        if (p.position.z < FINISH_Z && y > STONE_TOP - 0.4) {
          finishPlayer(p);
          continue;
        }
        if (!p.grounded || Math.abs(y - STONE_TOP) > 0.45) continue;
        const cell = cellAt(p.position.x, p.position.z);
        if (cell) onStone(p, field.at(cell.r, cell.c));
      }

      // Late help: the route glimmers, one row further every few seconds.
      if (time >= HINT_START) {
        const row = Math.min(ROWS - 1, Math.floor((time - HINT_START) / HINT_ROW_EVERY));
        if (row > hintRow) {
          hintRow = row;
          for (const s of field.stones) field.setHint(s, hinted(s));
          if (row === 0) {
            say('The fog is lifting… follow the glimmer!', 2.6, true);
            ctx.audio.play('jingle', { volume: 0.4 });
          }
        }
      }

      if (flags.has('winner-follow') && winner && now > endAt - AFTER_WINNER + 2.4) {
        flags.delete('winner-follow');
        say(`${AFTER_WINNER - 2} seconds to get across!`, 2.2, true);
      }
      if (winner && time >= endAt) {
        ctx.endRound();
        return;
      }
      // Time's up with nobody across: whoever got furthest (earliest to that row) takes it.
      if (!winner && time + 1.5 * dt >= TIME_LIMIT) {
        let best: PlayerHandle | null = null;
        let bRow = -2;
        let bAt = Infinity;
        for (const p of ctx.players) {
          if (p.status !== 'playing') continue;
          const r = bestRow.get(p) ?? { row: -1, at: Infinity };
          if (r.row > bRow || (r.row === bRow && r.at < bAt)) {
            best = p;
            bRow = r.row;
            bAt = r.at;
          }
        }
        if (best) finishPlayer(best, true);
      }
      if (!winner && time > 100 && !flags.has('late')) {
        flags.add('late');
        say('20 seconds! Hop for it!', 2);
      }
    },
    update(dt) {
      // Own clock: the round's elapsed time stands still during the intro flyover.
      visualTime += dt;
      field.sync(dt, visualTime);
      scenery.update(dt, visualTime);
    },
    dispose() {
      scenery.dispose();
      field.dispose();
    },
  };
  return instance;
}

const blindleia: RoundDefinition = {
  id: 'blindleia',
  title: 'Blindleia',
  kind: 'final',
  place: 'Blindleia, Lillesand',
  tagline: 'One hidden path crosses the foggy channel. First across takes the crown!',
  howTo: 'HOP stone to stone (tap JUMP for one stone, hold to leap two). Real stones light up and stay lit; fakes sink and send you back to shore. Watch where others fall!',
  environment: 'skerry-coast',
  props: ['boathouse', 'white-house', 'tree-decorated', 'lantern', 'pine-tree-snowy', 'rowboat', 'flag-garland'],
  timeLimitSec: TIME_LIMIT,
  create: (ctx: RoundContext) => build(ctx),
};

export default blindleia;
