import { expect, test as base } from '@playwright/test';
import type { Page } from '@playwright/test';
import { SITE_RULES } from '../hosting';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const PATHS = ['/', '/features', '/privacy', '/404.html'];
const QUIET = 'rgb(220, 220, 216)';
const REST = 'rgb(98, 98, 106)';
const EASY = 'rgb(109, 187, 154)';
const TEMPO = 'rgb(236, 131, 80)';
const DAY_COLOURS = [REST, EASY, REST, TEMPO, REST, EASY, EASY];

// Every request stays on the site, and the console has no error; a breach of the policy is one
const test = base.extend<{ allowedErrors: RegExp | undefined; quiet: undefined }>({
  allowedErrors: [undefined, { option: true }],
  quiet: [
    async ({ context, baseURL, allowedErrors }, use) => {
      const problems: string[] = [];
      context.on('request', (request) => {
        if (new URL(request.url()).origin !== baseURL) problems.push(request.url());
      });
      context.on('console', (message) => {
        const text = message.text();
        if (message.type() === 'error' && !allowedErrors?.test(text)) problems.push(text);
      });
      await use(undefined);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

const week = (page: Page) => page.getByRole('navigation', { name: 'A training week' });

async function expectNoSidewaysScroll(page: Page) {
  const { content, screen } = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    screen: document.documentElement.clientWidth,
  }));
  expect(content).toBe(screen);
  // Text cut off inside a panel would not make the page scroll
  const cutOff = await page.evaluate(() => {
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const found: string[] = [];
    // Read out only, so clipped on purpose
    const isHidden = (el: Element | null): boolean =>
      el !== null && (getComputedStyle(el).clipPath !== 'none' || isHidden(el.parentElement));
    while (texts.nextNode()) {
      const parent = texts.currentNode.parentElement;
      if (!parent || isHidden(parent)) continue;
      range.selectNodeContents(texts.currentNode);
      const edge = (parent.closest('.panel, .change') ?? document.body).getBoundingClientRect();
      if (range.getBoundingClientRect().right > edge.right) found.push(range.toString());
    }
    return found;
  });
  expect(cutOff).toEqual([]);
}

for (const width of [320, 360, 390, 760, 1280]) {
  test(`fits a screen of ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const path of PATHS) {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    }
  });
}

for (const width of [320, 390, 1280]) {
  test(`fits ${width} px with text at twice the size`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const client = await page.context().newCDPSession(page);
    await client.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
    for (const path of ['/features', '/privacy']) {
      await page.goto(path);
      await expectNoSidewaysScroll(page);
    }
    await page.goto('/');
    const intro = page.getByText('A free and open-source running coach.');
    const size = await intro.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(36);
    await expectNoSidewaysScroll(page);
  });
}

// The window of a laptop's browser, without its tabs and bars
for (const [width, height] of [
  [1512, 835],
  [1440, 765],
  [1280, 650],
  [1366, 625],
] as const) {
  test(`shows the whole week without scrolling in ${width} x ${height} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    for (const link of await week(page).getByRole('link').all())
      await expect(link).toBeInViewport({ ratio: 1 });
  });
}

test('every day of the week leads to its section', async ({ page }) => {
  await page.goto('/');
  const links = week(page).getByRole('link');
  await expect(links).toHaveCount(7);
  for (const [i, day] of DAYS.entries()) {
    await expect(links.nth(i)).toHaveAccessibleName(new RegExp(`^${day}`));
    await links.nth(i).click();
    const section = page.locator('section.day').nth(i);
    await expect(section.locator('.day-name')).toHaveText(day);
    await expect(section.locator('.day-name')).toBeInViewport();
    await expect(section.getByRole('heading', { level: 2 })).toHaveCount(1);
  }
});

