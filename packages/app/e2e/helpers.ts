import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// Local calendar date, n days from today, as the YYYY-MM-DD a date input takes
export function isoDaysFromToday(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function cont(page: Page) {
  await page.getByRole('button', { name: 'Continue' }).click();
}

export async function expectStep(page: Page, step: string) {
  await expect(page).toHaveURL(new RegExp(`#/setup/${step}$`));
}

// Presses only the days that are not on yet, so a prefilled answer stays as it is
export async function pickDays(page: Page, group: string, days: readonly string[]) {
  const picker = page.getByRole('group', { name: group, exact: true });
  for (const day of days) {
    const button = picker.getByRole('button', { name: day });
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click();
  }
}

export async function you(page: Page) {
  await page.getByRole('button', { name: /^Regular/ }).click();
  await page
    .getByRole('group', { name: 'Injuries in the last year' })
    .getByRole('button', { name: 'No' })
    .click();
  await cont(page);
}

export async function week(page: Page) {
  await pickDays(page, 'Days you can run', ['Tuesday', 'Thursday', 'Saturday', 'Sunday']);
  await pickDays(page, 'Long run day', ['Sunday']);
  await cont(page);
}

// A recent 10K result and some weekly volume
export async function fitness(page: Page) {
  await page
    .getByRole('group', { name: 'Result distance' })
    .getByRole('button', { name: '10K' })
    .click();
  await page.getByLabel('Time', { exact: true }).fill('52:00');
  await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(-30));
  await page.getByLabel('Weekly km, last 4 wks').fill('30');
  await page.getByLabel('Longest run, km').fill('12');
  await cont(page);
}

export async function start(page: Page) {
  const options = page.getByRole('group', { name: 'Start date' }).getByRole('button');
  await expect(options.first()).toBeVisible();
  await options.and(page.locator(':enabled')).first().click();
  await cont(page);
}

export async function strengthOff(page: Page) {
  await page.getByRole('button', { name: /^Off/ }).click();
  await cont(page);
}

// The step defaults to the recommended style, so Continue is already enabled
export async function style(page: Page) {
  await expect(page.getByRole('button', { name: 'Continue' })).toBeEnabled();
  await cont(page);
}

export async function createPlan(page: Page) {
  await page.getByRole('button', { name: 'Create plan' }).click();
}

const RUN_SEARCH_DAYS = 14;

// Today must show a run session: from the opening day, step forward past rest and strength days to the first run
export async function expectToday(page: Page) {
  await expect(page).toHaveURL(/#\/today/);
  const heading = page.getByRole('heading', { level: 1 });
  const fullWorkout = page.getByRole('link', { name: 'Full workout' });
  await expect(heading).toBeVisible();
  for (let i = 0; i < RUN_SEARCH_DAYS && !(await fullWorkout.isVisible()); i++) {
    const url = page.url();
    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(page).not.toHaveURL(url);
    await expect(heading).toBeVisible();
  }
  await expect(fullWorkout).toBeVisible();
  await expect(heading).not.toHaveText(/^Rest\./);
  await expect(heading).not.toHaveText('');
}

export async function chooseKind(page: Page, label: string) {
  await page.goto('/');
  await expectStep(page, 'kind');
  await page.getByRole('button', { name: new RegExp(`^${label}`) }).click();
  await cont(page);
}

export async function raceStep(page: Page) {
  await expectStep(page, 'race');
  await page.getByLabel('Name').fill('Spring 10K');
  await page.getByLabel('Date', { exact: true }).fill(isoDaysFromToday(84));
  await page.getByRole('group', { name: 'Distance' }).getByRole('button', { name: '10K' }).click();
  await page.getByRole('group', { name: 'Course' }).getByRole('button', { name: 'Flat' }).click();
  await cont(page);
}

export async function createRacePlan(page: Page) {
  await chooseKind(page, 'Train for a race');
  await raceStep(page);
  await you(page);
  await week(page);
  await fitness(page);
  await start(page);
  await strengthOff(page);
  await style(page);
  await expectStep(page, 'preview');
  await createPlan(page);
  await expectToday(page);
}
