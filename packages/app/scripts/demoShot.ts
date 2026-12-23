/// <reference types="node" />
// A day of the browser demo, for the pictures of the README and the website
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from '@playwright/test';

// The example's own today is always an easy run; two days later is a run in the panel's orange
export const DEMO_NOW = '2027-04-06T09:41:00+02:00';
const SHOWN_DAY = /^Thursday 8 April/;
const SHOWN_RUN = /Continuous tempo/;

export async function withDemo(
  run: (browser: Browser, url: string) => Promise<void>,
): Promise<void> {
  // Imported here: Playwright's import fails inside a unit test
  const { chromium } = await import('@playwright/test');
  const { createServer } = await import('vite');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const server = await createServer({ root, mode: 'demo', server: { port: 5182 } });
  const browser = await chromium.launch();
  try {
    await server.listen();
    const url = server.resolvedUrls?.local[0];
    if (url === undefined) throw new Error('The demo has no local address');
    await run(browser, url);
  } finally {
    await browser.close();
    await server.close();
  }
}

export async function capturePhone(browser: Browser, url: string, scale: number): Promise<Buffer> {
  const page = await browser.newPage({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'en-IE',
    timezoneId: 'Europe/Berlin',
  });
  await page.addInitScript(() => Object.assign(window, { plansaysSkipSplash: true }));
  await page.clock.setFixedTime(new Date(DEMO_NOW));
  await page.goto(url);
  await page.getByRole('button', { name: 'Hide', exact: true }).click();
  await page.getByRole('button', { name: SHOWN_DAY }).click();
  await page.getByRole('heading', { level: 2, name: SHOWN_RUN }).waitFor();
  return page.screenshot({ animations: 'disabled' });
}
