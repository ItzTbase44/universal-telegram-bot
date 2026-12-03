// Bounded execution for update handlers.
//
// Two failure modes matter more than throughput here:
//   1. Too many handlers at once exhaust the database budget and turn every request
//      into a refusal. A cap keeps the instance inside its quota instead of collapsing.
//   2. One slow Telegram call can hold a request open until the platform kills it,
//      leaving a claim that looks alive. A deadline turns that into a recorded failure.
//
// Both are per isolate. Neither is a distributed guarantee, and neither is presented
// as one.

export type RunOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "overloaded" | "timeout"; elapsedMs: number };

export interface LimiterOptions {
  /** Handlers allowed to run at once. */
  max: number;
  /** How long a handler may wait for a slot before the instance refuses it. */
  queueMs: number;
  /** How long a running handler may take before its result is abandoned. */
  timeoutMs: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class Limiter {
  private active = 0;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: LimiterOptions) {
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  get inFlight(): number {
    return this.active;
  }

  /** Runs work under the cap and the deadline. Never throws for overload or timeout. */
  async run<T>(work: () => Promise<T>): Promise<RunOutcome<T>> {
    const startedAt = this.now();
    const waitUntil = startedAt + Math.max(0, this.options.queueMs);
    // Polling rather than a queue keeps this allocation-free and easy to reason about:
    // a slot frees only when a handler finishes or is abandoned.
    while (this.active >= this.options.max) {
      if (this.now() >= waitUntil) {
        return { ok: false, reason: "overloaded", elapsedMs: this.now() - startedAt };
      }
      await this.sleep(25);
    }

    this.active += 1;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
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
}

export class TimeoutError extends Error {
  constructor() {
    super("handler deadline exceeded");
    this.name = "TimeoutError";
  }
}
