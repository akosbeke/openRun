import { DEFAULT_GRANTS } from '@plansays/coach';
import { MAX_ASSISTANTS, createAssistant } from '../assistants.js';
import {
  ADMIN,
  ASSISTANT_CALLBACK,
  Browser,
  authorizePath,
  connectDevice,
  consentFields,
  createInvite,
  holdableHasher,
  pkcePair,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from '../test-helpers.js';

const START = new Date('2026-12-20T08:00:00Z');
const RUNNER = { name: 'Runner', password: 'runner password' };
const HUNGARIAN = { 'Accept-Language': 'hu-HU,hu;q=0.9,en;q=0.8' };
const GERMAN = { 'Accept-Language': 'de-DE,de;q=0.9' };
const ENGLISH = { 'Accept-Language': 'en-US,en;q=0.9' };

let server: TestServer;
let admin: Browser;

beforeEach(async () => {
  server = await startTestServer({ now: START });
  admin = await setUpAdmin(server);
});

afterEach(async () => {
  await server.close();
});

const locale = (name: string) =>
  (
    server.db.prepare('SELECT locale FROM accounts WHERE name = ?').get(name) as {
      locale: string | null;
    }
  ).locale;

/** The page's status, language and text; a page is never kept by a browser or proxy. */
async function shown(answer: Response) {
  const page = await answer.text();
  expect(answer.headers.get('cache-control')).toBe('no-store');
  return { status: answer.status, lang: /<html lang="([^"]*)"/.exec(page)?.[1], page };
}

/** Where the page's first form is posted to. */
const action = (page: string) => /<form method="post" action="([^"]*)"/.exec(page)?.[1] ?? '';

/** An English browser that posts as the page's form does. */
const english = { headers: ENGLISH };

