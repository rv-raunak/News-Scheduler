import { afterEach, describe, expect, it, vi } from 'vitest';
import { InProcessScheduler } from '../src/scheduler.js';

describe('two-hour in-process scheduler', () => {
  afterEach(() => vi.useRealTimers());

  it('runs at each configured interval and reports its next run', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T06:00:00.000Z'));
    const job = vi.fn(async () => ({ status: 'succeeded' }));
    const scheduler = new InProcessScheduler(job, 2 * 60 * 60 * 1000);
    scheduler.start(false);
    expect(scheduler.status().nextRunAt).toBe('2026-12-27T08:00:00.000Z');
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(job).toHaveBeenCalledTimes(1);
    expect(scheduler.status().lastResult).toEqual({ status: 'succeeded' });
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(job).toHaveBeenCalledTimes(2);
    scheduler.stop();
    expect(scheduler.status().enabled).toBe(false);
  });

  it('coalesces overlapping manual and scheduled runs', async () => {
    let release: ((value: string) => void) | undefined;
    const job = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const scheduler = new InProcessScheduler(job, 7_200_000);
    const first = scheduler.runNow();
    const second = scheduler.runNow();
    expect(job).toHaveBeenCalledTimes(1);
    expect(scheduler.status().running).toBe(true);
    release?.('done');
    await expect(first).resolves.toBe('done');
    await expect(second).resolves.toBe('done');
    expect(scheduler.status().running).toBe(false);
  });

  it('records a failed run for the status view', async () => {
    const scheduler = new InProcessScheduler(async () => { throw new Error('feed failure'); }, 7_200_000);
    await expect(scheduler.runNow()).rejects.toThrow('feed failure');
    expect(scheduler.status().lastError).toBe('feed failure');
  });
});
