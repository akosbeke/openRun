import { createRacePlan, historyEntries, isoDaysFromToday } from './helpers';
import { expect, test } from './test';

test.describe('shortening a session', () => {
  test('a long run is shortened through the preview and keeps its page', async ({ page }) => {
    await createRacePlan(page);
    const id = await page.evaluate((today) => {
      const { plan } = JSON.parse(localStorage.getItem('openrun.plan') ?? '{}');
      const sessions = plan.weeks.flatMap((w: { sessions: unknown[] }) => w.sessions);
      return sessions.find(
        (s: { kind: string; templateId: string; date: string }) =>
          s.kind === 'run' && s.templateId.startsWith('long') && s.date >= today,
      )?.id as string | undefined;
    }, isoDaysFromToday(0));
    if (!id) throw new Error('The plan has no upcoming long run');
    await page.goto(`/#/workout/${encodeURIComponent(id)}`);
    const url = page.url();
    const heading = page.getByRole('heading', { level: 1 });
    const before = await heading.innerText();

    await page.getByRole('button', { name: 'More' }).click();
    await page
      .getByRole('dialog', { name: 'Change this session' })
      .getByRole('button', { name: /^Shorten/ })
      .click();
    const sheet = page.getByRole('dialog', { name: 'Shorten' });
    const length = sheet.getByLabel(/^Length in /);
    const shorter = Math.floor(Number(await length.inputValue()) * 0.7);
    await length.fill(String(shorter));
    await sheet.getByRole('button', { name: 'Preview' }).click();

    const preview = page.getByRole('dialog', { name: 'Proposed change' });
    await expect(preview).toContainText(new RegExp(`Shorten .+ to ${shorter}\\s(km|mi|min)`));
    await preview.getByRole('button', { name: 'Apply' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    expect(page.url()).toBe(url);
    await expect(heading).not.toHaveText(before);
    const size = Number(/([\d.]+)\s(?:km|mi|min)/.exec(await heading.innerText())?.[1]);
    expect(Math.abs(size - shorter)).toBeLessThanOrEqual(1);
    await page.goto('/#/plan');
    await expect(historyEntries(page)).toHaveText(/^Shorten /);
  });
});
