import { configDefaults, defineConfig } from 'vitest/config';
import { hostHeaders } from '../app/scripts/demoHosting.ts';
import { documentPages } from './documentPage.ts';
import { SITE_RULES } from './hosting.ts';

export default defineConfig({
  // A missing page is a 404, not the start page
  appType: 'mpa',
  plugins: [documentPages(), hostHeaders(SITE_RULES)],
  build: {
    // The policy blocks fonts and pictures written into the style sheet
    assetsInlineLimit: 0,
    rolldownOptions: { input: ['index.html', 'features.html', 'privacy.html', '404.html'] },
  },
  test: { globals: true, exclude: [...configDefaults.exclude, 'e2e/**'] },
});
