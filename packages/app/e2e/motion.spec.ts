import type { Page } from '@playwright/test';
import { cont, createRacePlan, expectStep, expectStill, runPanel, scrollY, tab } from './helpers';
import { expect, test } from './test';

// Keeps the running animations of every page change, as "pseudo-element name duration"
async function recordMoves(page: Page) {
  await page.evaluate(() => {
    const moves: string[][] = [];
    Object.assign(window, { moves });
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const transition = start(update);
      void transition.ready.then(
        () =>
          moves.push(
            document.getAnimations().flatMap((a) => {
              const { effect } = a;
              if (!(a instanceof CSSAnimation) || !(effect instanceof KeyframeEffect)) return [];
              if (!effect.pseudoElement?.startsWith('::view-transition')) return [];
              return `${effect.pseudoElement} ${a.animationName} ${effect.getTiming().duration}`;
            }),
          ),
        () => moves.push(['skipped']),
      );
      return transition;
    };
  });
}
const moves = (page: Page) =>
  page.evaluate(() => (window as unknown as { moves: string[][] }).moves);
const nextMove = async (page: Page, count: number) => {
  await expect.poll(async () => (await moves(page)).length).toBe(count);
  return (await moves(page))[count - 1];
};

// A tab fades in: its pictures are on screen and still change
const fading = (page: Page) =>
  page.evaluate(() =>
    document
      .getAnimations()
      .some(
        ({ effect, playState }) =>
          playState === 'running' &&
          effect instanceof KeyframeEffect &&
          effect.pseudoElement?.startsWith('::view-transition'),
      ),
  );

const back = (page: Page) => page.getByRole('link', { name: 'Back to Today', exact: true });

test.describe('page changes', () => {
  test("Today's panel grows into the workout and shrinks back, as the pages slide", async ({
    page,
  }) => {
    await createRacePlan(page);
    await recordMoves(page);

    await runPanel(page).click();
    const opened = await nextMove(page, 1);
    expect(opened).toContain('::view-transition-new(root) page-from-right 280');
    expect(opened).toContainEqual(
      expect.stringMatching(/^::view-transition-group\(session-panel\) .* 320$/),
    );

    await back(page).click();
    const closed = await nextMove(page, 2);
    expect(closed).toContain('::view-transition-old(root) page-to-right 280');
    expect(closed).toContainEqual(
      expect.stringMatching(/^::view-transition-group\(session-panel\) .* 320$/),
    );
  });

  test('setup steps slide in, and Back slides them out', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Start a plan' }).click();
    await expectStep(page, 'kind');
    await expectStill(page);
    await page.getByRole('button', { name: /^Train for a race/ }).click();
    await recordMoves(page);
    await cont(page);
    expect(await nextMove(page, 1)).toContain('::view-transition-new(root) page-from-right 280');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    expect(await nextMove(page, 2)).toContain('::view-transition-old(root) page-to-right 280');
    await expectStep(page, 'kind');
  });

  test('a tab change fades, and the tab bar stays where it is', async ({ page }) => {
    await createRacePlan(page);
    await recordMoves(page);
    const bar = page.getByRole('navigation', { name: 'Main' });
    const before = await bar.boundingBox();
    await tab(page, 'Plan').click();
    const move = await nextMove(page, 1);
    expect(move?.filter((m) => / page-/.test(m) || !/ 150$/.test(m))).toEqual([]);
    expect(move).toContainEqual(expect.stringContaining('::view-transition-new(tabbar)'));
    expect(await bar.boundingBox()).toEqual(before);
  });

  test('with Reduced Motion set while the app is open, pages only fade', async ({ page }) => {
    await createRacePlan(page);
    await recordMoves(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await runPanel(page).click();
    const move = await nextMove(page, 1);
    expect(move?.length).toBeGreaterThan(0);
    expect(move?.filter((m) => /session-panel| page-/.test(m) || !/ 150$/.test(m))).toEqual([]);
  });

  test('browser Back is not animated a second time', async ({ page }) => {
    await createRacePlan(page);
    await recordMoves(page);
    await runPanel(page).click();
    await nextMove(page, 1);
    await page.goBack();
    await expect(runPanel(page)).toBeVisible();
    expect(await moves(page)).toHaveLength(1);
  });

  test('a workout opened and left twice in a row leaves Today as it was', async ({ page }) => {
    // Short, so Today scrolls
    await page.setViewportSize({ width: 390, height: 500 });
    await createRacePlan(page);
    const today = page.url();
    await page.evaluate(() => window.scrollTo(0, 90));
    const before = await scrollY(page);
    expect(before).toBeGreaterThan(50);

    // Each press comes as soon as its target exists, in the middle of the last transition
    await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const press = async (selector: string) => {
        let target = document.querySelector<HTMLElement>(selector);
        while (!target) {
          await frame();
          target = document.querySelector<HTMLElement>(selector);
        }
        target.click();
      };
      for (let i = 0; i < 2; i++) {
        await press('.today [data-session]');
        await press('[aria-label="Back to Today"]');
      }
    });

    await expect(runPanel(page)).toBeVisible();
    await expect(page).toHaveURL(today);
    await expect.poll(() => scrollY(page)).toBe(before);
    await expectStill(page);
    expect(await page.locator('[inert]:not(.week-page)').count()).toBe(0);
    // Playwright clicks only what nothing covers
    await tab(page, 'Plan').click();
    await expect(page).toHaveURL(/#\/plan/);
    await tab(page, 'Today').click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/#\/settings/);
  });
});

for (const pointer of ['mouse', 'finger']) {
  test.describe(`with a ${pointer}`, () => {
    test.use({ hasTouch: pointer === 'finger' });
    test('a tab tapped while another tab still fades in opens', async ({ page }) => {
      await createRacePlan(page);
      const middle = async (name: string) => {
        const box = await tab(page, name).boundingBox();
        if (!box) throw new Error(`The tab ${name} is not shown`);
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      const tap = (at: readonly [number, number]) =>
        pointer === 'finger' ? page.touchscreen.tap(...at) : page.mouse.click(...at);
      const plan = await middle('Plan');
      const activity = await middle('Activity');
      // Far longer than the taps take, so the fade still runs at the second one
      await page.addStyleTag({
        content:
          '::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation-duration: 60s !important; }',
      });
      await tap(plan);
      await expect.poll(() => fading(page)).toBe(true);
      await tap(activity);
      await expect(page).toHaveURL(/#\/activity/);
      await expect(tab(page, 'Activity')).toHaveAttribute('aria-current', 'page');
    });
  });
}
