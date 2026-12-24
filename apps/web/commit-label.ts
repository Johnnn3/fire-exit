// The build label in the web app's footer: the short hash of the commit this copy was built from.
// Used by vite.config.ts; tested in test/commit-label.test.ts.
//
// Why this exists: the first hosted copy said "build dev". It was built on Vercel's servers from an uploaded copy
// of the source, which has no .git folder and no commit variable, so the old code fell back to "dev".
// `npm run deploy:web` now builds on your own computer, where git knows the commit (scripts/deploy-web.ts).

export const UNKNOWN_COMMIT = 'unknown';

export interface GitInfo {
  /** `git rev-parse --short=7 HEAD`, undefined when there is no git or no .git folder */
  hash?: string;
  /** true when tracked files differ from that commit */
  dirty?: boolean;
}

/**
 * 1. A host's commit variable: Vercel's VERCEL_GIT_COMMIT_SHA (set only on deployments from a connected Git
 *    repository) or GitHub Actions' GITHUB_SHA.
 * 2. Else git in this folder (a local build), with "-dirty" when tracked files were changed: then no commit
 *    matches the build exactly.
 * 3. Else "unknown".
 */
export function commitLabel(env: Record<string, string | undefined>, git: () => GitInfo): string {
  const fromHost = env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA;
  if (fromHost) return fromHost.slice(0, 7);
  const g = git();
  if (g.hash) return g.hash + (g.dirty ? '-dirty' : '');
  return UNKNOWN_COMMIT;
}

/** Only a clean 7-character hash is linked to its commit on GitHub. */
export const isCommitHash = (label: string) => /^[0-9a-f]{7}$/.test(label);
