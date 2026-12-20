// Fixed 60 Hz simulation with render interpolation. In ?shot=1 mode there is no rAF loop:
// advance(sec) steps the simulation deterministically and renders once at the end.
import { FIXED_DT } from '../player/tuning';

export interface LoopHooks {
  fixed(dt: number): void;
  /** Per-frame visual update (animations, camera, UI). */
  update(dt: number, alpha: number): void;
  /** Draw the frame. */
  draw(): void;
  /** Pending async work to wait for in advance(). */
  pending(): Promise<void> | null;
}

export class GameLoop {
  private acc = 0;
  private last = -1;
  private running = false;
  /** Fixed steps taken in the last rAF frame (for stats). */
  lastSteps = 0;
  simTime = 0;

  constructor(private h: LoopHooks) {}

  start() {
    if (this.running) return;
    this.running = true;
    const tick = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(tick);
      if (this.last < 0) this.last = now;
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.acc += dt;
      let steps = 0;
      while (this.acc >= FIXED_DT && steps < 6) {
        this.h.fixed(FIXED_DT);
        this.simTime += FIXED_DT;
        this.acc -= FIXED_DT;
        steps++;
      }
      if (steps === 6) this.acc = 0;
      this.lastSteps = steps;
      this.h.update(dt, this.acc / FIXED_DT);
      this.h.draw();
    };
    requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
  }

  /** Deterministic stepping (shot mode). */
  async advance(sec: number, draw = true) {
    const n = Math.max(0, Math.round(sec / FIXED_DT));
    for (let i = 0; i < n; i++) {
      const p = this.h.pending();
      if (p) await p;
      this.h.fixed(FIXED_DT);
      this.simTime += FIXED_DT;
      this.h.update(FIXED_DT, 1);
    }
    const p = this.h.pending();
    if (p) await p;
    if (!draw) return;
    this.h.update(0, 1);
    this.h.draw();
  }
}