test('the days have their full names for a screen reader on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const links = week(page).getByRole('link');
  for (const [i, day] of DAYS.entries())
    await expect(links.nth(i)).toHaveAccessibleName(new RegExp(`^${day} (Rest|.*\\skm)$`));
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shows where the keyboard is on every link, in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const path of PATHS) {
      await page.goto(path);
      const count = await page.getByRole('link').count();
      for (let i = 0; i < count; i++) {
        await page.keyboard.press('Tab');
        const focus = await page.evaluate(() => {
          const el = document.activeElement ?? document.body;
          const { outlineColor, outlineStyle } = getComputedStyle(el);
          const behind = el.parentElement?.closest('.panel') ?? document.body;
          return {
            name: el.textContent,
            isLink: el.matches('a'),
            isSeen:
              outlineStyle === 'solid' && outlineColor !== getComputedStyle(behind).backgroundColor,
          };
        });
        expect(focus).toMatchObject({ isLink: true, isSeen: true });
      }
    }
  });
}

test('leads to every feature without leaving the site', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'See every feature' }).click();
  await expect(page).toHaveURL('/features');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What Plan Says Run does');
  const contents = page.getByRole('navigation', { name: 'Contents' }).getByRole('link');
  const groups = page.getByRole('heading', { level: 2 });
  await expect(groups).toHaveText(await contents.allTextContents());
  for (const link of await contents.all()) {
    await link.click();
    const name = (await link.textContent()) ?? '';
    await expect(page.getByRole('heading', { level: 2, name })).toBeInViewport();
  }
  await page.getByRole('banner').getByRole('link', { name: 'Plan Says Run' }).click();
  await expect(week(page)).toBeVisible();
});

test('leads to its privacy page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacy' }).click();
  await expect(page).toHaveURL('/privacy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy');
});

test("a divider marks its own day in the day's colour", async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const dividers = await page
    .locator('.divider')
    .evaluateAll((all) =>
      all.map((d) => [...d.children].map((el) => getComputedStyle(el).backgroundColor)),
    );
  expect(dividers).toEqual(
    DAY_COLOURS.map((colour, day) => DAYS.map((_, i) => (i === day ? colour : QUIET))),
  );
});

test('the bars of the plan are as high as their kilometres', async ({ page }) => {
  await page.goto('/');
  const weeks = await page.locator('.plan-week').evaluateAll((all) =>
    all.map((el) => ({
      km: Number(el.querySelector('.plan-km')?.textContent),
      height: el.querySelector('.plan-bar')?.getBoundingClientRect().height ?? 0,
    })),
  );
  expect(weeks).toHaveLength(10);
  const highest = Math.max(...weeks.map((w) => w.height));
  const most = Math.max(...weeks.map((w) => w.km));
  for (const { km, height } of weeks)
    expect(Math.abs(height / highest - km / most), `${km} km`).toBeLessThan(0.02);
});

test('the days are letters on a phone and names on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const letters = week(page).locator('.letter');
  await expect(letters).toHaveText(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  await expect(letters.first()).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(letters.first()).toBeHidden();
});

for (const [colorScheme, background] of [
  ['light', 'rgb(243, 243, 241)'],
  ['dark', 'rgb(14, 14, 16)'],
] as const) {
  test(`follows a ${colorScheme} device`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const path of PATHS) {
      await page.goto(path);
      await expect(page.locator('body')).toHaveCSS('background-color', background);
    }
  });
}

test('shows its pictures, and has its own fonts', async ({ page }) => {
  await page.goto('/');
  const pictures = page.getByRole('main').locator('img');
  await expect(pictures).toHaveCount(2);
  for (const picture of await pictures.all()) {
    await expect(picture).toHaveAttribute('alt', /\w/);
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  for (const weight of [400, 600, 700, 800]) {
    const faces = await page.evaluate(
      async (w) => (await document.fonts.load(`${w} 16px Inter`)).map((face) => face.status),
      weight,
    );
    expect(faces, `Inter ${weight}`).toEqual(['loaded']);
  }
});

test('sends its policy', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  for (const [name, value] of Object.entries(SITE_RULES['/*'] ?? {}))
    expect(headers[name.toLowerCase()]).toBe(value);
});

test.describe('a missing address', () => {
  test.use({ allowedErrors: /404/ });

  test('is not the start page, and its page leads there', async ({ page, request }) => {
    expect((await request.get('/no-such-page')).status()).toBe(404);
    await page.goto('/404.html');
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    await page.getByRole('link', { name: 'Go to the start' }).click();
    await expect(week(page)).toBeVisible();
  });
});
