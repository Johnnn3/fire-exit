// The exit ladder. A full exit fails if the pool has no free cash (Blend refuses a
// withdrawal that would push utilisation past its limit), but a smaller one may still
// succeed. So the lender signs three exits and the watcher tries them in order.
import { ALL, type ExitSpec } from './exit.js';

export type Rung = 'ALL' | 'HALF' | 'QUARTER';
export const RUNGS: Rung[] = ['ALL', 'HALF', 'QUARTER'];

export function rungAmount(rung: Rung, position: bigint): bigint {
  return rung === 'ALL' ? ALL : rung === 'HALF' ? position / 2n : position / 4n;
}

/** `position` is the lender's balance of that asset at arming time (7 decimals), from positionOf(). */
export function rungSpecs(base: Omit<ExitSpec, 'amount'>, position: bigint) {
  if (position <= 0n) return [];
  return RUNGS.map((rung) => ({ rung, spec: { ...base, amount: rungAmount(rung, position) } }))
    .filter((x) => x.spec.amount > 0n); // a zero amount is refused by Blend
}

/** Order a group of exits ALL first, then HALF, then QUARTER. */
export function byRung<T extends { rung: Rung }>(items: T[]): T[] {
  return [...items].sort((a, b) => RUNGS.indexOf(a.rung) - RUNGS.indexOf(b.rung));
}
