/// <reference types="node" />
// Writes the website's pictures: a day of the browser demo on a phone, and copies of the README's
// images and the app's icons. Run with Node 24: npm run site:images -w @plansays/app
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturePhone, withDemo } from './demoShot.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SITE = join(ROOT, 'packages/site');

const COPIES = {
  'docs/images/watch.png': 'src/images/watch.png',
  // The picture beside a shared link
  'docs/images/hero.png': 'public/preview.png',
  'packages/app/public/favicon.svg': 'public/favicon.svg',
  'packages/app/public/apple-touch-icon.png': 'public/apple-touch-icon.png',
};

for (const [from, to] of Object.entries(COPIES)) {
  mkdirSync(dirname(join(SITE, to)), { recursive: true });
  copyFileSync(join(ROOT, from), join(SITE, to));
}
await withDemo(async (browser, url) => {
  writeFileSync(join(SITE, 'src/images/phone.png'), await capturePhone(browser, url, 2));
});
