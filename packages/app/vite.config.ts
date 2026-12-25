import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';
import pkg from '../../package.json' with { type: 'json' };
import { appVersion, gitState } from './scripts/appVersion.ts';
import { demoHosting } from './scripts/demoHosting.ts';

const VERSION = appVersion(
  pkg.version,
  process.env,
  gitState(fileURLToPath(new URL('.', import.meta.url))),
);
const OUT_DIRS: Record<string, string> = { demo: 'dist-demo', server: 'dist-server' };

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'demo' && demoHosting()],
  build: { outDir: OUT_DIRS[mode] ?? 'dist' },
  define: {
    __APP_VERSION__: JSON.stringify(VERSION),
    __DEMO__: JSON.stringify(mode === 'demo'),
    __SERVED__: JSON.stringify(mode === 'server'),
    // A developer's own build: INTERVALS_KEY=1 npm run ios:sync
    __INTERVALS_KEY__: JSON.stringify(process.env.INTERVALS_KEY === '1'),
    // Set by Cloudflare Pages
    __BUILD_ID__: JSON.stringify(process.env.CF_PAGES_COMMIT_SHA ?? 'local'),
  },
  resolve: {
    alias: {
      '@plansays/coach': fileURLToPath(new URL('../coach/src/index.ts', import.meta.url)),
      '@plansays/engine': fileURLToPath(new URL('../engine/src/index.ts', import.meta.url)),
      '@plansays/text': fileURLToPath(new URL('../text/src/index.ts', import.meta.url)),
      '@plansays/training': fileURLToPath(new URL('../training/src/index.ts', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: ['src/test/setup.ts'],
    exclude: [...configDefaults.exclude, 'e2e/**', 'e2e-demo/**', 'e2e-server/**'],
  },
}));
