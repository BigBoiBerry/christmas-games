// FIFO. Transfer a released slot directly to the next waiter, even if another
// request comes in before its promise continuation runs.
export class AsyncQueue {
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly concurrency = 4) {}

  async run<T>(task: () => Promise<T>, queued?: (position: number) => void): Promise<T> {
    if (this.active >= this.concurrency) {
      queued?.(this.waiters.length + 1);
      await new Promise<void>(resolve => this.waiters.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await task();
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.active--;
    }
  }
}
