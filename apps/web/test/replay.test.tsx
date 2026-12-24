// @vitest-environment jsdom
// The Replay page's detector control: five native radios, each recomputing the result and announcing it.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import ReplayPage from '../src/pages/ReplayPage';
import { LIMITS_OFFERED, minSec, pct, replayAt } from '../src/replayModel';
import { click, render, settle, stubBrowser, type Rendered } from './dom';

beforeAll(stubBrowser);
let view: Rendered | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
});

async function page() {
  view = await render(<ReplayPage />);
  await settle();
  return view.host;
}
const radios = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>('input[type=radio][name=limit]')];

describe('Run the detector on it', () => {
  it('offers the five limits as native radios in a fieldset, 25% chosen', async () => {
    const host = await page();
    const rs = radios(host);
    expect(rs.map((r) => Number(r.value))).toEqual(LIMITS_OFFERED);
    expect(rs.filter((r) => r.checked).map((r) => r.value)).toEqual(['0.25']);
    expect(rs[0].closest('fieldset')?.querySelector('legend')?.textContent).toMatch(/from the recent median/);
  });

  it.each(LIMITS_OFFERED.map((l) => [pct(l), l] as const))('at %s: recomputes the result and announces it', async (label, limit) => {
    const host = await page();
    await click(radios(host).find((r) => Number(r.value) === limit));
    const expected = replayAt(limit).headline;
    const live = host.querySelector('#detector [aria-live=polite]')!;
    expect(live.textContent).toContain(`At ${label}:`);
    expect(expected.fires).toBe(true);
    expect(live.textContent).toContain(minSec(expected.marginS!) + ' before the first borrow');
    expect(host.querySelector('#detector .result.main .result-big')!.textContent).toContain(minSec(expected.marginS!));
    expect(host.querySelector('#detector .catch')!.textContent).toBe('All five limits catch this spike.');
  });

  it('marks the FIRE minute with a word, not colour alone', async () => {
    const host = await page();
    const fire = host.querySelector('#detector tr.fire')!;
    expect(fire.textContent).toMatch(/FIRE \d+% from median/);
    expect(fire.querySelector('svg')).not.toBeNull();
  });

  it('keeps "What it cannot do" open: every limit is visible without a click', async () => {
    const host = await page();
    const limits = host.querySelector('#limits')!;
    expect(limits.querySelector('[aria-expanded]')).toBeNull();
    expect(limits.querySelectorAll('li').length).toBe(14);
  });
});
