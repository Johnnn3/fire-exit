// The build of src/entry-server.tsx used by prerender.mjs (Node, build time only). It shares the client build's
// build label, so the prerendered footer matches what the browser renders when it hydrates.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import config from './vite.config';

export default defineConfig({
  plugins: [react()],
  define: config.define,
  build: { ssr: 'src/entry-server.tsx', outDir: 'dist-ssr', emptyOutDir: true, copyPublicDir: false },
});
