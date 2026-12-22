import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@openrun/coach': fileURLToPath(new URL('../coach/src/index.ts', import.meta.url)),
      '@openrun/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)),
      '@openrun/text': fileURLToPath(new URL('../text/src/index.ts', import.meta.url)),
      '@openrun/training': fileURLToPath(new URL('../training/src/index.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: ['src/test/setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
});
