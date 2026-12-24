// The web app footer's build label (apps/web/commit-label.ts): the live site once said "build dev" because it was
// built from an uploaded copy with no .git folder and no commit variable.
import { describe, expect, it } from 'vitest';
import { commitLabel, isCommitHash, UNKNOWN_COMMIT } from '../apps/web/commit-label.js';

const noGit = () => ({});
const FULL = '64de551a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e';

describe('commitLabel', () => {
  it('uses the host commit variable first (Vercel Git deployment, GitHub Actions), cut to 7 characters', () => {
    let gitAsked = false;
    expect(commitLabel({ VERCEL_GIT_COMMIT_SHA: FULL }, () => ((gitAsked = true), {}))).toBe('64de551');
    expect(commitLabel({ GITHUB_SHA: FULL }, noGit)).toBe('64de551');
    expect(gitAsked).toBe(false);
  });

  it('else uses git in the folder (the local build that npm run deploy:web uploads)', () => {
    expect(commitLabel({}, () => ({ hash: '64de551', dirty: false }))).toBe('64de551');
  });

  it('marks a build with uncommitted changes: no commit matches it exactly', () => {
    expect(commitLabel({}, () => ({ hash: '64de551', dirty: true }))).toBe('64de551-dirty');
  });

  it('says "unknown" (not "dev") with no variable and no .git folder, the case of the first hosted copy', () => {
    expect(commitLabel({}, noGit)).toBe(UNKNOWN_COMMIT);
    expect(commitLabel({ VERCEL_GIT_COMMIT_SHA: '' }, noGit)).toBe('unknown');
  });

  it('links only a clean 7-character hash to GitHub', () => {
    expect(isCommitHash('64de551')).toBe(true);
    expect(isCommitHash('64de551-dirty')).toBe(false);
    expect(isCommitHash('unknown')).toBe(false);
    expect(isCommitHash('dev')).toBe(false);
  });
});
