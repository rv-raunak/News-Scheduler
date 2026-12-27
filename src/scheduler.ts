export type SchedulerStatus = {
  enabled: boolean;
  intervalMs: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  running: boolean;
  lastError: string | null;
  lastResult: unknown;
};

export class InProcessScheduler<T> {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<T> | null = null;
  private nextRun: Date | null = null;
  private lastRun: Date | null = null;
  private lastFailure: string | null = null;
  private previousResult: T | null = null;

  constructor(private readonly job: () => Promise<T>, readonly intervalMs: number) {
    if (!Number.isFinite(intervalMs) || intervalMs < 1_000) throw new Error('Scheduler interval must be at least one second');
  }

  start(runImmediately = false): void {
    if (this.timer) return;
    this.nextRun = new Date(Date.now() + this.intervalMs);
    this.timer = setInterval(() => {
      this.nextRun = new Date(Date.now() + this.intervalMs);
      void this.runNow().catch(() => undefined);
    }, this.intervalMs);
    this.timer.unref?.();
    if (runImmediately) void this.runNow().catch(() => undefined);
  }

  async runNow(): Promise<T> {
    if (this.inFlight) return this.inFlight;
    this.lastRun = new Date();
    this.lastFailure = null;
    this.inFlight = this.job();
    try {
      this.previousResult = await this.inFlight;
      return this.previousResult;
    } catch (error) {
      this.lastFailure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.inFlight = null;
    }
  }

  status(): SchedulerStatus {
    return {
      enabled: this.timer !== null,
      intervalMs: this.intervalMs,
      nextRunAt: this.nextRun?.toISOString() ?? null,
      lastRunAt: this.lastRun?.toISOString() ?? null,
      running: this.inFlight !== null,
      lastError: this.lastFailure,
      lastResult: this.previousResult,
    };
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.nextRun = null;
  }
}
