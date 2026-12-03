// src/lib/concurrency.ts
var Limiter = class {
  constructor(options) {
    this.options = options;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }
  active = 0;
  now;
  sleep;
  get inFlight() {
    return this.active;
  }
  /** Runs work under the cap and the deadline. Never throws for overload or timeout. */
  async run(work) {
    const startedAt = this.now();
    const waitUntil = startedAt + Math.max(0, this.options.queueMs);
    while (this.active >= this.options.max) {
      if (this.now() >= waitUntil) {
        return { ok: false, reason: "overloaded", elapsedMs: this.now() - startedAt };
      }
      await this.sleep(25);
    }
    this.active += 1;
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError()), this.options.timeoutMs);
      });
      const value = await Promise.race([work(), timeout]);
      return { ok: true, value };
    } catch (error) {
      if (error instanceof TimeoutError) {
        return { ok: false, reason: "timeout", elapsedMs: this.now() - startedAt };
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      this.active -= 1;
    }
  }
};
var TimeoutError = class extends Error {
  constructor() {
    super("handler deadline exceeded");
    this.name = "TimeoutError";
  }
};
export {
  Limiter,
  TimeoutError
};
