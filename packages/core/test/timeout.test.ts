import { describe, it, expect, vi, afterEach } from 'vitest';
import { withTimeout, TimeoutError } from '../src/timeout.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('withTimeout (the browser-wallet calls)', () => {
  it('passes the answer through when it comes in time', async () => {
    await expect(withTimeout(Promise.resolve('G-address'), 10_000, 'no answer')).resolves.toBe('G-address');
  });

  it('passes a refusal through unchanged', async () => {
    await expect(withTimeout(Promise.reject(new Error('User declined access')), 10_000, 'no answer')).rejects.toThrow('User declined access');
  });

  it('gives up with a plain TimeoutError when the call never returns (no wallet installed)', async () => {
    vi.useFakeTimers();
    const never = new Promise<string>(() => undefined);
    const p = withTimeout(never, 10_000, 'Varial wallet not found or no answer. Use the demo wallet.');
    const seen = p.catch((e) => e);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(vi.getTimerCount()).toBe(1); // still waiting just before the limit
    await vi.advanceTimersByTimeAsync(1);
    const e = await seen;
    expect(e).toBeInstanceOf(TimeoutError);
    expect(e.message).toBe('Varial wallet not found or no answer. Use the demo wallet.');
  });

  it('clears its timer when the call answers first (nothing left running)', async () => {
    vi.useFakeTimers();
    await withTimeout(Promise.resolve(1), 10_000, 'no answer');
    expect(vi.getTimerCount()).toBe(0);
  });
});
