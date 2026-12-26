import { textFor } from '@plansays/text';
import type { Page } from '@playwright/test';
import { expect, test } from './test';
import { DATA, expectFits, open } from './textFit';

test.use({ timezoneId: 'Europe/Berlin', reducedMotion: 'reduce' });
// In the middle of the plan
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-15T12:00:00+01:00')));

// The app as on an iPhone that holds these files and this Keychain entry
const asIPhone = (page: Page, language: string, data: Record<string, unknown>, key?: string) =>
  page.addInitScript(
    ({ spoken, stored, key }) => {
      const files = new Map(stored);
      const keychain = { key };
      type Options = { path?: string; data?: string; from?: string; to?: string; key?: string };
      const missing = () => Object.assign(new Error('missing'), { code: 'OS-PLUG-FILE-0008' });
      const read = (path = '') => {
        const data = files.get(path);
        if (data === undefined) throw missing();
        return data;
      };
      const does: Record<string, (o: Options) => unknown> = {
        readFile: ({ path }) => ({ data: read(path) }),
        readdir: ({ path }) => ({
          files: [...files.keys()]
            .filter((f) => f.startsWith(`${path}/`))
            .map((f) => ({ name: f.slice(`${path}/`.length) })),
        }),
        writeFile: ({ path = '', data = '' }) => void files.set(path, data),
        rename: ({ from = '', to = '' }) => {
          files.set(to, read(from));
          files.delete(from);
        },
        deleteFile: ({ path = '' }) => {
          read(path);
          files.delete(path);
        },
        getKey: () => (keychain.key === undefined ? {} : { key: keychain.key }),
        setKey: ({ key }) => void (keychain.key = key),
        deleteKey: () => void (keychain.key = undefined),
      };
      const plugins = {
        AppSettings: ['region', 'setLanguage', 'setStatusBar'],
        Filesystem: ['readFile', 'readdir', 'writeFile', 'rename', 'deleteFile'],
        ServerConnect: ['getKey', 'setKey', 'deleteKey', 'signIn'],
      };
      Object.assign(window, {
        keychain,
        plansaysSkipWelcome: true,
        plansaysPhone: { languages: [spoken] },
        CapacitorCustomPlatform: { name: 'ios', plugins: {} },
        Capacitor: {
          nativePromise: async (_plugin: string, method: string, options: Options) =>
            does[method]?.(options) ?? {},
          PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
            name,
            methods: methods.map((method) => ({ name: method, rtype: 'promise' })),
          })),
        },
      });
    },
    {
      spoken: language,
      stored: Object.entries(data).map(([name, value]): [string, string] => [
        `plansays/${name}.json`,
        typeof value === 'string' ? value : JSON.stringify(value),
      ]),
      key,
    },
  );

type Event = { id: number; start_date_local: string; name: string; [field: string]: unknown };

// A stand-in for intervals.icu that keeps its calendar, with a workout of the runner's own
async function intervals(page: Page) {
  const site = {
    events: [
      { id: 1, start_date_local: '2026-12-16T00:00:00', name: 'Yoga', type: 'Yoga' },
    ] as Event[],
    status: 200,
    garmin: true,
    upload: true,
    threshold: null as number | null,
    authorization: undefined as string | undefined,
  };
  let next = 100;
  await page.route('https://intervals.icu/**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*, authorization, content-type',
      'access-control-allow-methods': '*',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    site.authorization = request.headers()['authorization'];
    const answer = (json: unknown) => route.fulfill({ status: 200, headers, json });
    if (site.status !== 200) return route.fulfill({ status: site.status, headers, json: {} });
    if (pathname.endsWith('/connections')) {
      return answer({
        garmin_training_connected: site.garmin,
        coros_connected: false,
        suunto_connected: false,
      });
    }
    if (pathname.endsWith('/sport-settings/Run')) {
      site.threshold = (request.postDataJSON() as { threshold_pace: number }).threshold_pace;
      return answer({});
    }
    if (pathname.endsWith('/events')) return answer(site.events);
    if (pathname.endsWith('/events/bulk')) {
      for (const sent of request.postDataJSON() as Event[]) {
        const there = site.events.find((e) => e['external_id'] === sent['external_id']);
        if (there) Object.assign(there, sent);
        else site.events.push({ ...sent, id: next++ });
      }
      return answer([]);
    }
    if (pathname.endsWith('/events/bulk-delete')) {
      const gone = (request.postDataJSON() as Event[]).map(({ id }) => id);
      site.events = site.events.filter((e) => !gone.includes(e.id));
      return answer({});
    }
    return answer({
      icu_garmin_upload_workouts: site.upload,
      coros_upload_workouts: false,
      suunto_upload_workouts: false,
      sportSettings: [{ types: ['Run'], threshold_pace: site.threshold }],
    });
  });
  return site;
}

