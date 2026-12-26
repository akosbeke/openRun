import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createRacePlan, frames, isoDaysFromToday, runPanel } from './helpers';

const ENTRY = '**/src/main.tsx';
const SLOW = 'This is taking longer than usual.';
const FAILED = "Plan Says Run couldn't start.";

const splash = (page: Page) => page.locator('#splash');
const logo = (page: Page) => page.locator('#splash-logo');
const part = (page: Page, name: string) => logo(page).locator(`[data-part="${name}"]`);
const message = (page: Page) => page.locator('#splash-message');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });

async function stopClock(page: Page) {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
}

async function openWithoutApp(page: Page) {
  await page.route(ENTRY, (route) => route.abort());
  await page.goto('/');
}

// Opens a page whose app never loads, with its clock stopped, so only runFor moves its timers
async function openSlowly(page: Page) {
  await stopClock(page);
  await page.route(ENTRY, () => {});
  // The page does not finish loading without its script
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.plansaysSplash);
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

test('a start without the app script says that Plan Says Run could not start', async ({ page }) => {
  await openWithoutApp(page);
  await expect(page.getByRole('status')).toContainText(FAILED);
  await expect(tryAgain(page)).toBeVisible();
  await expect(logo(page)).toBeHidden();
  await expect(splash(page)).toHaveAttribute('data-state', 'still');
});

test.describe('in Hungarian', () => {
  test.use({ locale: 'hu-HU' });

  test('a failed start is told in the language of the browser', async ({ page }) => {
    await openWithoutApp(page);
    await expect(page.getByRole('status')).toContainText(
      'Nem sikerült elindítani a Plan Says Runt.',
    );
    await expect(page.getByRole('button', { name: 'Újrapróbálás', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'hu');
  });

  test('a failed start is told in the language chosen in the app', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('plansays.language', 'en'));
    await openWithoutApp(page);
    await expect(page.getByRole('status')).toContainText(FAILED);
    await expect(tryAgain(page)).toBeVisible();
  });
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
  await openWithoutApp(page);
  await expect(tryAgain(page)).toBeVisible();
  await page.unroute(ENTRY);
  await tryAgain(page).click();
  await expect(page.getByRole('button', { name: 'Start a plan' })).toBeVisible();
  await expect(splash(page)).toHaveCount(0);
});

test('a second error keeps the button and its focus', async ({ page }) => {
  await openWithoutApp(page);
  await tryAgain(page).focus();
  await page.evaluate(() => document.body.dispatchEvent(new Event('error')));
  await expect(tryAgain(page)).toBeFocused();
});

test('a size that changes as sizes are reported is no failed start', async ({ page }) => {
  await openSlowly(page);
  // As a title does that is fitted again when the window changes before the app is ready
  const told = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        window.addEventListener('error', (e) => resolve(e.message), { once: true });
        const box = document.body.appendChild(document.createElement('div'));
        new ResizeObserver(() => (box.style.height = '10px')).observe(box);
      }),
  );
  expect(told).toContain('ResizeObserver loop');
  await expect(splash(page)).not.toHaveAttribute('data-failed');
  await expect(message(page)).toBeEmpty();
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
    await page.addInitScript((t) => localStorage.setItem('plansays.theme', t), theme);
    await openSlowly(page);
    await page.clock.runFor(500);
    await expect(splash(page)).toHaveCSS('background-color', bg);
    await expect(part(page, 'straight')).toHaveCSS('fill', ink);
  });
}

test('an app that is ready after a message gets the logo back', async ({ page }) => {
  await openSlowly(page);
  await page.clock.runFor(500);
  await page.evaluate(() => window.plansaysSplash?.fail());
  await expect(page.getByRole('status')).toContainText(FAILED);
  await expect(logo(page)).toBeHidden();

  await page.evaluate(() => window.plansaysSplash?.ready());
  await expect(message(page)).toBeEmpty();
  await expect(logo(page)).toBeVisible();
});

test('once the app is ready, neither time nor an error brings a message', async ({ page }) => {
  await openSlowly(page);
  await page.evaluate(() => {
    window.plansaysSplash?.ready();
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
    const postMessage = (body: unknown) => {
      posted.push(body);
      return Promise.resolve('gone');
    };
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
  expect(await page.evaluate(() => window.plansaysSplash?.shown)).toBe('gone');
  await page.clock.runFor(450);
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
});

test('a page told to skip the loading screen has none', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { plansaysSkipSplash: true }));
  await openWithoutApp(page);
  await expect(page.locator('#root')).toBeAttached();
  await expect(splash(page)).toHaveCount(0);
});

