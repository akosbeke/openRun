import type { Request } from './http.js';
import { accountText, cleanLocale, keepLanguage, pageLocale, pageText } from './language.js';
import { setUpAdmin, startTestServer } from './test-helpers.js';

const request = (query = '', accept?: string) =>
  ({
    query: new URLSearchParams(query),
    headers: accept === undefined ? {} : { 'accept-language': accept },
  }) as Request;

describe('cleanLocale', () => {
  it.each([
    ['hu', 'hu'],
    ['hu-HU', 'hu-HU'],
    ['HU-hu', 'hu-HU'],
    ['en-419', 'en-419'],
    ['sr-latn-rs', 'sr-Latn-RS'],
  ])('writes %s as %s', (raw, expected) => {
    expect(cleanLocale(raw)).toBe(expected);
  });

  it.each([
    undefined,
    null,
    3,
    ['hu'],
    '',
    ' ',
    '*',
    'hu_HU',
    'hu HU',
    '<b>hu</b>',
    'hu\r\nx',
    `en-${'abcdefgh-'.repeat(4)}abcdefgh`,
    'x'.repeat(100_000),
  ])('refuses %j', (raw) => {
    expect(cleanLocale(raw)).toBeUndefined();
  });
});

describe('the language of a page', () => {
  it.each([
    ['hu-HU', 'hu-HU'],
    ['fr-FR,hu;q=0.5', 'hu'],
    ['en;q=0.5, hu-RO;q=0.9', 'hu-RO'],
    ['en ; q=0.2 , hu ; Q=0.3', 'hu'],
    ['hu;q=0, en-IE;q=0.1', 'en-IE'],
    ['*, hu;q=0.1', 'hu'],
    ['hu;q=x, en', 'en'],
    ['<b>, ;;;, q=1, hu', 'hu'],
  ])('is the most wanted one Plan Says Run has: %s gives %s', (accept, locale) => {
    expect(pageLocale(request('', accept))).toBe(locale);
  });

  it.each([undefined, '', '*', 'fr-FR,es;q=0.8', ';q=,,', `${'fr,'.repeat(100_000)}hu`])(
    'is English when the browser names none of ours: %.20s',
    (accept) => {
      expect(pageLocale(request('', accept))).toBeUndefined();
      expect(pageText(request('', accept)).language).toBe('en');
    },
  );

  it('is what the connect address asks for, before the browser’s', () => {
    expect(pageLocale(request('ui_locales=hu-HU', 'en-US'))).toBe('hu-HU');
    expect(pageLocale(request('ui_locales=fr+hu+en', 'en-US'))).toBe('hu');
  });

  it('is found in the page to go to after signing in, which the page’s own comes before', () => {
    const next = `next=${encodeURIComponent('/authorize?state=1&ui_locales=hu-HU')}`;
    expect(pageLocale(request(next, 'en-US'))).toBe('hu-HU');
    expect(pageLocale(request(`ui_locales=en-IE&${next}`, 'hu'))).toBe('en-IE');
    expect(pageLocale(request('next=%2Faccount', 'hu'))).toBe('hu');
  });

  it.each(['fr', '', '<script>', '%', 'x'.repeat(100_000)])(
    'follows the browser when the address asks for nothing we have: %.20s',
    (asked) => {
      expect(pageLocale(request(new URLSearchParams({ ui_locales: asked }).toString(), 'hu'))).toBe(
        'hu',
      );
    },
  );
});

describe('an address of this server', () => {
  it('hands on the language that was asked for, not the browser’s', () => {
    expect(keepLanguage(request('ui_locales=HU-hu', 'en'), '/signin')).toBe(
      '/signin?ui_locales=hu-HU',
    );
    expect(keepLanguage(request('ui_locales=hu'), '/account?done=revoked')).toBe(
      '/account?done=revoked&ui_locales=hu',
    );
    expect(keepLanguage(request('', 'hu'), '/signin')).toBe('/signin');
    expect(keepLanguage(request('ui_locales=%3Cb%3E'), '/signin')).toBe('/signin');
  });
});

it('gives an account its own language and region, and English until one is known', async () => {
  const server = await startTestServer();
  await setUpAdmin(server);
  const textWith = (locale: string | null) => {
    server.db.prepare('UPDATE accounts SET locale = ? WHERE id = 1').run(locale);
    return accountText(server.db, 1);
  };
  expect(textWith(null).language).toBe('en');
  expect(textWith('hu-HU').language).toBe('hu');
  expect(textWith('en-DE').format.distance(5200, 'km')).toBe('5,2 km');
  expect(textWith('en-IE').format.distance(5200, 'km')).toBe('5.2 km');
  // A newer app may know a language this server doesn't: its region still says how to write numbers
  expect(textWith('fr-FR').language).toBe('en');
  expect(textWith('fr-FR').format.distance(5200, 'km')).toBe('5,2 km');
  await server.close();
});
