import { textFor } from '@plansays/text';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { expectFits, open } from './textFit';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });

type Answers = { replaceAll?: string; remove?: string };

// The app as on an iPhone without any file yet, which takes every write. The calendar answers, and
// fails with the code in window.calendarFails; the app allows for the plugins that are missing
const asIPhone = (page: Page, language: string) =>
  page.addInitScript((spoken) => {
    const fails: Record<string, string | undefined> = {};
    const answer = async (plugin: string, method: string) => {
      const code = method === 'readFile' ? 'OS-PLUG-FILE-0008' : fails[method];
      if (code !== undefined) throw Object.assign(new Error(code), { code });
      return plugin === 'Filesystem' ? { files: [] } : { authorization: 'authorized' };
    };
    const plugins = {
      AppSettings: ['region', 'setLanguage', 'setStatusBar'],
      CalendarSync: ['status', 'requestAuthorization', 'replaceAll', 'remove'],
      Filesystem: ['readFile', 'readdir', 'writeFile', 'rename', 'deleteFile'],
    };
    Object.assign(window, {
      calendarFails: fails,
      plansaysSkipWelcome: true,
      plansaysPhone: { languages: [spoken] },
      CapacitorCustomPlatform: { name: 'ios', plugins: {} },
      Capacitor: {
        nativePromise: answer,
        PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
          name,
          methods: methods.map((method) => ({ name: method, rtype: 'promise' })),
        })),
      },
    });
  }, language);

// What the plugin answers from now on
const answering = (page: Page, answers: Answers) =>
  page.evaluate(
    (codes) =>
      Object.assign((window as unknown as { calendarFails: object }).calendarFails, {
        replaceAll: undefined,
        remove: undefined,
        ...codes,
      }),
    answers,
  );
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

// The app's own module, which the dev server gives again
const holdStorage = (page: Page) =>
  page.evaluate(async (path) => void (await import(path)).holdStorage(), '/src/lib/storage.ts');

for (const language of ['en', 'hu', 'de'] as const)
  test(`the calendar’s page and row fit, whatever it says: ${language}`, async ({ page }) => {
    const { calendar, shared } = textFor(language);
    await page.setViewportSize({ width: 375, height: 812 });
    await asIPhone(page, language);
    await open(page, '/settings/calendar');
    const row = page.getByRole('switch', { name: calendar.switch });
    const says = async (text: string, on: boolean) => {
      await expect(row).toHaveAccessibleDescription(text);
      await expect(row).toBeChecked({ checked: on });
      await expectFits(page);
    };
    await says(calendar.off, false);
    await row.click();
    await says(calendar.on, true);
    for (const [code, text] of [
      ['notAuthorized', calendar.denied],
      ['restricted', calendar.restricted],
      ['noAccount', calendar.noAccount],
      ['failed', calendar.failed],
    ] as const) {
      await answering(page, { replaceAll: code });
      await comeBack(page);
      await says(text, true);
    }
    await answering(page, { remove: 'failed' });
    await row.click();
    await says(calendar.removeFailed.failed, false);
    for (const [code, text] of [
      ['notAuthorized', calendar.removeFailed.denied],
      ['restricted', calendar.removeFailed.restricted],
    ] as const) {
      await answering(page, { remove: code });
      await comeBack(page);
      await says(text, false);
    }
    await answering(page, { replaceAll: 'calendarGone' });
    await row.click();
    await says(calendar.gone, true);

    // Settings says it in short
    const inSettings = async (value: string, problem: string) => {
      await page.evaluate(() => void (location.hash = '#/settings'));
      const name = `${shared.place.calendar} ${problem} ${value}`;
      await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
      await expectFits(page);
    };
    await inSettings(calendar.row.on, calendar.row.notUpdated);

    // Today says it too, and leads back
    await page.evaluate(() => void (location.hash = '#/'));
    const notice = page.getByRole('link', { name: calendar.notUpdated });
    await expect(notice).toBeVisible();
    await expectFits(page);
    await notice.click();
    await says(calendar.gone, true);

    // The longest line: turned off while storage refuses writes, with a failed removal
    await answering(page, { remove: 'failed' });
    await holdStorage(page);
    await row.click();
    await says(`${calendar.removeFailed.failed} ${calendar.notKept.off}`, false);
    await inSettings(calendar.row.off, calendar.row.notRemoved);
  });
