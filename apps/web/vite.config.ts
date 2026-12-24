import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [react(), nodePolyfills({ globals: { Buffer: true } })],
  server: { port: 5173, strictPort: true, fs: { allow: [repoRoot] } },
});
