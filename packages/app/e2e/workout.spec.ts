import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createRacePlan, expectStill, pacedQualityRuns } from './helpers';

const NOTCH = 62;

async function addNotch(page: Page) {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: NOTCH } });
}

// Never on a Sunday, so the run has a day left to move to
async function openQualityRun(page: Page) {
  const [run] = await pacedQualityRuns(page);
  if (!run) throw new Error('The plan has no paced quality run');
  await page.goto(`/#/workout/${encodeURIComponent(run.id)}?date=${run.date}`);
}

async function tapTopEdge(button: Locator) {
  const box = await button.boundingBox();
  if (!box) throw new Error('The button is not shown');
  await button.page().mouse.click(box.x + box.width / 2, box.y + 2);
}

test.describe('the top of a workout', () => {
  test('Back and More take taps at their top edge under a notch', async ({ page }) => {
    await createRacePlan(page);
    await addNotch(page);
    await openQualityRun(page);
    const back = page.getByRole('link', { name: 'Back to Today' });
    const top = async () => (await back.boundingBox())?.y ?? 0;
    await expect.poll(top).toBeGreaterThan(NOTCH);
    await expectStill(page);

    await tapTopEdge(page.getByRole('button', { name: 'More' }));
    const sheet = page.getByRole('dialog', { name: 'Move to another day' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    await tapTopEdge(back);
    await expect(page).toHaveURL(/#\/today/);
  });

  test("the title scrolls under a strip in the workout's colour behind the clock", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await createRacePlan(page);
    await addNotch(page);
    await openQualityRun(page);
    await expectStill(page);
    const title = page.getByRole('heading', { level: 1 });
    await title.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top - 20));
    // The strip lets taps through, so a hit test would miss it
    await page.addStyleTag({ content: '.effort-hero::before { pointer-events: auto !important }' });

    const behindClock = () =>
      title.evaluate((el) => {
        const { left, top } = el.getBoundingClientRect();
        return { top, painted: document.elementFromPoint(left + 20, 40)?.className };
      });
    await expect.poll(async () => (await behindClock()).top).toBeCloseTo(20, 0);
    expect((await behindClock()).painted).toBe('effort-hero on-fill');
  });

  test('a warm-up and its pace fit on one line on a small phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await createRacePlan(page);
    await openQualityRun(page);
    // Outside Apple's own browsers the text is in Inter, which is wider and comes with the app
    const loaded = () =>
      page.evaluate(() =>
        [...document.fonts].some((f) => f.family.includes('Inter') && f.status === 'loaded'),
      );
    await expect.poll(loaded).toBe(true);
    for (const name of ['Warm-up', 'Cool-down']) {
      const step = page.locator('.step', { has: page.getByRole('heading', { name }) });
      await expect(step).toContainText('no faster than');
      // Two lines are 44 and 40 px
      const height = await step.locator('.step-name').evaluate((el) => el.clientHeight);
      expect(height).toBeLessThan(30);
      const target = await step.locator('.step-target').evaluate((el) => el.clientHeight);
      expect(target).toBeLessThan(30);
    }
  });
});
