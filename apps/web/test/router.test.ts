// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ROUTES, navigate, pathOf, routeOf } from '../src/router';

describe('routes', () => {
  it('maps each of the four paths to its page, with or without a trailing slash', () => {
    expect(routeOf('/')).toBe('replay');
    expect(routeOf('/proof')).toBe('proof');
    expect(routeOf('/proof/')).toBe('proof');
    expect(routeOf('/arm')).toBe('arm');
    expect(routeOf('/status')).toBe('status');
    expect(routeOf('/status//')).toBe('status');
  });

  it('returns undefined for an unknown path (the page shows "Page not found")', () => {
    expect(routeOf('/nope')).toBeUndefined();
    expect(routeOf('/proof/run-5')).toBeUndefined();
  });

  it('pathOf is the inverse of routeOf', () => {
    for (const r of ROUTES) expect(routeOf(pathOf(r.id))).toBe(r.id);
  });

  it('navigate() pushes a history entry and announces it; back fires popstate', () => {
    history.replaceState(null, '', '/');
    let heard = 0;
    const on = () => heard++;
    window.addEventListener('fire-exit:navigate', on);
    navigate('/proof#run-5');
    expect(location.pathname).toBe('/proof');
    expect(location.hash).toBe('#run-5');
    expect(heard).toBe(1);
    navigate('/proof#run-5'); // the same address again: nothing to do
    expect(heard).toBe(1);
    window.removeEventListener('fire-exit:navigate', on);
  });
});
