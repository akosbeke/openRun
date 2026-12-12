import { expect, test } from '@playwright/test';
import { createRacePlan } from './helpers';

test('the treadmill choice of a session survives a reload', async ({ page }) => {
  await createRacePlan(page);
  await page.getByRole('link', { name: 'Full workout' }).click();
  const treadmill = page.getByRole('button', { name: 'Treadmill' });
  await treadmill.click();
  await expect(treadmill).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(treadmill).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Outdoor' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Outdoor' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
