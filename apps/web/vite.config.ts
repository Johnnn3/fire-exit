import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { commitLabel, type GitInfo } from './commit-label';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** git's view of this folder for the footer's build label (see commit-label.ts) */
function gitInfo(): GitInfo {
  const git = (args: string) => execSync('git ' + args, { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    return { hash: git('rev-parse --short=7 HEAD') || undefined, dirty: git('status --porcelain --untracked-files=no') !== '' };
  } catch {
    return {}; // no git, or no .git folder (a build from an uploaded copy)
  }
}

export default defineConfig({
  plugins: [react(), nodePolyfills({ globals: { Buffer: true } })],
  define: { __COMMIT__: JSON.stringify(commitLabel(process.env, gitInfo)) },
  server: { port: 5173, strictPort: true, fs: { allow: [repoRoot] } },
});
