import type { IsoDate } from '@plansays/engine';
import type { Browser, Page } from '@playwright/test';
import { tab } from '../e2e/helpers';
import { expect, skipSplash, test } from '../e2e/test';
import { buildExample } from '../src/demo/example';
import { ACCOUNT } from './account';

const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Berlin' }) as IsoDate;

async function signIn(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL('/signin?next=/');
  await page.getByLabel('Username').fill(ACCOUNT.name);
  await page.getByLabel('Password').fill(ACCOUNT.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/(#.*)?$/);
}

const api = (page: Page, method: 'POST' | 'DELETE', data: unknown) =>
  page.request.fetch('/api/document', {
    method,
    data,
    headers: { Origin: new URL(page.url()).origin, 'PlanSays-Client-Version': '0.6.0' },
  });

// The example runner's training in place of what the account has, as a phone replaces it
async function giveTraining(page: Page) {
  const { doc, tracks } = buildExample({ today, unit: 'km' });
  expect((await api(page, 'DELETE', { confirm: 'delete' })).status()).toBe(204);
  const parsed = Object.fromEntries([...tracks].map(([id, json]) => [id, JSON.parse(json)]));
  expect((await api(page, 'POST', { document: doc, tracks: parsed })).status()).toBe(201);
}

async function secondBrowser(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await skipSplash(context);
  const page = await context.newPage();
  await signIn(page);
  return page;
}

const stored = (page: Page) =>
  page.evaluate(async () => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    databases: (await indexedDB.databases()).length,
  }));

const openSettings = (page: Page) => page.goto('/#/settings');
const chooseMiles = (page: Page) => page.getByRole('button', { name: 'miles' }).click();

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await signIn(page);
  // An open app loads again by itself when its training is replaced
  await page.goto('/account');
  await giveTraining(page);
  problems.length = 0;
  await page.getByRole('link', { name: 'Open Plan Says Run' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  expect(problems).toEqual([]);
});

test("shows the server's training and a run with its heart rate, and keeps none of it", async ({
  page,
}) => {
  await tab(page, 'Activity').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible();
  const track = page.waitForResponse(/\/api\/tracks\//);
  await page.goto('/#/activities');
  await page.getByRole('main').getByRole('link').nth(1).click();
  expect((await track).status()).toBe(200);
  expect(await stored(page)).toEqual({ local: [], session: [], databases: 0 });
});

test('a change in one browser reaches another that is open', async ({ page, browser }) => {
  const other = await secondBrowser(browser);
  await openSettings(other);
  await openSettings(page);
  const sent = page.waitForResponse(
    (r) => r.url().endsWith('/api/operations') && r.request().method() === 'POST',
  );
  await chooseMiles(page);
  expect((await sent).status()).toBe(200);
  // As when the runner comes back to the tab
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await other.goto('/#/today');
  await expect(other.getByRole('link', { name: /\d mi\b/ })).toBeVisible();
  await other.context().close();
});

test('signing out elsewhere sends the page to the sign-in page', async ({ page }) => {
  await openSettings(page);
  await page.getByRole('link', { name: /Account page/ }).click();
  await expect(page).toHaveURL(/\/account\?ui_locales=en/);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/signin/);
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL('/signin?next=/');
});

test('says so when a change cannot be sent, and sends it once the server is back', async ({
  page,
  context,
}) => {
  await openSettings(page);
  await context.setOffline(true);
  await chooseMiles(page);
  // The offer to change the plan's unit too
  await page.keyboard.press('Escape');
  await expect(page.getByText(/1 change isn't saved yet/).first()).toBeVisible();
  await context.setOffline(false);
  const sent = page.waitForResponse(
    (r) => r.url().endsWith('/api/operations') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Try again' }).first().click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByText(/isn't saved yet/)).toHaveCount(0);
});
