import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const ENTRY = '**/src/main.tsx';
const SLOW = 'This is taking longer than usual.';
const FAILED = 'openRun could not start.';

const splash = (page: Page) => page.locator('#splash');
const logo = (page: Page) => page.locator('#splash-logo');
const part = (page: Page, name: string) => logo(page).locator(`[data-part="${name}"]`);
const message = (page: Page) => page.locator('#splash-message');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });

// Opens a page whose app never loads, with its clock stopped, so only runFor moves its timers
async function openSlowly(page: Page) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await page.route(ENTRY, () => {});
  // The page does not finish loading without its script
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.openrunSplash);
}

const lightAnimations = (page: Page) =>
  part(page, 'light').evaluate((light) =>
    light.getAnimations().map(({ effect, playState }) => {
      const { duration, iterations } = effect?.getTiming() ?? {};
      return { playState, duration, endless: iterations === Infinity };
    }),
  );
const LAPS = [{ playState: 'running', duration: 1000, endless: true }];

test('a slow start shows the still logo after 500 ms, then laps', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(499);
  await expect(splash(page)).toHaveAttribute('data-state', 'hidden');
  await expect(logo(page)).toBeHidden();

  await page.clock.runFor(1);
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
  await expect(logo(page)).toBeVisible();
  expect(await lightAnimations(page)).toEqual(LAPS);
  await expect(part(page, 'track')).toHaveCSS('opacity', '0.28');
  await expect(part(page, 'straight')).toHaveCSS('opacity', '0.28');
  await expect(message(page)).toBeEmpty();
});

test('the logo is 200 px wide and in the middle of the screen', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(500);
  expect(await logo(page).boundingBox()).toEqual({ x: 95, y: 322, width: 200, height: 200 });
});

test('the gap in the logo stays open while the light passes it', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(500);
  await part(page, 'light').evaluate((light) => {
    for (const lap of light.getAnimations()) {
      lap.pause();
      lap.currentTime = 600;
    }
  });
  const pixel = (x: number, y: number) =>
    page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: 'css' });
  const background = await pixel(10, 10);
  // The middle of the gap, then the track and the straight beside it, under the light
  expect((await pixel(209, 387)).equals(background)).toBe(true);
  const ink = await pixel(195, 387);
  expect(ink.equals(background)).toBe(false);
  expect((await pixel(220, 387)).equals(ink)).toBe(true);
});

test('a start without the app script says that openRun could not start', async ({ page }) => {
  await page.route(ENTRY, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText(FAILED);
  await expect(tryAgain(page)).toBeVisible();
  await expect(logo(page)).toBeHidden();
  await expect(splash(page)).toHaveAttribute('data-state', 'still');
});

test('after 10 s a slow start says so and keeps running laps', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(9_999);
  await expect(message(page)).toBeEmpty();

  await page.clock.runFor(1);
  await expect(page.getByRole('status')).toContainText(SLOW);
  await expect(tryAgain(page)).toBeVisible();
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
  expect(await lightAnimations(page)).toEqual(LAPS);
  const drawing = await logo(page).boundingBox();
  const text = await message(page).boundingBox();
  if (!drawing || !text) throw new Error('The logo or the message is not shown');
  expect(text.y).toBeGreaterThanOrEqual(drawing.y + drawing.height);
});

test('Try again loads the page again', async ({ page }) => {
  await page.route(ENTRY, (route) => route.abort());
  await page.goto('/');
  await expect(tryAgain(page)).toBeVisible();
  await page.unroute(ENTRY);
  await tryAgain(page).click();
  await expect(page.getByRole('button', { name: /^Train for a race/ })).toBeVisible();
  await expect(splash(page)).toHaveCount(0);
});

test('with Reduce Motion a slow start keeps the logo still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openSlowly(page);
  await page.clock.runFor(500);
  await expect(splash(page)).toHaveAttribute('data-state', 'still');
  await expect(logo(page)).toBeVisible();
  expect(await lightAnimations(page)).toEqual([]);
  await expect(part(page, 'track')).toHaveCSS('opacity', '1');
});

for (const [theme, system, bg, ink] of [
  ['dark', 'light', 'rgb(14, 14, 16)', 'rgb(255, 255, 255)'],
  ['light', 'dark', 'rgb(243, 243, 241)', 'rgb(20, 20, 22)'],
  ['system', 'dark', 'rgb(14, 14, 16)', 'rgb(255, 255, 255)'],
  ['system', 'light', 'rgb(243, 243, 241)', 'rgb(20, 20, 22)'],
] as const) {
  test(`the logo has the colours of the ${theme} theme on a ${system} system`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: system });
    await page.addInitScript((t) => localStorage.setItem('openrun.theme', t), theme);
    await openSlowly(page);
    await page.clock.runFor(500);
    await expect(splash(page)).toHaveCSS('background-color', bg);
    await expect(part(page, 'straight')).toHaveCSS('fill', ink);
  });
}

test('an app that is ready after a message gets the logo back', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(500);
  await page.evaluate(() => window.openrunSplash?.fail());
  await expect(page.getByRole('status')).toContainText(FAILED);
  await expect(logo(page)).toBeHidden();

  await page.evaluate(() => window.openrunSplash?.ready());
  await expect(message(page)).toBeEmpty();
  await expect(logo(page)).toBeVisible();
});

test('once the app is ready, neither time nor an error brings a message', async ({ page }) => {
  await openSlowly(page);
  await page.evaluate(() => {
    window.openrunSplash?.ready();
    // As from a script that does not load: it does not bubble
    document.body.dispatchEvent(new Event('error'));
  });
  await page.clock.runFor(10_000);
  await expect(message(page)).toBeEmpty();
  await expect(splash(page)).toHaveAttribute('data-state', 'hidden');
});

test('in the app the still logo shows at once and reports that it is drawn', async ({ page }) => {
  await page.addInitScript(() => {
    const posted: unknown[] = [];
    const postMessage = (body: unknown) => posted.push(body);
    Object.assign(window, { posted, webkit: { messageHandlers: { splash: { postMessage } } } });
  });
  const posted = () => page.evaluate(() => (window as unknown as { posted: unknown[] }).posted);
  await openSlowly(page);
  await expect(splash(page)).toHaveAttribute('data-state', 'still');
  await expect(logo(page)).toBeVisible();
  expect(await posted()).toEqual([]);
  // Some frames of the stopped clock
  await page.clock.runFor(50);
  expect(await posted()).toEqual(['drawn']);
  await page.clock.runFor(450);
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
});

test('a page told to skip the loading screen has none', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { openrunSkipSplash: true }));
  await page.route(ENTRY, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#root')).toBeAttached();
  await expect(splash(page)).toHaveCount(0);
});
