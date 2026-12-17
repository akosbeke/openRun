import { expect, test } from '@playwright/test';
import type { CDPSession, Locator, Page } from '@playwright/test';
import { createRacePlan, dragFinger, frames } from './helpers';

test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 667 } });

// Opens Adjust, then one of its sheets
async function openSheet(page: Page, name: string) {
  await createRacePlan(page);
  await page.getByRole('link', { name: 'Plan', exact: true }).click();
  await page.getByRole('button', { name: 'Adjust plan' }).click();
  await page.getByRole('dialog').getByRole('button', { name }).click();
  const sheet = page.getByRole('dialog', { name });
  await atRest(sheet);
  return { sheet, cdp: await page.context().newCDPSession(page) };
}

// How far the sheet stands below its place, 8 px above the edge of the screen
async function pulledBy(sheet: Locator, px: number) {
  await expect
    .poll(() =>
      sheet.evaluate((el) => [
        Math.round(el.getBoundingClientRect().bottom - innerHeight + 8),
        getComputedStyle(el).opacity,
      ]),
    )
    .toEqual([px, '1']);
}

const atRest = (sheet: Locator) => pulledBy(sheet, 0);

// Rests before it lifts, so it is never a flick
async function drag(
  page: Page,
  cdp: CDPSession,
  from: { x: number; y: number },
  dy: number,
  whileHeld?: () => Promise<void>,
) {
  await dragFinger(cdp, from, { dy, restS: 0.2 }, whileHeld);
  await frames(page);
}

async function middle(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('The target is not on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const scrollTop = (sheet: Locator) => sheet.evaluate((el) => el.scrollTop);

test.describe('a sheet', () => {
  test('is swiped away by its title', async ({ page }) => {
    const { sheet, cdp } = await openSheet(page, 'Going away');
    await drag(page, cdp, await middle(sheet.getByRole('heading')), 200);
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'Adjust plan' }).click();
    await expect(page.getByRole('dialog', { name: 'Adjust your plan' })).toBeVisible();
  });

  test('springs back after a short drag, and the button under the finger is not pressed', async ({
    page,
  }) => {
    const { sheet, cdp } = await openSheet(page, 'Going away');
    const cancel = await middle(sheet.getByRole('button', { name: 'Cancel' }));
    await drag(page, cdp, cancel, 60, () => pulledBy(sheet, 60));
    await atRest(sheet);
    await sheet.getByRole('button', { name: 'Cancel' }).tap();
    await expect(sheet).toBeHidden();
  });

  test('scrolls down and up without closing, then closes from its top', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 520 });
    const { sheet, cdp } = await openSheet(page, 'Add a tune-up race');
    const last = sheet.getByRole('button', { name: 'Cancel' });
    const centre = { x: 187, y: 270 };

    for (let i = 0; i < 3; i++) await drag(page, cdp, centre, -300);
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await scrollTop(sheet)).toBeGreaterThan(50);

    for (let i = 0; i < 3 && (await scrollTop(sheet)) > 0; i++) await drag(page, cdp, centre, 250);
    await expect.poll(() => scrollTop(sheet)).toBe(0);
    await atRest(sheet);

    await drag(page, cdp, await middle(sheet.getByRole('heading')), 200);
    await expect(sheet).toBeHidden();
  });

  test('closes from its grabber while it is scrolled', async ({ page }) => {
    const { sheet, cdp } = await openSheet(page, 'Add a tune-up race');
    await sheet.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await drag(page, cdp, await middle(sheet.getByRole('button', { name: 'Dismiss' })), 200);
    await expect(sheet).toBeHidden();
  });

  test('springs back after a short drag on Dismiss, and closes on a tap', async ({ page }) => {
    const { sheet, cdp } = await openSheet(page, 'Going away');
    const dismiss = sheet.getByRole('button', { name: 'Dismiss' });
    await drag(page, cdp, await middle(dismiss), 60, () => pulledBy(sheet, 60));
    await atRest(sheet);
    await dismiss.tap();
    await expect(sheet).toBeHidden();
  });

  test('shows the focus on Dismiss', async ({ page }) => {
    const { sheet } = await openSheet(page, 'Going away');
    await page.keyboard.press('Tab');
    const dismiss = sheet.getByRole('button', { name: 'Dismiss' });
    await expect(dismiss).toBeFocused();
    const ring = await dismiss.evaluate((el) => getComputedStyle(el, '::before').outlineStyle);
    expect(ring).toBe('solid');
    await page.keyboard.press('Enter');
    await expect(sheet).toBeHidden();
  });

  test('has weekdays that are wide enough to tap on a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 667 });
    const { sheet } = await openSheet(page, 'Change running days');
    const days = sheet.getByRole('group', { name: 'Days you can run' }).getByRole('button');
    await expect(days).toHaveCount(7);
    const widths = await days.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().width),
    );
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(43.99);
  });

  test('keeps the page behind it still', async ({ page }) => {
    const { sheet, cdp } = await openSheet(page, 'Going away');
    const before = await page.evaluate(() => scrollY);
    await drag(page, cdp, await middle(sheet.getByRole('heading')), -250);
    await drag(page, cdp, { x: 187, y: 100 }, -90);
    await page.mouse.move(187, 100);
    const wheeled = page.evaluate(
      () => new Promise((resolve) => window.addEventListener('wheel', resolve, { once: true })),
    );
    await frames(page, 1);
    await page.mouse.wheel(0, 300);
    await wheeled;
    // A page that scrolled would have moved by then
    await frames(page, 10);
    await atRest(sheet);
    expect(await page.evaluate(() => scrollY)).toBe(before);
  });

  test('follows the finger and closes with Reduced Motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { sheet, cdp } = await openSheet(page, 'Going away');
    const title = await middle(sheet.getByRole('heading'));
    await drag(page, cdp, title, 60, () => pulledBy(sheet, 60));
    await atRest(sheet);
    await drag(page, cdp, await middle(sheet.getByRole('heading')), 200);
    await expect(sheet).toBeHidden();
  });
});