interface Seen {
  states: (string | undefined)[];
  // The parts of #splash that moved, with the duration, and 'lap' when a light that was held ends one
  moved: string[];
  transitions: number;
  // As #splash went: the fill of the straight and the title of the page
  fill: string;
  title: string | undefined;
}

// Records the loading screen of the next page loads. hold stops a part as it starts to move, the
// light in the middle of its first lap
async function recordSplash(
  page: Page,
  { inApp = false, hold }: { inApp?: boolean; hold?: 'light' | 'solid' | 'colour' | 'block' } = {},
) {
  await page.addInitScript(
    ([app, stop]) => {
      const record: Seen = { states: [], moved: [], transitions: 0, fill: '', title: undefined };
      Object.assign(window, { seen: record });
      if (app)
        Object.assign(window, { webkit: { messageHandlers: { splash: { postMessage() {} } } } });

      // A held part may stay longer than the ending may take
      const setTimer = window.setTimeout;
      if (stop)
        Object.assign(window, {
          setTimeout: (run: TimerHandler, ms?: number, ...args: unknown[]) =>
            ms === 4000 ? 0 : setTimer(run, ms, ...args),
        });
      if (stop === 'light') {
        const lightOf = ({ target }: Event) =>
          target instanceof SVGElement && target.dataset['part'] === stop ? target : undefined;
        document.addEventListener('animationstart', (e) =>
          lightOf(e)
            ?.getAnimations()
            .forEach((lap) => {
              lap.pause();
              lap.currentTime = 500;
            }),
        );
        document.addEventListener(
          'animationiteration',
          (e) => lightOf(e) && record.moved.push('lap'),
          { capture: true },
        );
      }

      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        const animation = animate.apply(this, args);
        const name = this.id || this.getAttribute('data-part');
        if (this.closest('#splash'))
          record.moved.push(`${name} ${animation.effect?.getTiming().duration}`);
        if (name === stop) animation.pause();
        return animation;
      };
      const startViewTransition = document.startViewTransition;
      document.startViewTransition = function (update) {
        record.transitions++;
        return startViewTransition.call(this, update);
      };

      new MutationObserver((changes) => {
        for (const { type, target, removedNodes } of changes) {
          if (type === 'attributes' && target instanceof HTMLElement && target.id === 'splash')
            record.states.push(target.dataset['state']);
          for (const node of removedNodes) {
            if (!(node instanceof HTMLElement) || node.id !== 'splash') continue;
            record.fill = node.querySelector<SVGElement>('[data-part="colour"]')?.style.fill ?? '';
            record.title = document.querySelector<HTMLElement>('#root h1')?.innerText;
          }
        }
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-state'],
      });
    },
    [inApp, hold] as const,
  );
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
type Rect = Record<'left' | 'top' | 'right' | 'bottom', number>;
const block = (page: Page) => splash(page).locator('[data-part="block"]');

// Opens Today in the app and stops as the block starts to grow
async function openHeldGrowth(page: Page) {
  await createRacePlan(page);
  await recordSplash(page, { inApp: true, hold: 'block' });
  await page.reload();
  await expect(block(page)).toBeAttached();
}

const resume = (held: Locator) =>
  held.evaluate((el) => el.getAnimations().forEach((animation) => animation.play()));

async function expectOpen(page: Page) {
  await expect(splash(page)).toHaveCount(0);
  const inApp = await page.evaluate(() =>
    document
      .getElementById('root')
      ?.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)),
  );
  expect(inApp).toBe(true);
}

