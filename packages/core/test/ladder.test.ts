import { describe, it, expect } from 'vitest';
import { rungSpecs, byRung, ALL } from '../src/index.js';

const base = { poolId: 'P', user: 'U', asset: 'A', kind: 'supply' as const };

describe('exit ladder', () => {
  it('makes ALL, HALF, QUARTER in that order', () => {
    const r = rungSpecs(base, 1000n);
    expect(r.map((x) => x.rung)).toEqual(['ALL', 'HALF', 'QUARTER']);
    expect(r.map((x) => x.spec.amount)).toEqual([ALL, 500n, 250n]);
  });

  it('drops rungs whose amount rounds to zero', () => {
    expect(rungSpecs(base, 3n).map((x) => x.rung)).toEqual(['ALL', 'HALF']);
    expect(rungSpecs(base, 1n).map((x) => x.rung)).toEqual(['ALL']);
  });

  it('makes nothing for an empty position', () => {
    expect(rungSpecs(base, 0n)).toEqual([]);
  });

  it('sorts a group ALL first', () => {
    const sorted = byRung([{ rung: 'QUARTER' as const }, { rung: 'ALL' as const }, { rung: 'HALF' as const }]);
    expect(sorted.map((x) => x.rung)).toEqual(['ALL', 'HALF', 'QUARTER']);
  });
});
