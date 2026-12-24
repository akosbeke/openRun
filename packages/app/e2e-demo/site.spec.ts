import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { backToPlan, openFromPlan, runPanel, tab } from '../e2e/helpers';
import { DEMO_NOW } from '../scripts/demoShot';
import { openExample } from './helpers';
import { expect, test } from './test';

const found = (match: RegExpExecArray | null, what: string): string[] => {
  if (match === null) throw new Error(`The demo doesn't show ${what}`);
  return match.slice(1);
};

// The figures of the demo that the website shows, under the names in its data-demo attributes
async function demoFigures(page: Page): Promise<Record<string, string>> {
  const figures: Record<string, string> = {};
  const add = (key: string, value = '') => (figures[key] = value);

  for (const [key, date] of [
    ['tue', 'Tuesday 6 April'],
    ['thu', 'Thursday 8 April'],
    ['sat', 'Saturday 10 April'],
    ['sun', 'Sunday 11 April'],
  ] as const) {
    const name = await page.getByRole('button', { name: date }).getAttribute('aria-label');
    add(`${key}-km`, ...found(/ ([\d.]+)\skm/.exec(name ?? ''), date));
  }
  const why = runPanel(page).getByText(/^Easy run: /);
  add('easy-why', (await why.textContent()) ?? '');

  await tab(page, 'Plan').click();
  const weeks = page.getByRole('button', { name: /^Week \d+, [\d.]+\skm/ });
  await expect(weeks).toHaveCount(10);
  for (const week of await weeks.all()) {
    const name = await week.getAttribute('aria-label');
    const [number, km] = found(/^Week (\d+), ([\d.]+)\skm/.exec(name ?? ''), 'a week');
    add(`week-${number}`, km);
  }
  await openFromPlan(page, 'Paces and zones');
  const zones = await page.getByRole('region', { name: 'Pace zones' }).innerText();
  for (const zone of ['Easy', 'Marathon', 'Threshold', 'Interval', 'Repetition'])
    add(
      `pace-${zone.toLowerCase()}`,
      ...found(new RegExp(`${zone}[^\\d]*(\\d+:\\d\\d)`).exec(zones), zone),
    );

  await backToPlan(page);
  await page.getByRole('button', { name: 'Adjust plan' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Not feeling 100%/ }).click();
  await sheet.getByRole('button', { name: 'Preview change' }).click();
  await expect(sheet).toContainText('Not feeling 100% · 5 days');
  const change = (await sheet.innerText()).replace(/\s+/g, ' ');
  const [fromKm, fromStrength, toKm, toStrength] = found(
    /Thu 8 Continuous tempo \+ Strength ([\d.]+) km · (\d+) min .*?Easy run \+ Strength ([\d.]+) km · (\d+) min/.exec(
      change,
    ),
    "Thursday's change",
  );
  add('from-km', fromKm);
  add('from-strength', fromStrength);
  add('to-km', toKm);
  add('to-strength', toStrength);
  // The website says that the other two stay
  expect(change).toMatch(/Tue 6 Easy run 8 km .*?becomes Easy run 8 km/);
  expect(change).toMatch(/Sat 10 Easy run 8 km .*?becomes Easy run 8 km/);
  return figures;
}

// A figure can stand in several places
async function siteFigures(page: Page): Promise<Record<string, string>> {
  const html = await readFile(new URL('../../site/index.html', import.meta.url), 'utf8');
  const all = await page.evaluate(
    (source) =>
      [
        ...new DOMParser()
          .parseFromString(source, 'text/html')
          .querySelectorAll<HTMLElement>('[data-demo]'),
      ].map((el) => [el.dataset['demo'] ?? '', el.textContent.replace(/\s+/g, ' ').trim()]),
    html,
  );
  const figures: Record<string, string> = {};
  for (const [key = '', text = ''] of all) {
    if (figures[key] !== undefined) expect(text, key).toBe(figures[key]);
    figures[key] = text;
  }
  return figures;
}

// If not: correct packages/site/index.html, the heights of its bars in style.css, and the pictures
// with npm run site:images -w @plansays/app
test("the website's figures are the demo's", async ({ page }) => {
  await page.clock.setFixedTime(new Date(DEMO_NOW));
  await openExample(page);
  const site = await siteFigures(page);
  expect(site).toEqual(await demoFigures(page));
});