// Opens a page with its clock stopped, so a slow machine is as quick as a fast one
async function openQuickly(page: Page) {
  await stopClock(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Some frames
  await page.clock.runFor(100);
}

test('a quick start in a browser shows no logo', async ({ page }) => {
  await recordSplash(page);
  await openQuickly(page);
  await expectOpen(page);
  expect(await seen(page)).toMatchObject({ states: [], moved: [] });
});

test("in the app, the final lap grows into the day's panel", async ({ page }) => {
  await openHeldGrowth(page);

  const at = (time: number) =>
    block(page).evaluate((el, t) => {
      for (const animation of el.getAnimations()) animation.currentTime = t;
      const rectOf = (e: Element | null | undefined) => {
        if (!e) throw new Error('Missing element');
        const { left, top, right, bottom } = e.getBoundingClientRect();
        return { left, top, right, bottom };
      };
      const panel = document.querySelector('.today .effort-panel');
      const { clipPath, backgroundColor } = getComputedStyle(el);
      const insets = clipPath.split('round')[0]?.match(/-?[\d.]+/g) ?? [];
      const [top = 0, right = top, bottom = top, left = right] = insets.map(Number);
      const box = rectOf(el);
      return {
        shown: {
          left: box.left + left,
          top: box.top + top,
          right: box.right - right,
          bottom: box.bottom - bottom,
        },
        colour: backgroundColor,
        clipPath,
        panel: rectOf(panel),
        panelColour: panel && getComputedStyle(panel).backgroundColor,
        panelRadius: panel && getComputedStyle(panel).borderTopLeftRadius,
        straight: rectOf(document.querySelector('#splash [data-part="straight"]')),
      };
    }, time);
  const expectSame = (a: Rect, b: Rect) => {
    for (const side of ['top', 'right', 'bottom'] as const)
      expect(Math.abs(a[side] - b[side])).toBeLessThanOrEqual(1);
  };

  const first = await at(0);
  expectSame(first.shown, first.straight);
  // From the middle of the straight's slanted end
  expect(first.shown.left).toBeGreaterThan(first.straight.left);
  expect(first.shown.left).toBeLessThan(first.straight.left + 8);

  const last = await at(360);
  expectSame(last.shown, last.panel);
  expect(Math.abs(last.shown.left - last.panel.left)).toBeLessThanOrEqual(1);
  expect(last.clipPath).toContain(`round ${last.panelRadius}`);
  expect(last.colour).toBe(last.panelColour);
  expect(last.colour).not.toBe('rgba(0, 0, 0, 0)');

  await resume(block(page));
  await expectOpen(page);
  await expect(runPanel(page)).toHaveCSS('clip-path', 'none');
  expect((await seen(page)).fill).toBe(last.colour);
});

test('a page that opens under the loading screen does so at once', async ({ page }) => {
  await createRacePlan(page);
  const workout = await runPanel(page).getAttribute('href');
  if (!workout) throw new Error('The panel has no link');
  await recordSplash(page, { inApp: true, hold: 'solid' });
  await page.reload();
  await expect.poll(async () => (await seen(page)).moved).toContain('solid 600');
  // As a tapped notification does
  await page.evaluate((hash) => (location.hash = hash), workout);
  await expect(page.locator('.effort-hero')).toBeVisible();
  await resume(part(page, 'solid'));

  await expectOpen(page);
  await expect(page).toHaveURL(/#\/workout\//);
  await expect(page.getByRole('link', { name: 'Back to Today' })).toBeVisible();
  const { moved, transitions, fill } = await seen(page);
  expect(transitions).toBe(0);
  expect(moved.at(-1)).toBe('splash 360');
  expect(moved.join()).not.toContain('block');
  expect(fill).toBe('');
});

test('a panel that goes while the straight fills leaves nothing to grow', async ({ page }) => {
  await createRacePlan(page);
  const workout = await runPanel(page).getAttribute('href');
  if (!workout) throw new Error('The panel has no link');
  await recordSplash(page, { inApp: true, hold: 'colour' });
  await page.reload();
  await expect.poll(async () => (await seen(page)).moved).toContain('colour 260');
  await page.evaluate((hash) => (location.hash = hash), workout);
  await expect(page.locator('.effort-hero')).toBeVisible();
  await expect(runPanel(page)).toHaveCount(0);
  await resume(part(page, 'colour'));

  await expectOpen(page);
  const { moved, fill } = await seen(page);
  expect(fill).not.toBe('');
  expect(moved.at(-1)).toBe('splash 360');
  expect(moved.join()).not.toContain('block');
});

// Opens Today in a browser that loads the app only when the returned function is called
async function openLate(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(ENTRY, async (route) => {
    await released;
    await route.continue();
  });
  await page.reload({ waitUntil: 'commit' });
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
  return release;
}

test('an app that is ready in the middle of a lap lets it end before the final lap', async ({
  page,
}) => {
  await createRacePlan(page);
  await recordSplash(page, { hold: 'light' });
  const loadApp = await openLate(page);
  await page.evaluate(() => {
    const api = window.plansaysSplash;
    if (!api) throw new Error('There is no loading screen');
    const { ready } = api;
    api.ready = () => {
      document.documentElement.dataset['ready'] = '';
      ready();
    };
  });
  loadApp();
  await expect(page.locator('html')).toHaveAttribute('data-ready', '');
  await frames(page, 5);
  expect((await seen(page)).moved).toEqual([]);
  await resume(part(page, 'light'));

  await expectOpen(page);
  const { moved } = await seen(page);
  expect(moved[0]).toBe('lap');
  expect(moved.filter((name) => name === 'lap')).toHaveLength(1);
  const steps = moved.filter((name) => /^(solid 600|colour 260|block 360)$/.test(name));
  expect(steps).toEqual(['solid 600', 'colour 260', 'block 360']);
});

test('a tap on the logo does nothing until the app is ready', async ({ page }) => {
  await createRacePlan(page);
  await recordSplash(page);
  const loadApp = await openLate(page);
  await logo(page).click();
  await frames(page);
  await expect(splash(page)).toHaveAttribute('data-state', 'laps');
  expect(await lightAnimations(page)).toEqual(LAPS);
  expect((await seen(page)).moved).toEqual([]);
  loadApp();

  await expectOpen(page);
  const { moved } = await seen(page);
  expect(moved).toContain('solid 600');
  expect(moved).toContain('block 360');
});

test('on a rest day nothing grows', async ({ page }) => {
  await createRacePlan(page);
  // The plan runs on Tuesday, Thursday, Saturday and Sunday
  const rest = [14, 15, 16, 17, 18, 19, 20]
    .map(isoDaysFromToday)
    .find((date) => new Date(`${date}T12:00:00`).getDay() === 1);
  await recordSplash(page, { inApp: true });
  await page.goto(`/#/today?date=${rest}`);
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: /rest/i })).toBeVisible();
  await expectOpen(page);
  const { moved, fill } = await seen(page);
  expect(moved).toContain('colour 260');
  expect(moved.at(-1)).toBe('splash 360');
  expect(moved.join()).not.toContain('block');
  expect(fill).toBe('');
});

