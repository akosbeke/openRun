import { textFor } from '@plansays/text';
import { expectNoSidewaysScroll, expectStill } from '../e2e/helpers';
import { marker, openExample, readExample } from './helpers';
import { PAGES } from './pages';
import { TOMORROW, expect, setDay, test } from './test';

for (const [language, locale] of [
  ['en', 'en-IE'],
  ['hu', 'hu-HU'],
  ['de', 'de-DE'],
] as const) {
  test.describe(`in ${language}`, () => {
    test.use({ locale });

    test('every page has content and fits a phone and a small computer window', async ({
      page,
    }) => {
      const text = textFor(language);
      await openExample(page);
      const example = await readExample(page);
      for (const [name, demoPage] of Object.entries(PAGES)) {
        if ('exempt' in demoPage) continue;
        await test.step(name, async () => {
          const hash = `#${demoPage.hash(example)}`;
          await page.goto(`/${hash}`);
          for (const shown of demoPage.shows(page, text, example))
            await expect(shown).toBeVisible();
          for (const empty of demoPage.empty(page, text)) await expect(empty).toHaveCount(0);
          if ('check' in demoPage) await demoPage.check(page, text);
          await expectStill(page);
          await expectNoSidewaysScroll(page);
          await page.setViewportSize({ width: 900, height: 800 });
          await expectNoSidewaysScroll(page);
          await page.setViewportSize({ width: 390, height: 844 });
          // Not sent on to another page
          await expect(page).toHaveURL((url) => url.hash.startsWith(hash));
        });
      }
      if (language !== 'en') return;
      await test.step('looking around was no change, so the next day makes it again', async () => {
        await setDay(page, TOMORROW);
        await page.reload();
        await expect.poll(async () => (await marker(page)).day).toBe(TOMORROW);
      });
    });
  });
}
