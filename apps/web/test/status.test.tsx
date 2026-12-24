// @vitest-environment jsdom
// The Status page with a stand-in watcher (no network): the labelled address field and its inline validation,
// the watcher-down message, the ARMED / NOT ARMED badge and the exits table. Hosted mode is in hosted.test.tsx.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { render, settle, stubBrowser, type Rendered } from './dom';

const fake = vi.hoisted(() => ({
  up: true,
  exits: [] as unknown[],
  status: { network: 'testnet', feePayer: 'G'.padEnd(56, 'A'), warm: true, ticks: 3, armed: 0, ledger: 1000, pools: [], fires: [], demoMode: false },
}));
vi.mock('@fire-exit/core', () => ({
  watcherClient: () => ({
    status: async () => { if (!fake.up) throw new Error('down'); return fake.status; },
    exits: async () => fake.exits,
    disarm: async () => ({}),
    demoFire: async () => ({ groups: [] }),
  }),
  ledgerToDate: (ledger: number, now: number) => new Date(Date.now() + (ledger - now) * 5000),
  txLink: (h: string) => 'https://stellar.expert/explorer/testnet/tx/' + h,
  disarmAuth: async () => ({}),
}));
const { default: StatusPage } = await import('../src/StatusPage');

beforeAll(stubBrowser);
beforeEach(() => { fake.up = true; fake.exits = []; });
let view: Rendered | undefined;
afterEach(async () => { await view?.unmount(); view = undefined; });

const ALICE = 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H';
async function page() {
  view = await render(<StatusPage />);
  await settle();
  return view.host;
}
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await settle();
}

describe('Status page, local mode', () => {
  it('has a visible label for the address field', async () => {
    const host = await page();
    const input = host.querySelector<HTMLInputElement>('input[type=text]')!;
    const label = host.querySelector<HTMLLabelElement>(`label[for="${input.id}"]`)!;
    expect(label.textContent).toBe('Your Stellar address');
    expect(input.getAttribute('aria-describedby')).toContain(input.id + '-hint');
  });

  it('says inline what is wrong with an address that is not one, and links the message to the field', async () => {
    const host = await page();
    const input = host.querySelector<HTMLInputElement>('input[type=text]')!;
    await type(input, 'GABC');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const err = document.getElementById(input.id + '-err')!;
    expect(err.textContent).toMatch(/starts with G and has 56/);
    expect(input.getAttribute('aria-describedby')).toContain(err.id);
    expect(host.querySelector('.badge')).toBeNull(); // no NOT ARMED for a non-address
  });

  it('shows NOT ARMED for a valid address with no exits', async () => {
    const host = await page();
    const input = host.querySelector<HTMLInputElement>('input[type=text]')!;
    await type(input, ALICE);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(host.querySelector('.badge')!.textContent).toBe('NOT ARMED');
    expect(host.querySelector('table')).toBeNull();
  });

  it('shows ARMED and the exits table when the watcher holds exits for the address', async () => {
    fake.exits = [{ id: 'x1', owner: ALICE, rung: 'ALL', asset: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', poolId: 'C'.padEnd(56, 'B'), status: 'armed', expiresAtLedger: 1000 + 7 * 17280 }];
    const host = await page();
    await type(host.querySelector<HTMLInputElement>('input[type=text]')!, ALICE);
    expect(host.querySelector('.badge')!.textContent).toMatch(/^ARMED until about/);
    const row = host.querySelector('tbody tr')!;
    expect(row.querySelector('[data-label="State"]')!.textContent).toBe('armed');
    expect(row.textContent).toContain('use the wallet that armed it');
  });

  it('says plainly when the watcher is not running, with the command to start it', async () => {
    fake.up = false;
    const host = await page();
    const alarm = host.querySelector('.callout-alarm')!;
    expect(alarm.textContent).toContain('The watcher is not running at http://127.0.0.1:8787');
    expect(alarm.textContent).toContain('npm run watcher');
  });
});