test('a start on setup shows no blank page', async ({ page }) => {
  await recordSplash(page, { inApp: true });
  await page.goto('/');
  await expectOpen(page);
  const title = await page.getByRole('heading', { level: 1 }).innerText();
  expect(title).not.toBe('');
  expect(await seen(page)).toMatchObject({ title });
});

test('a click skips the final lap and presses nothing', async ({ page }) => {
  await openHeldGrowth(page);
  const url = page.url();
  const settings = await page.getByRole('link', { name: 'Settings' }).boundingBox();
  if (!settings) throw new Error('There is no Settings link');
  const at = [settings.x + settings.width / 2, settings.y + settings.height / 2] as const;
  await page.mouse.click(...at);
  await expectOpen(page);
  expect(page.url()).toBe(url);
  // The same click now presses it
  await page.mouse.click(...at);
  await expect(page).toHaveURL(/#\/settings/);
});

test('a key skips the final lap and reaches nothing under it', async ({ page }) => {
  await openHeldGrowth(page);
  await page.keyboard.press('Tab');
  await expectOpen(page);
  await expect(page.locator('a:focus, button:focus')).toHaveCount(0);
});

test('the app opens after the slow message', async ({ page }) => {
  await createRacePlan(page);
  await page.clock.install();
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(ENTRY, async (route) => {
    await released;
    await route.continue();
  });
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.plansaysSplash);
  await page.clock.runFor(10_000);
  await expect(message(page)).toContainText(SLOW);

  release();
  await expectOpen(page);
  await expect(message(page)).toHaveCount(0);
  await expect(runPanel(page)).toBeVisible();
});

test('a failed storage start says so', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (line) => line.type() === 'error' && errors.push(line.text()));
  await page.addInitScript(() => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (this === sessionStorage) throw new TypeError('stored data');
      return getItem.call(this, key);
    };
  });
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText(FAILED);
  await expect(tryAgain(page)).toBeVisible();
  await expect(page.locator('#root')).toBeEmpty();
  expect(errors).toEqual(['Could not start: TypeError']);
});

test('an error page ends the loading screen too', async ({ page }) => {
  await recordSplash(page, { inApp: true });
  await page.addInitScript(() => {
    // With the format stored, only the app itself reads the plan
    localStorage.setItem('plansays.format', '7');
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === 'plansays.plan') throw new TypeError('broken');
      return getItem.call(this, key);
    };
  });
  await page.goto('/');
  await expectOpen(page);
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
});

test('with Reduce Motion the logo only fades', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await createRacePlan(page);
  await recordSplash(page, { inApp: true });
  await page.reload();
  await expectOpen(page);
  const { states, moved } = await seen(page);
  expect(new Set(states)).toEqual(new Set(['still']));
  expect(moved).toEqual(['splash 150']);
});
