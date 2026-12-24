import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** The short commit hash shown in the footer: Vercel's or GitHub's build variable, else git, else "dev". */
function commitHash(): string {
  const fromHost = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromHost) return fromHost.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { cwd: repoRoot, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  plugins: [react(), nodePolyfills({ globals: { Buffer: true } })],
  define: { __COMMIT__: JSON.stringify(commitHash()) },
  server: { port: 5173, strictPort: true, fs: { allow: [repoRoot] } },
});
