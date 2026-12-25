/// <reference types="node" />
// A day of the browser demo, for the pictures of the README and the website
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser } from '@playwright/test';

// The example's own today is always an easy run
export const DEMO_NOW = '2027-04-06T09:41:00+02:00';
// Two days later is a run in the panel's orange
const SHOWN_NOW = '2027-04-08T09:41:00+02:00';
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
  // An example with a run logged is kept on the days after, so the shown day can be today
  await page.getByRole('button', { name: 'Log run' }).click();
  const sheet = page.getByRole('dialog', { name: 'Log run' });
  await sheet.getByRole('group', { name: 'Effort' }).getByRole('button', { name: '4' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await sheet.waitFor({ state: 'detached' });
  await page.clock.setFixedTime(new Date(SHOWN_NOW));
  await page.reload();
  await page.getByText('Plan says threshold').waitFor();
  await page.getByRole('heading', { level: 2, name: SHOWN_RUN }).waitFor();
  return page.screenshot({ animations: 'disabled' });
}
