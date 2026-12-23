import { configDefaults, defineConfig } from 'vitest/config';
import { hostHeaders } from '../app/scripts/demoHosting.ts';
import { SITE_RULES } from './hosting.ts';

export default defineConfig({
  // A missing page is a 404, not the start page
  appType: 'mpa',
  plugins: [hostHeaders(SITE_RULES)],
  build: {
    // The policy blocks fonts and pictures written into the style sheet
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', '404.html'] },
  },
  test: { globals: true, exclude: [...configDefaults.exclude, 'e2e/**'] },
});