async function registerAssistant(name?: string): Promise<string> {
  const res = await fetch(`${server.url}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: name, redirect_uris: [ASSISTANT_CALLBACK] }),
  });
  return ((await res.json()) as { client_id: string }).client_id;
}

const assistantPath = (client_id: string, fields: Record<string, string> = {}) =>
  authorizePath(pkcePair().challenge, {
    client_id,
    redirect_uri: ASSISTANT_CALLBACK,
    device_name: null,
    resource: `${server.url}/mcp`,
    ...fields,
  });

describe('a page without a language in its address', () => {
  it('is in the browser’s language', async () => {
    const hungarian = await shown(await new Browser(server).get('/signin', HUNGARIAN));
    expect(hungarian.lang).toBe('hu');
    expect(hungarian.page).toContain('<title>Bejelentkezés · Plan Says Run</title>');
    expect(hungarian.page).toContain('<label for="name">Felhasználónév</label>');
    expect(action(hungarian.page)).toBe('/signin');
    const other = await shown(await new Browser(server).get('/signin', ENGLISH));
    expect(other.lang).toBe('en');
    expect(other.page).toContain('<h1>Sign in</h1>');
  });

  it('answers two browsers at once, each in its own language', async () => {
    const languages = await Promise.all(
      [HUNGARIAN, ENGLISH, HUNGARIAN, ENGLISH].map(async (headers) => {
        const res = await new Browser(server).post(
          '/signin',
          { name: 'x', password: 'y' },
          { headers },
        );
        return (await shown(res)).lang;
      }),
    );
    expect(languages).toEqual(['hu', 'en', 'hu', 'en']);
  });

  it('is so for an invite, with its problems', async () => {
    const code = await createInvite(admin);
    const browser = new Browser(server);
    const form = await shown(await browser.get(`/invite?code=${code}`, HUNGARIAN));
    expect(form.lang).toBe('hu');
    expect(form.page).toContain('<h1>Csatlakozás ehhez a Plan Says Run-szerverhez</h1>');
    expect(form.page).toContain('Jelszó (legalább 10 karakter)');
    const post = async (name: string, password: string) =>
      (await shown(await browser.post('/invite', { code, name, password }, { headers: HUNGARIAN })))
        .page;
    expect(await post('Runner', 'short')).toContain('A jelszó legalább 10 karakter legyen.');
    expect(await post('n'.repeat(65), 'x')).toContain('legfeljebb 64 karakter lehet.');
    expect(await post(ADMIN.name, 'long enough 1')).toContain('már foglalt.');
    const gone = await shown(await browser.get('/invite?code=x', HUNGARIAN));
    expect(gone).toMatchObject({ status: 404, lang: 'hu' });
    expect(gone.page).toContain('<h1>Nem található</h1>');
  });

  it('is so for the account page, with its problems and notices', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    await connectDevice(server, { ...RUNNER, deviceName: '<b>iPhone</b>' });
    const account = await shown(await runner.get('/account', HUNGARIAN));
    expect(account.lang).toBe('hu');
    expect(account.page).toContain('&lt;b&gt;iPhone&lt;/b&gt;, még nem volt használva');
    expect(account.page).toContain('Leválasztás');
    expect((await shown(await runner.get('/account?done=revoked', HUNGARIAN))).page).toContain(
      '<p role="status">Az eszközt leválasztottuk.</p>',
    );
    expect((await shown(await runner.get('/account?done=toString', HUNGARIAN))).page).not.toContain(
      'role="status"',
    );
    const wrong = await runner.post('/account/delete', { password: 'x' }, { headers: HUNGARIAN });
    expect((await shown(wrong)).page).toContain('Hibás jelszó.');
    const deleted = await runner.post(
      '/account/delete',
      { password: RUNNER.password },
      { headers: HUNGARIAN },
    );
    expect((await shown(deleted)).page).toContain('<h1>Fiók törölve</h1>');
  });
});

describe('connecting from an app in Hungarian, in an English browser', () => {
  const connecting = () => authorizePath(pkcePair().challenge, { ui_locales: 'hu-HU' });

  it('stays Hungarian through sign-in to the connect page and its Cancel', async () => {
    await signUpRunner(server, admin, RUNNER);
    const browser = new Browser(server);
    const path = connecting();
    const toSignIn = (await browser.get(path, ENGLISH)).headers.get('location') ?? '';
    const signIn = await shown(await browser.get(toSignIn, ENGLISH));
    expect(signIn.lang).toBe('hu');
    expect(action(signIn.page)).toBe('/signin?ui_locales=hu-HU');

    const wrong = await shown(
      await browser.post(
        action(signIn.page),
        { next: path, ...RUNNER, password: 'wrong' },
        english,
      ),
    );
    expect(wrong).toMatchObject({ status: 401, lang: 'hu' });
    expect(wrong.page).toContain('Hibás felhasználónév vagy jelszó.');
    expect(action(wrong.page)).toBe('/signin?ui_locales=hu-HU');

    const done = await browser.post(action(wrong.page), { next: path, ...RUNNER }, english);
    expect(done.headers.get('location')).toBe(path);
    const connect = await shown(await browser.get(path, ENGLISH));
    expect(connect).toMatchObject({ status: 200, lang: 'hu' });
    expect(connect.page).toContain('<h1>Eszköz csatlakoztatása</h1>');
    expect(connect.page).toContain('<a href="/account?ui_locales=hu-HU">Mégse</a>');
    const pressed = await browser.post(action(connect.page), consentFields(connect.page), english);
    expect(pressed.headers.get('location')).toMatch(/^run\.plansays\.app:\/\/connected\?code=/);
  });

  it('stays Hungarian on every error page of sign-in', async () => {
    const signIn = `/signin?ui_locales=hu-HU`;
    const wrong = { name: 'x', password: 'y', next: connecting() };
    const foreign = await new Browser(server).post(signIn, wrong, {
      ...english,
      origin: 'https://evil.example',
    });
    expect(await shown(foreign)).toMatchObject({ status: 403, lang: 'hu' });
    for (let i = 0; i < 5; i++) await new Browser(server).post(signIn, wrong, english);
    const tooMany = await shown(await new Browser(server).post(signIn, wrong, english));
    expect(tooMany).toMatchObject({ status: 429, lang: 'hu' });
    expect(tooMany.page).toContain('Várj 15 percet');
  });

  it('stays Hungarian when the server is busy', async () => {
    await server.close();
    const held = holdableHasher();
    server = await startTestServer({ now: START, hasher: held.hasher });
    held.hold();
    const post = () =>
      new Browser(server).post('/signin?ui_locales=hu-HU', { name: 'x', password: 'y' }, english);
    const running = [post(), post()];
    await vi.waitFor(() => expect(held.started()).toBe(2));
    expect(await shown(await post())).toMatchObject({ status: 503, lang: 'hu' });
    held.release();
    await Promise.all(running);
  });

  it('stays Hungarian on every error page of the connect page', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const refused = await shown(
      await runner.get(authorizePath('short', { ui_locales: 'hu-HU' }), ENGLISH),
    );
    expect(refused).toMatchObject({ status: 400, lang: 'hu' });
    expect(refused.page).toContain('Kezdd újra a csatlakozást az appban.');

    const connect = await shown(await runner.get(connecting(), ENGLISH));
    const old = { ...consentFields(connect.page), token: 'old' };
    const expired = await shown(await runner.post(action(connect.page), old, english));
    expect(expired).toMatchObject({ status: 403, lang: 'hu' });
    await runner.get(connecting(), ENGLISH);
    const changed = { ...consentFields(connect.page), code_challenge: 'x' };
    const invalid = await shown(await runner.post(action(connect.page), changed, english));
    expect(invalid).toMatchObject({ status: 400, lang: 'hu' });

    const signedOut = await new Browser(server).post(action(connect.page), {}, english);
    expect(signedOut.headers.get('location')).toBe('/signin?ui_locales=hu-HU');
    const again = await shown(await new Browser(server).get('/signin?ui_locales=hu-HU', ENGLISH));
    expect(again.page).toContain('name="next" value="/account?ui_locales=hu-HU"');
  });

  it('stays Hungarian for an assistant that asks for it, up to too many tries', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const id = await registerAssistant('Claude” <b>');
    const asks = { ui_locales: 'fr hu-HU' };
    const consent = await shown(await runner.get(assistantPath(id, asks), ENGLISH));
    expect(consent).toMatchObject({ status: 200, lang: 'hu' });
    expect(consent.page).toContain('edzésadataidat: „Claude” &lt;b&gt;”.');
    expect(consent.page).toContain('<option value="change" selected>Megtekintés és módosítás');
    expect(action(consent.page)).toBe('/authorize?ui_locales=hu-HU');
    const scope = await runner.get(assistantPath(id, { ...asks, scope: 'other' }), ENGLISH);
    expect(await shown(scope)).toMatchObject({ status: 400, lang: 'hu' });
    for (let i = 0; i < 28; i++) await runner.get(assistantPath('unknown'));
    const tooMany = await shown(await runner.get(assistantPath(id, asks), ENGLISH));
    expect(tooMany).toMatchObject({ status: 429, lang: 'hu' });
  });

  it('stays Hungarian when too many assistants are connected, and on to the account page', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const path = assistantPath(await registerAssistant('Claude'), { ui_locales: 'hu-HU' });
    server.db.transaction(() => {
      for (let i = 0; i < MAX_ASSISTANTS; i++) {
        const seeded = { clientId: 'c', name: `A${i}`, grants: DEFAULT_GRANTS, resource: 'r' };
        createAssistant(server.db, { accountId: 2, ...seeded }, START);
      }
    });
    const consent = await shown(await runner.get(path, ENGLISH));
    const answer = { ...consentFields(consent.page), answer: 'connect' };
    const full = await shown(await runner.post(action(consent.page), answer, english));
    expect(full).toMatchObject({ status: 409, lang: 'hu' });
    expect(full.page).toContain('<a href="/account?ui_locales=hu-HU">Fiók</a>');
  });

  it('keeps the language on the account page it was cancelled to', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const id = Number(
      server.db
        .prepare(
          `INSERT INTO devices (account_id, key_hash, name, client, created_at)
           VALUES (2, 'k', 'iPad', 'plansays-app', 'now') RETURNING id`,
        )
        .get()?.['id'],
    );
    const account = await shown(await runner.get('/account?ui_locales=hu-HU', ENGLISH));
    expect(account.lang).toBe('hu');
    const revoke = `/account/devices/${id}/revoke?ui_locales=hu-HU`;
    expect(action(account.page)).toBe(revoke);
    const revoked = await runner.post(revoke, {}, english);
    expect(revoked.headers.get('location')).toBe('/account?done=revoked&ui_locales=hu-HU');
  });

  it('keeps the language in every form and redirect of the account page', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    await connectDevice(server, { ...RUNNER, deviceName: 'iPhone' });
    const seeded = { clientId: 'c', name: 'Claude', grants: DEFAULT_GRANTS, resource: 'r' };
    server.db.transaction(() => createAssistant(server.db, { accountId: 2, ...seeded }, START));
    const actions = (page: string) =>
      [...page.matchAll(/<form method="post" action="([^"]*)"/g)].map((m) => String(m[1]));
    const account = await shown(await runner.get('/account?ui_locales=hu-HU', ENGLISH));
    const [device, assistant, calendar, password, remove, signOut, ...more] = actions(
      account.page,
    ) as [string, string, string, string, string, string];
    expect(more).toEqual([]);
    expect(device).toMatch(/^\/account\/devices\/\d+\/revoke\?ui_locales=hu-HU$/);
    expect(assistant).toMatch(/^\/account\/assistants\/\d+\/revoke\?ui_locales=hu-HU$/);
    expect(calendar).toBe('/account/calendar?ui_locales=hu-HU#calendar');
    expect(password).toBe('/account/password?ui_locales=hu-HU');
    expect(remove).toBe('/account/delete?ui_locales=hu-HU');
    expect(signOut).toBe('/signout?ui_locales=hu-HU');

    const change = { current: RUNNER.password, password: 'another password' };
    const wrong = await shown(await runner.post(password, { ...change, current: 'x' }, english));
    expect(wrong).toMatchObject({ status: 400, lang: 'hu' });
    expect(actions(wrong.page)).toEqual(actions(account.page));
    const made = await shown(await runner.post('/account/calendar?ui_locales=hu-HU', {}, english));
    expect(made).toMatchObject({ status: 200, lang: 'hu' });
    const removeLink = '/account/calendar/remove?ui_locales=hu-HU';
    expect(actions(made.page)).toContain(removeLink);
    const refused = await shown(await runner.post(remove, { password: 'x' }, english));
    expect(refused).toMatchObject({ status: 400, lang: 'hu' });

    const leadsTo = async (path: string, fields = {}) =>
      (await runner.post(path, fields, english)).headers.get('location');
    expect(await leadsTo(assistant)).toBe('/account?done=assistant&ui_locales=hu-HU');
    expect(await leadsTo(device)).toBe('/account?done=revoked&ui_locales=hu-HU');
    expect(await leadsTo(removeLink)).toBe('/account?done=calendar&ui_locales=hu-HU');
    expect(await leadsTo(password, change)).toBe('/account?done=password&ui_locales=hu-HU');
    expect(await leadsTo(signOut)).toBe('/signin?ui_locales=hu-HU');

    const again = new Browser(server);
    await again.post('/signin', { ...RUNNER, password: change.password }, english);
    await again.get('/account?ui_locales=hu-HU', ENGLISH);
    const gone = await shown(await again.post(remove, { password: change.password }, english));
    expect(gone).toMatchObject({ status: 200, lang: 'hu' });
  });

  it('never shows or logs what the address asked for, when it is no language', async () => {
    const bad = '<script>alert(1)</script>';
    const path = `/signin?${new URLSearchParams({ ui_locales: bad }).toString()}`;
    const page = await shown(await new Browser(server).get(path, HUNGARIAN));
    expect(page.lang).toBe('hu');
    expect(page.page).not.toMatch(/script/i);
    await new Browser(server).get('/signin?ui_locales=hu-HU');
    expect(JSON.stringify(server.logs)).not.toMatch(/hu|script/);
  });
});

describe('German', () => {
  it('is on every page of a runner, for a German browser or an app that asks for it', async () => {
    const code = await createInvite(admin);
    const runner = await signUpRunner(server, admin, RUNNER);
    const ui_locales = 'de-DE';
    const pages = await Promise.all([
      new Browser(server).get('/signin', GERMAN),
      new Browser(server).get(`/signin?ui_locales=${ui_locales}`, ENGLISH),
      new Browser(server).get(`/invite?code=${code}`, GERMAN),
      new Browser(server).post('/signin', { name: 'x', password: 'y' }, { headers: GERMAN }),
    ]);
    pages.push(await runner.get('/account', GERMAN));
    pages.push(await runner.get(authorizePath(pkcePair().challenge, { ui_locales }), ENGLISH));
    const assistant = assistantPath(await registerAssistant('Claude'), { ui_locales });
    pages.push(await runner.get(assistant, ENGLISH));
    for (const page of pages) expect((await shown(page)).lang).toBe('de');
  });
});

describe('the calendar link', () => {
  it.each([
    [HUNGARIAN, 'Naptárlink', 'Link létrehozása', 'Másolás', 'Már van linked. Létrehozva: '],
    [
      GERMAN,
      'Kalenderlink',
      'Link erstellen',
      'Kopieren',
      'Du hast schon einen Link. Erstellt: 20. Dez. 2026',
    ],
  ])('is offered in the browser’s language: %j', async (headers, title, make, copy, made) => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const { page } = await shown(await runner.get('/account', headers));
    expect(page).toContain(`>${title}</h2>`);
    expect(page).toContain(make);
    const answer = await shown(await runner.post('/account/calendar', {}, { headers }));
    expect(answer.page).toMatch(new RegExp(`<button[^>]* hidden>\\s*${copy}\\s*</button>`));
    expect((await shown(await runner.get('/account', headers))).page).toContain(made);
  });
});

describe('an assistant that gave no name', () => {
  it('is said to have none, in the runner’s language', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const id = await registerAssistant();
    const path = assistantPath(id);
    const consent = await shown(await runner.get(path, HUNGARIAN));
    expect(consent.page).toContain('Nevet nem adott meg.');
    expect(consent.page).not.toMatch(/Unnamed|nincs ellenőrizve/);
    expect((await shown(await runner.get(path, ENGLISH))).page).toContain(
      'An assistant that gave no name wants to read and change your training.',
    );
    const back = await runner.post('/authorize', {
      ...consentFields(runner.lastPage),
      answer: 'connect',
    });
    expect(back.status).toBe(303);
    server.db.exec(
      `INSERT INTO devices (id, account_id, key_hash, name, client, created_at)
         VALUES (90, 2, 'k', 'Unnamed assistant', 'assistant', '${START.toISOString()}');
       INSERT INTO assistants (device_id, client_id, grants, resource)
         VALUES (90, 'c', '{"plan":"see","runs":"none","fitness":"none","profile":"none","strength":"none"}', 'r')`,
    );
    expect((await shown(await runner.get('/account', HUNGARIAN))).page).toContain(
      'Névtelen asszisztens. Terv: megtekintés.',
    );
    expect((await shown(await runner.get('/account', ENGLISH))).page).toContain(
      'Unnamed assistant. Plan: see.',
    );
  });
});

describe('the admin’s pages in a Hungarian browser', () => {
  it('are English, with their errors', async () => {
    const runner = await signUpRunner(server, admin, RUNNER);
    const page = await shown(await admin.get('/admin', HUNGARIAN));
    expect(page.lang).toBe('en');
    expect(page.page).toContain('<h1>Admin</h1>');
    const link = await admin.post('/admin/invites', {}, { headers: HUNGARIAN });
    expect((await shown(link)).lang).toBe('en');
    await admin.get('/admin');
    const missing = await admin.post('/admin/accounts/x/delete', {}, { headers: HUNGARIAN });
    expect(await shown(missing)).toMatchObject({ status: 404, lang: 'en' });
    await admin.get('/admin');
    const forged = await admin.post('/admin/invites', { token: 'x' }, { headers: HUNGARIAN });
    expect(await shown(forged)).toMatchObject({ status: 403, lang: 'en' });
    expect(await shown(await runner.get('/admin', HUNGARIAN))).toMatchObject({
      status: 404,
      lang: 'en',
    });
  });

  it('are English for the first setup too', async () => {
    await server.close();
    server = await startTestServer({ now: START });
    const browser = new Browser(server);
    const code = server.setupCode;
    const setup = await shown(await browser.get(`/setup?code=${code}`, HUNGARIAN));
    expect(setup.lang).toBe('en');
    expect(setup.page).toContain('Password (at least 10 characters)');
    const short = await browser.post(
      '/setup',
      { code, name: 'A', password: 'x' },
      { headers: HUNGARIAN },
    );
    expect((await shown(short)).page).toContain('Use a password of at least 10 characters.');
    const wrong = await shown(await browser.get('/setup?code=x', HUNGARIAN));
    expect(wrong).toMatchObject({ status: 404, lang: 'en' });
  });
});

describe('the language kept on the account', () => {
  it('is that of the browser at the first sign-in, until an app says', async () => {
    const code = await createInvite(admin);
    const joined = new Browser(server);
    await joined.post('/invite', { code, ...RUNNER }, { headers: HUNGARIAN });
    expect(locale(RUNNER.name)).toBe('hu-HU');
    await new Browser(server).post('/signin', RUNNER, english);
    expect(locale(RUNNER.name)).toBe('hu-HU');
  });

  it('is stored when an account without one signs in', async () => {
    expect(locale(ADMIN.name)).toBeNull();
    await new Browser(server).post('/signin', ADMIN);
    await new Browser(server).post('/signin', ADMIN, { headers: { 'Accept-Language': 'fr-FR' } });
    expect(locale(ADMIN.name)).toBeNull();
    await new Browser(server).post('/signin', { ...ADMIN, password: 'x' }, english);
    expect(locale(ADMIN.name)).toBeNull();
    await new Browser(server).post('/signin?ui_locales=hu-HU', ADMIN, english);
    expect(locale(ADMIN.name)).toBe('en-US');
  });

  it('is never what an assistant’s link asks for', async () => {
    const path = assistantPath(await registerAssistant('Claude'), { ui_locales: 'hu-HU' });
    const browser = new Browser(server);
    const toSignIn = (await browser.get(path, ENGLISH)).headers.get('location') ?? '';
    const signIn = await shown(await browser.get(toSignIn, ENGLISH));
    expect(signIn.lang).toBe('hu');
    await browser.post(action(signIn.page), { next: path, ...ADMIN }, english);
    expect((await shown(await browser.get(path, ENGLISH))).lang).toBe('hu');
    expect(locale(ADMIN.name)).toBe('en-US');
  });
});
