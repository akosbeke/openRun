import { readFileSync } from 'node:fs';
import { generatePlan, logSession } from '@openrun/engine';
import type { DistanceUnit, Plan } from '@openrun/engine';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { expectNoSidewaysScroll, expectStill, weekDays } from './helpers';

const LONG_NAME = 'Frankfurt Mainova City Marathon and Relay Festival Race 2027';
// The Tuesday of week 20, with a run and strength
const TODAY = '2027-03-16';

const fixture = JSON.parse(
  readFileSync(
    new URL('../../../packages/engine/fixtures/marathon315.json', import.meta.url),
    'utf8',
  ),
);

// 24 weeks, the longest plan, with the first run of this week done
function longPlan(unit: DistanceUnit): Plan {
  const plan = generatePlan({
    ...fixture,
    unit,
    startDate: '2026-11-02',
    race: { ...fixture.race, name: LONG_NAME },
  });
  const run = plan.weeks[19]?.sessions.find((s) => s.kind === 'run');
  if (!run) throw new Error('Week 20 has no run');
  return logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', effort: 3 },
    run.date,
  );
}

// The texts that reach out of their panel, are clipped, or lie over another text
async function badTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const SLACK = 1;
    const bad: string[] = [];
    const placed: { text: string; box: DOMRect }[] = [];
    for (const area of document.querySelectorAll(
      '.screen-header, .panel:has(.chart), .plan-weeks > *',
    )) {
      const edge = area.getBoundingClientRect();
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const text = node.textContent?.trim();
        const parent = node.parentElement;
        if (!text || !parent || parent.closest('.visually-hidden')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (box.width <= SLACK) continue;
          if (box.left < edge.left - SLACK || box.right > edge.right + SLACK)
            bad.push(`outside: ${text}`);
          for (let el: Element | null = parent; el && el !== area; el = el.parentElement) {
            if (getComputedStyle(el).overflowX === 'visible') continue;
            const clip = el.getBoundingClientRect();
            if (box.left < clip.left - SLACK || box.right > clip.right + SLACK)
              bad.push(`clipped: ${text}`);
          }
          for (const { text: other, box: b } of placed) {
            const wide = Math.min(box.right, b.right) - Math.max(box.left, b.left);
            const high = Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top);
            if (wide > SLACK && high > SLACK) bad.push(`overlap: ${other} / ${text}`);
          }
          placed.push({ text, box });
        }
      }
    }
    if (placed.length === 0) throw new Error('No texts found');
    return bad;
  });
}

test.describe('the Plan tab', () => {
  for (const unit of ['km', 'mi'] as const) {
    test(`fits a small phone with a long plan and race name, in ${unit}`, async ({ page }) => {
      const plan = longPlan(unit);
      expect(plan.weeks).toHaveLength(24);
      expect(LONG_NAME).toHaveLength(60);
      await page.setViewportSize({ width: 375, height: 667 });
      await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
      await page.addInitScript(
        ([stored, unitText]) => {
          localStorage.setItem('openrun.plan', stored);
          localStorage.setItem('openrun.unit', unitText);
        },
        [JSON.stringify({ version: 1, plan, history: [] }), unit] as const,
      );
      await page.goto('/#/plan');
      await page.getByRole('button', { name: '19 earlier weeks' }).click();
      await expect(weekDays(page)).toHaveCount(24);
      await expectStill(page);

      await expect(page.locator('.screen-sub')).toContainText(LONG_NAME);
      await expect(weekDays(page).last()).toContainText(LONG_NAME);
      await expect(page.locator('li:has(> [aria-current="date"]) + li')).toContainText('Strength');
      await expect(page.locator('.plan-week-volume').nth(19)).toContainText(' of ');
      await expectNoSidewaysScroll(page);
      expect(await badTexts(page)).toEqual([]);
    });
  }

  test('the back button stands at the first line of a long title', async ({ page }) => {
    const plan = longPlan('km');
    const past = {
      id: 'past',
      plan,
      history: [],
      outcome: 'abandoned',
      archivedAt: `${TODAY}T08:00:00.000Z`,
    };
    await page.setViewportSize({ width: 375, height: 667 });
    await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
    await page.addInitScript(
      ([stored, entry]) => {
        localStorage.setItem('openrun.plan', stored);
        localStorage.setItem('openrun.archive', JSON.stringify(['past']));
        localStorage.setItem('openrun.archive.past', entry);
      },
      [JSON.stringify({ version: 1, plan, history: [] }), JSON.stringify(past)] as const,
    );
    await page.goto('/#/past/past');

    const title = page.getByRole('heading', { level: 1, name: LONG_NAME });
    const lines = await title.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map(({ top, height }) => top + height / 2);
    });
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const button = await page.getByRole('link', { name: 'Back to Plan' }).boundingBox();
    if (!button) throw new Error('The back button is not on the page');
    const offset = button.y + button.height / 2 - (lines[0] ?? NaN);
    expect(Math.abs(offset)).toBeLessThanOrEqual(4);
  });
});
