import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { plannedId } from '@plansays/engine';
import type { IsoDate, PlanRequest, Session } from '@plansays/engine';
import { calendarWords, textFor } from '@plansays/text';
import {
  applyOperation,
  calendarEntries,
  emptyDocument,
  makeOperation,
  type OperationBody,
  type TrainingDocument,
} from '@plansays/training';
import type { AddressInfo } from 'node:net';
import { createApp } from './app.js';
import { calendarLinkMadeAt, makeCalendarLink, removeCalendarLink } from './calendarLink.js';
import { clearTraining, createDocument, updateDocument } from './documents.js';
import { PasswordHasher } from './passwords.js';
import {
  Browser,
  apiGet,
  connectDevice,
  count,
  fastDerive,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from './test-helpers.js';

const TODAY: IsoDate = '2026-12-09';
const NOW = new Date('2026-12-09T10:00:00.000Z');
const LATER = new Date('2026-12-09T11:00:00.000Z');
const ADA = { name: 'Ada', password: 'ada password 1' };
const BO = { name: 'Bo', password: 'bo password 12' };
const REQUEST = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

const apply = (doc: TrainingDocument, body: OperationBody): TrainingDocument =>
  applyOperation(doc, makeOperation(body, { today: TODAY, at: NOW.toISOString() }, [])).doc;
const planned = apply(emptyDocument, {
  op: 'startPlan',
  args: { request: REQUEST, id: 'p1', unit: 'mi' },
});
const sessions: Session[] = planned.chain?.current.plan.weeks.flatMap((w) => w.sessions) ?? [];
const run = sessions.find((s) => s.kind === 'run' && s.date > TODAY);
if (run === undefined) throw new Error('no run');
const timed = apply(planned, {
  op: 'setStartTime',
  args: { planId: 'p1', plannedId: plannedId(run), time: '18:00' },
});

let server: TestServer;
let admin: Browser;
let ada: number;
let bo: number;

const idOf = (name: string) =>
  (server.db.prepare('SELECT id FROM accounts WHERE name = ?').get(name) as { id: number }).id;
const link = (accountId: number, now = NOW) =>
  makeCalendarLink(server.db, new URL(server.url), accountId, now);
const secretOf = (address: string) => /\/calendar\/(.+)\.ics$/.exec(address)?.[1] ?? '';
const linesOf = async (address: string) =>
  (await (await fetch(address)).text()).replaceAll('\r\n ', '').split('\r\n');
const uidsOf = async (address: string) =>
  (await linesOf(address)).filter((l) => l.startsWith('UID:'));

beforeEach(async () => {
  server = await startTestServer({ now: NOW, hasher: new PasswordHasher({ derive: fastDerive }) });
  admin = await setUpAdmin(server);
  await signUpRunner(server, admin, ADA);
  await signUpRunner(server, admin, BO);
  ada = idOf('Ada');
  bo = idOf('Bo');
  createDocument(server.db, ada, planned, NOW);
});

afterEach(async () => {
  await server.close();
});

describe('the calendar address', () => {
  it('is on the server’s own address, and stored only as a hash', () => {
    const address = link(ada);
    expect(address).toMatch(/^http:\/\/localhost:\d+\/calendar\/[\w-]{43}\.ics$/);
    expect(address.startsWith(server.url)).toBe(true);
    const rows = server.db.prepare('SELECT * FROM calendar_links').all();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(secretOf(address));
    expect(calendarLinkMadeAt(server.db, ada)).toBe(NOW.toISOString());
    expect(calendarLinkMadeAt(server.db, bo)).toBeUndefined();
  });

  it('gives the sessions in the runner’s language, unit and time zone', async () => {
    updateDocument(server.db, ada, timed, 1, LATER);
    const key = await connectDevice(server, { ...ADA, deviceName: 'iPhone' });
    const synced = await fetch(`${server.url}/api/status`, {
      headers: {
        Authorization: `Bearer ${key}`,
        'PlanSays-Client-Version': '0.6.0',
        'PlanSays-Language': 'hu-HU',
        'PlanSays-Time-Zone': 'Europe/Budapest',
      },
    });
    expect(synced.status).toBe(200);
    const res = await fetch(link(ada));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    const lines = (await res.text()).replaceAll('\r\n ', '').split('\r\n');
    const title = textFor('hu', 'HU').plan.session.nameAndSize(run, 'mi');
    expect(lines).toContain('X-WR-CALNAME:Plan Says Run');
    expect(lines).toContain(`SUMMARY:${title.replaceAll(',', String.raw`\,`)}`);
    expect(lines).toContain(`DTSTART;TZID=Europe/Budapest:${run.date.replaceAll('-', '')}T180000`);
    const entry = calendarEntries(timed).find((e) => e.session.id === run.id);
    const { description = '' } = entry ? calendarWords(entry, 'mi', textFor('hu', 'HU')) : {};
    expect(description).not.toBe('');
    expect(lines).toContain(
      `DESCRIPTION:${description.replace(/[;,]/g, String.raw`\$&`).replaceAll('\n', String.raw`\n`)}`,
    );
    expect(lines).toContain('DTSTAMP:20261209T110000Z');
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(calendarEntries(timed).length);
  });

  it('keeps planned times local until an app told its time zone', async () => {
    updateDocument(server.db, ada, timed, 1, LATER);
    expect(await linesOf(link(ada))).toContain(`DTSTART:${run.date.replaceAll('-', '')}T180000`);
  });

  it('gives each event an id of its account and entry, which a start time leaves as it is', async () => {
    createDocument(server.db, bo, planned, NOW);
    const address = link(ada);
    const uids = await uidsOf(address);
    const entries = calendarEntries(planned);
    expect(uids).toEqual(
      entries.map(({ id }) => {
        const hash = createHash('sha256').update(`${ada}/${id}`).digest('hex');
        return `UID:${hash}@plansays.run`;
      }),
    );
    expect(new Set([...uids, ...(await uidsOf(link(bo)))]).size).toBe(2 * entries.length);
    updateDocument(server.db, ada, timed, 1, LATER);
    expect(await uidsOf(address)).toEqual(uids);
  });

  it.each(['never had training', 'deleted it'])(
    'gives an empty calendar to a runner who %s',
    async (what) => {
      const account = what === 'deleted it' ? ada : bo;
      clearTraining(server.db, account);
      const address = link(account, LATER);
      const res = await fetch(address);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toMatch(/^BEGIN:VCALENDAR\r\n[^]*\r\nEND:VCALENDAR\r\n$/);
      expect(text).not.toContain('VEVENT');
      server.clock.set(new Date('2026-12-10T10:00:00Z'));
      expect((await fetch(address)).headers.get('etag')).toBe(res.headers.get('etag'));
    },
  );

  it('answers HEAD without the calendar', async () => {
    const res = await fetch(link(ada), { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBeTruthy();
    expect(await res.text()).toBe('');
  });
});

describe('a calendar that did not change', () => {
  const ask = (address: string, ifNoneMatch: string) =>
    fetch(address, { headers: { 'If-None-Match': ifNoneMatch } });

  it('is not sent again', async () => {
    const address = link(ada);
    const first = await fetch(address);
    const etag = first.headers.get('etag') ?? '';
    expect(etag).toMatch(/^"[^"]+"$/);
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    server.clock.set(LATER);
    for (const asked of [etag, `W/${etag}`, `"other", W/${etag}`, '*']) {
      const res = await ask(address, asked);
      expect(res.status, asked).toBe(304);
      expect(res.headers.get('etag')).toBe(etag);
      expect(res.headers.get('cache-control')).toBe('private, no-cache');
      expect(res.headers.has('content-length')).toBe(false);
      expect(await res.text()).toBe('');
    }
    expect((await ask(address, '"other"')).status).toBe(200);
  });

  it('is not even read', async () => {
    const address = link(ada);
    const etag = (await fetch(address)).headers.get('etag') ?? '';
    server.db.prepare(`UPDATE documents SET document = '{' WHERE account_id = ?`).run(ada);
    expect((await ask(address, etag)).status).toBe(304);
    expect((await fetch(address)).status).toBe(500);
  });

  it.each([
    ['language', 'locale', 'hu-HU'],
    ['time zone', 'time_zone', 'Asia/Tokyo'],
  ])('is sent again when only the %s changed', async (_what, column, value) => {
    updateDocument(server.db, ada, timed, 1, LATER);
    const address = link(ada);
    const first = await fetch(address);
    server.db.prepare(`UPDATE accounts SET ${column} = ? WHERE id = ?`).run(value, ada);
    const res = await ask(address, first.headers.get('etag') ?? '');
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).not.toBe(first.headers.get('etag'));
    expect(await res.text()).not.toBe(await first.text());
  });

  // A newer version of the server may write the same training another way
  it('is sent again by a server that was started anew', async () => {
    const address = link(ada);
    const etag = (await fetch(address)).headers.get('etag') ?? '';
    const next = createApp({
      config: { publicUrl: new URL(server.url), dataDir: '', port: 0, trustProxy: false },
      db: server.db,
      clock: () => NOW,
      log: () => undefined,
      version: '1.2.3',
    });
    await new Promise<void>((resolve) => next.listen(0, '127.0.0.1', resolve));
    const { port } = next.address() as AddressInfo;
    const res = await ask(`http://127.0.0.1:${port}${new URL(address).pathname}`, etag);
    next.closeAllConnections();
    await new Promise((resolve) => next.close(resolve));
    expect(res.status).toBe(200);
  });

  it('is sent again after a change of the training', async () => {
    const address = link(ada);
    const etag = (await fetch(address)).headers.get('etag') ?? '';
    updateDocument(server.db, ada, timed, 1, LATER);
    const res = await ask(address, etag);
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).not.toBe(etag);
  });
});

describe('an address that does not work', () => {
  it('answers the same 404, whatever the reason', async () => {
    const replaced = link(ada);
    const address = link(ada);
    const removed = link(bo);
    removeCalendarLink(server.db, bo);
    expect(count(server.db, 'calendar_links')).toBe(1);
    const disabledId = idOf('Admin');
    const disabled = link(disabledId);
    expect((await fetch(disabled)).status).toBe(200);
    server.db.prepare('UPDATE accounts SET disabled = 1 WHERE id = ?').run(disabledId);
    expect((await fetch(address)).status).toBe(200);
    for (const gone of [
      replaced,
      removed,
      disabled,
      `${server.url}/calendar/${'a'.repeat(43)}.ics`,
      `${server.url}/calendar/x.ics`,
      address.replace(/\.ics$/, ''),
      `${address}/`,
    ]) {
      const res = await fetch(gone);
      expect(res.status, gone).toBe(404);
      expect(await res.text()).toBe('{"status":"notFound"}');
    }
  });

  it('is one of an account that was deleted', async () => {
    const address = link(ada);
    await admin.get('/admin');
    expect((await admin.post(`/admin/accounts/${ada}/delete`)).status).toBe(303);
    expect((await fetch(address)).status).toBe(404);
    expect(count(server.db, 'calendar_links')).toBe(0);
  });

  it('is one of an account whose password the admin’s link set anew', async () => {
    const address = link(ada);
    const other = link(bo);
    await admin.get('/admin');
    const answer = await admin.post(`/admin/accounts/${ada}/reset`);
    const code = /\/invite\?code=([A-Za-z0-9_-]+)/.exec(await answer.text())?.[1] ?? '';
    expect((await fetch(address)).status).toBe(200);
    const browser = new Browser(server);
    await browser.get(`/invite?code=${code}`);
    expect((await browser.post('/invite', { code, password: 'a new password' })).status).toBe(303);
    expect((await fetch(address)).status).toBe(404);
    expect((await fetch(other)).status).toBe(200);
  });
});

it('keeps its address when the runner changes their password', async () => {
  const address = link(ada);
  const browser = new Browser(server);
  await browser.post('/signin', ADA);
  await browser.get('/account');
  const res = await browser.post('/account/password', {
    current: ADA.password,
    password: 'a new password',
  });
  expect(res.status).toBe(303);
  expect((await new Browser(server).post('/signin', ADA)).status).toBe(401);
  expect((await fetch(address)).status).toBe(200);
});

describe('the log', () => {
  it('has the account, and never the secret', async () => {
    const address = link(ada);
    server.logs.length = 0;
    await fetch(address);
    await fetch(address.replace(/\.ics$/, ''));
    await fetch(`${address}/`);
    await fetch(address, { method: 'POST' });
    await fetch(address.replace('/calendar/', '/Calendar/'));
    removeCalendarLink(server.db, ada);
    await fetch(address);
    expect(server.logs.map(({ status, account }) => ({ status, account }))).toEqual([
      { status: 200, account: ada },
      { status: 404, account: undefined },
      { status: 404, account: undefined },
      { status: 405, account: undefined },
      { status: 404, account: undefined },
      { status: 404, account: undefined },
    ]);
    expect(JSON.stringify(server.logs)).not.toContain(secretOf(address));
  });

  it('names the account of training that cannot be read, without a word of it', async () => {
    const address = link(ada);
    server.db
      .prepare(`UPDATE documents SET document = '{"secret":1}' WHERE account_id = ?`)
      .run(ada);
    server.logs.length = 0;
    expect((await fetch(address)).status).toBe(500);
    expect(server.logs[0]).toMatchObject({ path: '/calendar/…', status: 500, account: ada });
    expect(JSON.stringify(server.logs)).not.toContain('secret');
    expect((await apiGet(server, '/health')).status).toBe(200);
  });
});
