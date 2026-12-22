// The keeper's signal schedule: which skerry is safe each cycle, when the beam swings, when the
// others sink and rise again. Pure logic (no THREE scene) so it can be unit-tested.
//
// One cycle k:
//   start: the safe rock lights up, the flag hoists, the beam swings there ─ settle: countdown T(k) (the doomed
//   rocks wobble in its last moments) ─ sink at zero ─ down (everyone on the safe rock; maybe a swell) ─ rise (next cycle's rocks come up) ─
//   breather ─ start of cycle k+1
import {
  BREATHER, countdownFor, dist, FAKE_HOLD, FIRST_SIGNAL, gap, HOLD, RISE, SINK, SKERRIES, SUNK, SWING, TOP,
  upCountFor, WOBBLE, type SkerryDef,
} from './layout';

export interface Cycle {
  index: number;
  /** Rocks standing during this cycle (risen before `start`). Always includes the previous safe rock. */
  up: boolean[];
  /** Chosen at `start` (−1 before). */
  safe: number;
  /** Fake-out rock the beam lingers on first, or −1. Always −1 now (fake-outs removed). */
  fake: number;
  start: number;
  settle: number;
  countdown: number;
  wobble: number;
  sink: number;
  down: number;
  rise: number;
  end: number;
  /** Rocks standing in the NEXT cycle (planned at `down`, rising from `rise`). */
  nextUp: boolean[] | null;
  /** A swell sweeping across the field while everyone is on the safe rock. */
  swell: { at: number; dir: 1 | -1 } | null;
}

export type CycleEvent = 'signal' | 'settle' | 'wobble' | 'sink' | 'down' | 'rise' | 'swell';

/** Countdowns at least this long may ask for a triple hop (the first three cycles). */
export const MAX_HOPS_3_FROM = 4.9;

/** Max edge gap that counts as "one jump" when planning which rocks connect. */
export const JUMPABLE_GAP = 3.2;

