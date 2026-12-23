import { OFFERED, pickLanguage, textFor, type Text } from '@plansays/text';
import type { Database } from './db.js';
import type { Request } from './http.js';

// The longest tag a system must be able to keep (RFC 5646, section 4.4.1)
const MAX_LOCALE = 35;
// Of a list of languages from a stranger, the part that is read
const MAX_LIST = 1000;
const LANGUAGE_PARAM = 'ui_locales';

/** For the pages that stay English: the admin's and the first setup. */
export const ENGLISH: Text = textFor('en');

/** The canonical language tag, such as "hu-HU"; undefined for anything else. */
export function cleanLocale(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > MAX_LOCALE) return undefined;
  try {
    const [locale] = Intl.getCanonicalLocales(raw);
    return locale !== undefined && locale.length <= MAX_LOCALE ? locale : undefined;
  } catch (e) {
    if (e instanceof RangeError) return undefined;
    throw e;
  }
}

/** The first of the tags in a language Plan Says Run has. */
function firstOffered(tags: readonly string[]): string | undefined {
  for (const tag of tags) {
    const locale = cleanLocale(tag);
    if (locale && OFFERED.some((l) => l === new Intl.Locale(locale).language)) return locale;
  }
  return undefined;
}

const askedBy = (query: URLSearchParams): string | undefined =>
  firstOffered((query.get(LANGUAGE_PARAM) ?? '').slice(0, MAX_LIST).split(' '));

/**
 * The locale a connecting app or assistant asked for: in the page's own address, or in that of the
 * page to go to after signing in.
 */
function askedLocale(req: Request): string | undefined {
  const next = req.query.get('next') ?? '';
  return askedBy(req.query) ?? askedBy(new URLSearchParams(next.slice(next.indexOf('?') + 1)));
}

/** The tags of an Accept-Language header, the most wanted first. */
function byWeight(header: string): string[] {
  return header
    .slice(0, MAX_LIST)
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.split(';').map((p) => p.trim());
      const weight = params.find((p) => /^q=/i.test(p))?.slice(2);
      return { tag, weight: weight === undefined ? 1 : Number(weight) };
    })
    .filter(({ weight }) => weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map(({ tag }) => tag);
}

/** The locale the browser wants most, of those in a language Plan Says Run has. */
export const browserLocale = (req: Request): string | undefined =>
  firstOffered(byWeight(req.headers['accept-language'] ?? ''));

/** The locale a page is shown in, when it is in a language Plan Says Run has. */
export const pageLocale = (req: Request): string | undefined =>
  askedLocale(req) ?? browserLocale(req);

const textOf = (locale: string | null | undefined): Text =>
  locale ? textFor(pickLanguage([locale]), new Intl.Locale(locale).region) : ENGLISH;

export const pageText = (req: Request): Text => textOf(pageLocale(req));

/**
 * An address of this server that hands on the locale asked for. Form addresses carry it too, not a
 * field, so a post refused before its body is read is answered in the right language.
 */
export function keepLanguage(req: Request, path: string): string {
  const locale = askedLocale(req);
  return locale === undefined
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}${LANGUAGE_PARAM}=${locale}`;
}

/** The runner's own text: as their app last said, or their browser at the first sign-in. */
export function accountText(db: Database, accountId: number): Text {
  const row = db.prepare('SELECT locale FROM accounts WHERE id = ?').get(accountId) as
    { locale: string | null } | undefined;
  return textOf(row?.locale);
}
