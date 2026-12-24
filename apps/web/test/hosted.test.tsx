// @vitest-environment jsdom
// The Status page in the hosted copy: an informational empty state (not a red error), no address field, and
// no request to a watcher.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, settle, stubBrowser, type Rendered } from './dom';

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../src/config', async (orig) => ({ ...(await orig<typeof import('../src/config')>()), HOSTED_WITHOUT_WATCHER: true }));
vi.mock('@fire-exit/core', () => ({
  watcherClient: () => ({ status: async () => { calls.n++; return {}; }, exits: async () => { calls.n++; return []; } }),
  ledgerToDate: () => new Date(),
  txLink: (h: string) => h,
  disarmAuth: async () => ({}),
}));
const { default: StatusPage } = await import('../src/StatusPage');

beforeAll(stubBrowser);
let view: Rendered | undefined;
afterEach(async () => { await view?.unmount(); view = undefined; });

describe('Status page, hosted copy', () => {
  it('shows an informational empty state, not an alarm, and asks no watcher', async () => {
    view = await render(<StatusPage />);
    await settle();
    const host = view.host;
    expect(host.querySelector('h1')!.textContent).toBe('Your exits');
    const empty = host.querySelector('.empty-state')!;
    expect(empty.textContent).toContain('This hosted copy cannot reach a watcher.');
    expect(host.querySelector('.callout-alarm')).toBeNull();
    expect(host.querySelector('input')).toBeNull();
    expect(calls.n).toBe(0);
  });
});
