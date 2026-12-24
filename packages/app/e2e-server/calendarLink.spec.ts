import { expect, test } from '../e2e/test';
import { ACCOUNT } from './account';

test('makes a calendar link, copies it and removes it', async ({ page }) => {
  // As on a plain http address
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.goto('/signin');
  await page.getByLabel('Username').fill(ACCOUNT.name);
  await page.getByLabel('Password').fill(ACCOUNT.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/account');

  await page.getByRole('button', { name: 'Make a link' }).click();
  const field = page.getByRole('textbox', { name: 'Calendar link' });
  await expect(field).toBeInViewport();
  const address = await field.inputValue();
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByText('Copied', { exact: true })).toBeVisible();
  const other = page.getByLabel('Current password');
  await other.focus();
  await page.keyboard.press('ControlOrMeta+V');
  await expect(other).toHaveValue(address);

  const feed = await page.request.get(address);
  expect(feed.status()).toBe(200);
  expect(await feed.text()).toMatch(/^BEGIN:VCALENDAR\r\n/);

  await page.goto('/account');
  await expect(page.getByText(/^You made a link on /)).toBeVisible();
  await expect(field).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove the link' }).click();
  await expect(page.getByRole('status')).toHaveText('The calendar link no longer works.');
  expect((await page.request.get(address)).status()).toBe(404);
});
