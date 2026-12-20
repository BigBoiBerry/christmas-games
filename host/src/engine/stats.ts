// ?stats=1 overlay: FPS, frame time, draw calls, triangles, physics time.
import type * as THREE from 'three';

export interface StatsSample {
  fps: number;
  frameMs: number;
  worstMs: number;
  calls: number;
  triangles: number;
  physicsMs: number;
  frames: number;
}

export class Stats {
  private el: HTMLElement | null = null;
  private frames = 0;
  private acc = 0;
  private worst = 0;
  private callsAcc = 0;
  private trisAcc = 0;
  private physAcc = 0;
  private last: StatsSample = { fps: 0, frameMs: 0, worstMs: 0, calls: 0, triangles: 0, physicsMs: 0, frames: 0 };
  /** Running totals for benchmarks. */
  private bench: { frames: number; time: number; calls: number; worst: number; frameTimes: number[] } | null = null;
  physicsMs = 0;

  constructor(parent: HTMLElement | null, private extra: () => string) {
    if (parent) {
      this.el = document.createElement('div');
      this.el.className = 'stats';
      parent.appendChild(this.el);
    }
  }

  frame(dt: number, renderer: THREE.WebGLRenderer) {
    const calls = renderer.info.render.calls;
    const tris = renderer.info.render.triangles;
    renderer.info.reset();
    this.frames++;
    this.acc += dt;
    this.worst = Math.max(this.worst, dt);
    this.callsAcc += calls;
    this.trisAcc += tris;
    this.physAcc += this.physicsMs;
    this.physicsMs = 0;
    if (this.bench) {
      this.bench.frames++;
      this.bench.time += dt;
      this.bench.calls += calls;
      this.bench.worst = Math.max(this.bench.worst, dt);
      this.bench.frameTimes.push(dt);
    }
    if (this.acc >= 0.5) {
      const f = this.frames;
      this.last = {
        fps: f / this.acc,
        frameMs: (this.acc / f) * 1000,
        worstMs: this.worst * 1000,
        calls: Math.round(this.callsAcc / f),
        triangles: Math.round(this.trisAcc / f),
        physicsMs: this.physAcc / f,
        frames: f,
      };
      this.frames = 0;
      this.acc = this.worst = this.callsAcc = this.trisAcc = this.physAcc = 0;
      if (this.el) {
        const s = this.last;
        this.el.textContent =
          `${s.fps.toFixed(0)} fps  ${s.frameMs.toFixed(1)} ms (worst ${s.worstMs.toFixed(0)})\n` +
          `draw calls ${s.calls}  tris ${(s.triangles / 1000).toFixed(0)}k\n` +
          `physics ${s.physicsMs.toFixed(2)} ms/frame\n` +
          this.extra();
      }
    }
  }

  sample(): StatsSample {
    return { ...this.last };
  }

  startBench() {
    this.bench = { frames: 0, time: 0, calls: 0, worst: 0, frameTimes: [] };
  }

  endBench() {
    const b = this.bench;
    this.bench = null;
    if (!b || !b.frames) return null;
    const sorted = [...b.frameTimes].sort((x, y) => x - y);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    return {
      frames: b.frames,
      seconds: b.time,
      avgFps: b.frames / b.time,
      avgFrameMs: (b.time / b.frames) * 1000,
      p95FrameMs: p95 * 1000,
      worstFrameMs: b.worst * 1000,
      avgDrawCalls: b.calls / b.frames,
    };
  }
}