const easeIn = (x: number) => x * x * (1.6 - 0.6 * x);
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class SignalSchedule {
  readonly rocks: SkerryDef[];
  cycle: Cycle | null = null;
  prev: Cycle | null = null;
  private fired = new Set<CycleEvent>();

  constructor(private rng: () => number, rocks: SkerryDef[] = SKERRIES) {
    this.rocks = rocks;
  }

  /** Call once when play starts. */
  begin(t: number) {
    this.cycle = this.makeCycle(0, this.rocks.map(() => true), t + FIRST_SIGNAL);
    this.fired.clear();
  }

  private makeCycle(index: number, up: boolean[], start: number): Cycle {
    return {
      index, up, safe: -1, fake: -1, start,
      settle: start + SWING, countdown: countdownFor(index),
      wobble: 0, sink: 0, down: 0, rise: 0, end: 0, nextUp: null, swell: null,
    };
  }

  private retime(c: Cycle) {
    c.settle = c.start + SWING + (c.fake >= 0 ? FAKE_HOLD + SWING * 0.7 : 0);
    // The doomed rocks start to shudder during the last WOBBLE seconds; at zero they sink.
    c.sink = c.settle + c.countdown;
    c.wobble = c.sink - WOBBLE;
    c.down = c.sink + SINK;
    c.rise = c.down + HOLD;
    c.end = c.rise + RISE + BREATHER;
  }

  /** Neighbours within one jump. */
  neighbours(i: number, up?: boolean[]): number[] {
    const out: number[] = [];
    this.rocks.forEach((r, j) => {
      if (j !== i && (!up || up[j]) && gap(this.rocks[i], r) <= JUMPABLE_GAP) out.push(j);
    });
    return out;
  }

  /** Jump-count from rock `from` to every standing rock (−1 = unreachable). */
  hops(from: number, up: boolean[]): number[] {
    const out = this.rocks.map(() => -1);
    if (from < 0) return out;
    out[from] = 0;
    const queue = [from];
    while (queue.length) {
      const i = queue.shift()!;
      for (const j of this.neighbours(i, up)) {
        if (out[j] >= 0) continue;
        out[j] = out[i] + 1;
        queue.push(j);
      }
    }
    return out;
  }

  /** Pick the safe rock (and maybe a fake-out) for cycle c, given where the field is now. */
  private chooseSafe(c: Cycle, from: { x: number; z: number }) {
    const prevSafe = this.prev?.safe ?? -1;
    // Hops from where everybody is (the last safe rock). Early cycles: any rock one or two jumps
    // away. Later: mostly two jumps (a double hop against a short clock), never more than the
    // clock allows a prompt player.
    const hops = this.hops(prevSafe, c.up);
    const maxHops = c.countdown >= MAX_HOPS_3_FROM ? 3 : 2;
    const weightFor = (h: number) => {
      if (c.index < 2) return 1;
      if (c.index < 4) return h === 1 ? 1 : 1.4;
      return h === 1 ? 0.45 : h === 2 ? 2 : 0.6;
    };
    const cands: { i: number; w: number }[] = [];
    this.rocks.forEach((r, i) => {
      if (!c.up[i] || i === prevSafe) return;
      if (prevSafe >= 0) {
        if (hops[i] < 1 || hops[i] > maxHops) return;
        cands.push({ i, w: weightFor(hops[i]) * (0.6 + this.rng() * 0.8) });
      } else {
        cands.push({ i, w: 1 / (1 + dist(from, r) / 10) + this.rng() * 0.3 });
      }
    });
    if (!cands.length) {
      // Fallback: the closest standing rock that is not the previous safe one.
      let best = -1;
      let bd = Infinity;
      this.rocks.forEach((r, i) => {
        if (!c.up[i] || i === prevSafe) return;
        const d = dist(from, r);
        if (d < bd) { bd = d; best = i; }
      });
      c.safe = best >= 0 ? best : Math.max(0, c.up.indexOf(true));
    } else {
      const total = cands.reduce((s, x) => s + x.w, 0);
      let roll = this.rng() * total;
      c.safe = cands[cands.length - 1].i;
      for (const x of cands) {
        roll -= x.w;
        if (roll <= 0) { c.safe = x.i; break; }
      }
    }
    // No beam fake-outs (playtest 2026-12-21: they confused people). Difficulty comes from the
    // shrinking countdown, the hop distance, fewer rocks and the swell. `fake` stays −1.
    c.fake = -1;
    this.retime(c);
  }

  /** Rocks that stand next cycle: the current safe one plus a connected cluster around it. */
  private planNextUp(c: Cycle): boolean[] {
    const n = upCountFor(c.index + 1, this.rocks.length);
    const up = this.rocks.map(() => false);
    up[c.safe] = true;
    let count = 1;
    while (count < n) {
      const frontier: number[] = [];
      up.forEach((u, i) => {
        if (!u) return;
        for (const j of this.neighbours(i)) if (!up[j] && !frontier.includes(j)) frontier.push(j);
      });
      if (!frontier.length) break;
      up[frontier[Math.floor(this.rng() * frontier.length)]] = true;
      count++;
    }
    return up;
  }

  /**
   * Advance to time t. `from` = centre of the players still in (used to pick a fair safe rock).
   * Returns the events that fired this step, in order.
   */
  step(t: number, from: { x: number; z: number }): CycleEvent[] {
    const c = this.cycle;
    if (!c) return [];
    const ev: CycleEvent[] = [];
    const fire = (e: CycleEvent, at: number) => {
      if (t >= at && !this.fired.has(e)) {
        this.fired.add(e);
        ev.push(e);
        return true;
      }
      return false;
    };
    if (c.safe < 0) {
      if (t < c.start) return ev;
      const ref = this.prev ? this.rocks[this.prev.safe] : from;
      this.chooseSafe(c, ref);
      fire('signal', c.start);
    }
    fire('settle', c.settle);
    fire('wobble', c.wobble);
    fire('sink', c.sink);
    if (fire('down', c.down)) {
      c.nextUp = this.planNextUp(c);
      const p = c.index >= 6 ? 0.6 : c.index >= 4 ? 0.4 : 0; // was 0.8 from cycle 5, 0.5 from cycle 3
      if (this.rng() < p) c.swell = { at: c.down + 0.2, dir: this.rng() < 0.5 ? 1 : -1 };
    }
    if (c.swell) fire('swell', c.swell.at);
    fire('rise', c.rise);
    if (c.end > 0 && t >= c.end && c.nextUp) {
      this.prev = c;
      this.cycle = this.makeCycle(c.index + 1, c.nextUp, c.end);
      this.fired.clear();
      // The next cycle may already be due (big dt): handled on the next call.
    }
    return ev;
  }

  /** Top height of rock i at time t, plus a 0..1 "doomed" shake amount. */
  level(i: number, t: number): { y: number; shake: number } {
    const c = this.cycle;
    if (!c) return { y: TOP, shake: 0 };
    // Tail of the previous cycle can't be active (a new cycle starts after its rise completes),
    // so only the current cycle matters.
    if (c.safe < 0 || t < c.wobble) {
      if (c.up[i]) return { y: TOP, shake: 0 };
      return { y: SUNK, shake: 0 };
    }
    const doomed = c.up[i] && i !== c.safe;
    if (!c.up[i] && i !== c.safe) {
      // Was down all cycle; may rise at the end.
      if (c.nextUp?.[i] && t >= c.rise) return { y: SUNK + (TOP - SUNK) * easeOut(clamp01((t - c.rise) / RISE)), shake: 0 };
      return { y: SUNK, shake: 0 };
    }
    if (!doomed) return { y: TOP, shake: 0 };
    if (t < c.sink) return { y: TOP, shake: clamp01((t - c.wobble) / WOBBLE) };
    if (t < c.down) return { y: TOP + (SUNK - TOP) * easeIn(clamp01((t - c.sink) / SINK)), shake: 0.6 };
    if (c.nextUp?.[i] && t >= c.rise) return { y: SUNK + (TOP - SUNK) * easeOut(clamp01((t - c.rise) / RISE)), shake: 0 };
    return { y: SUNK, shake: 0 };
  }

  /** Where the beam points at time t: a rock index pair to blend (a → b, k = 0..1), or null = idle sweep. */
  beam(t: number): { from: number; to: number; k: number } | null {
    const c = this.cycle;
    if (!c || c.safe < 0 || t < c.start) {
      // Between cycles the beam keeps resting on the last safe rock until it starts sweeping.
      return null;
    }
    const prevSafe = this.prev?.safe ?? -1;
    const s = (x: number) => x * x * (3 - 2 * x);
    if (c.fake >= 0) {
      const a = c.start + SWING;
      const b = a + FAKE_HOLD;
      if (t < a) return { from: prevSafe, to: c.fake, k: s(clamp01((t - c.start) / SWING)) };
      if (t < b) return { from: c.fake, to: c.fake, k: 1 };
      return { from: c.fake, to: c.safe, k: s(clamp01((t - b) / (SWING * 0.7))) };
    }
    return { from: prevSafe, to: c.safe, k: s(clamp01((t - c.start) / SWING)) };
  }
}
