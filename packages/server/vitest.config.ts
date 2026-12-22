import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@openrun/coach': fileURLToPath(new URL('../coach/src/index.ts', import.meta.url)),
      '@openrun/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)),
      '@openrun/text': fileURLToPath(new URL('../text/src/index.ts', import.meta.url)),
      '@openrun/training': fileURLToPath(new URL('../training/src/index.ts', import.meta.url)),
    },
  },
  test: { globals: true },
});