async function comeBackAfter(page: Page, minutes: number) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(now + minutes * 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}
// Long enough to look again when all was fine
const comeBack = (page: Page) => comeBackAfter(page, 61);
// Long enough for Garmin to have taken or refused what was sent
const laterOn = (page: Page) => comeBackAfter(page, 5);
const goTo = (page: Page, path: string) =>
  page.evaluate((hash) => void (location.hash = hash), `#${path}`);
const heldKey = (page: Page) =>
  page.evaluate(() => (window as unknown as { keychain: { key?: string } }).keychain.key);

test('planned runs go to intervals.icu and leave it again on disconnect', async ({ page }) => {
  const site = await intervals(page);
  await asIPhone(page, 'en', DATA);
  await open(page, '/settings/developer');
  await page.getByLabel('intervals.icu API key').fill('a-test-key');
  await page.getByRole('button', { name: 'Connect with this key' }).click();
  await goTo(page, '/settings/garmin');
  await expect(page.getByText('Checking whether they reach your watch…')).toBeVisible();
  await laterOn(page);
  await expect(page.getByText('Up to date')).toBeVisible();

  const sent = site.events.filter((e) => e['external_id'] !== undefined);
  expect(sent.length).toBeGreaterThan(3);
  await expect(page.getByText(`${sent.length} runs sent`)).toBeVisible();
  expect(sent.every((e) => String(e['external_id']).startsWith('plansays:'))).toBe(true);
  expect(site.threshold).toBeGreaterThan(2);
  expect(site.authorization).toBe(`Basic ${btoa('API_KEY:a-test-key')}`);

  // Refused twice: it is sent once more, and then the page says so
  const refused = sent[1];
  if (!refused) throw new Error('nothing sent');
  refused['push_errors'] = [{ service: 'GARMIN' }];
  await comeBack(page);
  await laterOn(page);
  await expect(page.getByText("1 run didn't reach your watch")).toBeVisible();
  delete refused['push_errors'];
  await laterOn(page);
  await expect(page.getByText('Up to date')).toBeVisible();

  // One the runner deleted there comes back, and nothing is sent twice
  site.events = site.events.filter((e) => e !== sent[0]);
  await comeBack(page);
  await expect.poll(() => site.events.length).toBe(sent.length + 1);

  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect.poll(() => site.events.map((e) => e.name)).toEqual(['Yoga']);
  await expect.poll(() => heldKey(page)).toBeUndefined();
});

for (const language of ['en', 'hu', 'de'] as const)
  test(`the page and rows of Garmin, COROS and Suunto fit, whatever they say: ${language}`, async ({
    page,
  }) => {
    const { garmin, shared } = textFor(language);
    await page.setViewportSize({ width: 375, height: 812 });
    const site = await intervals(page);
    site.threshold = 3.5;
    await asIPhone(
      page,
      language,
      { ...DATA, 'plansays.intervals': { name: 'Internationaler Lauffreund', settings: false } },
      JSON.stringify({ kind: 'token', value: 'a-test-token' }),
    );
    await open(page, '/settings/garmin');
    const says = async (text: string) => {
      await comeBack(page);
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await expectFits(page);
      await page.screenshot({
        path: test.info().outputPath(`${text.replace(/\W+/g, '-')}.png`),
        fullPage: true,
      });
    };
    await expect(page.getByText(garmin.checking)).toBeVisible();
    await expectFits(page);
    await laterOn(page);
    await says(garmin.upToDate);
    site.threshold = null;
    await says(garmin.noThreshold.title);
    site.upload = false;
    await says(garmin.uploadOff.title);
    site.garmin = false;
    await says(garmin.noWatch.title);

    await goTo(page, '/settings');
    await expect(
      page.getByRole('link', { name: `${shared.place.garmin} ${garmin.row.notOnWatch}` }),
    ).toBeVisible();
    await expectFits(page);

    await goTo(page, '/');
    const notice = page.getByRole('link', { name: garmin.stopped });
    await expect(notice).toBeVisible();
    await expectFits(page);
    await notice.click();

    site.status = 503;
    await says(garmin.offline.title);
    site.status = 401;
    await says(garmin.ended.title);
    await page.getByRole('button', { name: garmin.disconnect.action }).click();
    await expect(page.getByRole('dialog')).toContainText(garmin.disconnect.ended);
    await expectFits(page);
    await page.getByRole('button', { name: garmin.disconnect.anyway }).click();
    await says(garmin.removal.left);
  });
