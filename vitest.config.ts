import { defineConfig } from 'vitest/config';

export default defineConfig({
  // the web app's build label (vite.config.ts defines it for real builds)
  define: { __COMMIT__: JSON.stringify('test') },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/watcher/test/**/*.test.ts', 'apps/web/test/**/*.test.{ts,tsx}', 'test/**/*.test.ts'],
    environment: 'node',
  },
});
