import type { Text } from '@openrun/text';
import type { AppDeps } from '../app.js';
import { html, page, type Html } from '../html.js';
import { htmlReply, redirect, type Handler, type Reply, type Request } from '../http.js';
import { ENGLISH, keepLanguage, pageText } from '../language.js';
import { MIN_PASSWORD_LENGTH, PasswordHasherBusyError, type PasswordHasher } from '../passwords.js';
import { RateLimiter, clientAddress, networkOf } from '../rateLimit.js';
import { formTokenMatches, readSession, type Session } from '../sessions.js';

export interface Limits {
  signIn: RateLimiter;
  setup: RateLimiter;
  invite: RateLimiter;
  token: RateLimiter;
  /** Client registrations, kept or refused: 10 an hour per address (IPv6: per /64). */
  register: RateLimiter;
  /**
   * Authorise requests for any client but the app's, which may fetch its document: 30 in 15
   * minutes per address (IPv6: per /64).
   */
  clientLookup: RateLimiter;
}

export interface PageDeps extends AppDeps {
  limits: Limits;
  hasher: PasswordHasher;
}

export function newLimits(): Limits {
  return {
    signIn: new RateLimiter(),
    setup: new RateLimiter(),
    invite: new RateLimiter(),
    token: new RateLimiter(),
    register: new RateLimiter(60, 60 * 60_000),
    clientLookup: new RateLimiter(30),
  };
}

/** A finished answer thrown from a check inside a page handler. */
class Stop extends Error {
  override name = 'Stop';
  constructor(readonly reply: Reply) {
    super('stop');
  }
}

type PageHandler = (req: Request, text: Text) => Reply | Promise<Reply>;

/** Gives a page handler the visitor's language, and lets its checks stop it with an answer. */
export function pageHandler(handler: PageHandler, textOf = pageText): Handler {
  return async (req) => {
    const text = textOf(req);
    try {
      return await handler(req, text);
    } catch (e) {
      if (e instanceof Stop) return e.reply;
      if (e instanceof PasswordHasherBusyError) return busy(text);
      throw e;
    }
  };
}

/** For the pages that stay English whatever the visitor's language. */
export const englishPage = (handler: PageHandler): Handler => pageHandler(handler, () => ENGLISH);

export function stop(reply: Reply): never {
  throw new Stop(reply);
}

export function messagePage(
  { language }: Text,
  status: number,
  { title, text }: { title: string; text: string },
  extra?: Html,
): Reply {
  return htmlReply(
    status,
    page(
      language,
      title,
      html`<main>
        <h1>${title}</h1>
        <p>${text}</p>
        ${extra}
      </main>`,
    ),
  );
}

export const notFound = (text: Text) => messagePage(text, 404, text.server.message.notFound);

export const forbidden = (text: Text) => messagePage(text, 403, text.server.message.refused);

export const busy = (text: Text) => messagePage(text, 503, text.server.message.busy);

/** The minutes a limiter counts tries for. */
export const waitMinutes = (limiter: RateLimiter) => limiter.windowMs / 60_000;

export const tooManyTries = (text: Text, limiter: RateLimiter) =>
  messagePage(text, 429, text.server.message.tooManyTries(waitMinutes(limiter)));

/**
 * Runs a password check counted as a failure until it turns out right, so parallel tries can't
 * pass the limit while their hashes run. A check that didn't run (busy) or was right costs nothing.
 */
export async function attempt<T>(
  limiter: RateLimiter,
  keys: string[],
  now: Date,
  check: () => Promise<T | undefined>,
): Promise<T | undefined> {
  limiter.fail(keys, now);
  let result: T | undefined;
  try {
    result = await check();
  } catch (e) {
    if (e instanceof PasswordHasherBusyError) limiter.refund(keys, now);
    throw e;
  }
  if (result !== undefined) limiter.refund(keys, now);
  return result;
}

export function ipKey(deps: AppDeps, req: Request): string {
  return `ip:${clientAddress(req, deps.config.trustProxy)}`;
}

/** Like ipKey, but an IPv6 address counts as its /64, so one subscriber can't rotate addresses. */
export function networkKey(deps: AppDeps, req: Request): string {
  return `ip:${networkOf(clientAddress(req, deps.config.trustProxy))}`;
}

/** Refuses a post whose Origin is not this server's own address. */
function checkOrigin(deps: AppDeps, req: Request, text: Text): void {
  if (req.headers.origin !== deps.config.publicUrl.origin) stop(forbidden(text));
}

/** A form posted from this server's own pages by a visitor who may be signed out. */
export async function publicForm(
  deps: AppDeps,
  req: Request,
  text: Text,
): Promise<URLSearchParams> {
  checkOrigin(deps, req, text);
  return req.form();
}

/** A form posted by a signed-in account from one of its own pages. */
export async function sessionForm(
  deps: AppDeps,
  req: Request,
  text: Text,
): Promise<{ session: Session; form: URLSearchParams }> {
  checkOrigin(deps, req, text);
  const session = readSession(deps, req) ?? stop(redirect(keepLanguage(req, '/signin')));
  const form = await req.form();
  if (!formTokenMatches(session, form.get('token'))) stop(forbidden(text));
  return { session, form };
}

export function signedIn(deps: AppDeps, req: Request): Session {
  const query = req.query.toString();
  const next = safeNext(query ? `${req.path}?${query}` : req.path);
  return readSession(deps, req) ?? stop(redirect(`/signin?next=${encodeURIComponent(next)}`));
}

/**
 * An address on this server to go to after signing in: one starting with a single `/`, in
 * printable ASCII without a backslash (anything else could leave the server or break the header).
 */
export function safeNext(next: string | null): string {
  return next && /^\/(?![/\\])[\x21-\x7e]*$/.test(next) && !next.includes('\\') ? next : '/account';
}

/** A database id from a path parameter, or a 404. */
export function idParam(req: Request, text: Text): number {
  const value = req.params['id'] ?? '';
  return /^[1-9]\d{0,14}$/.test(value) ? Number(value) : stop(notFound(text));
}

export function formatTime(iso: string | null): string {
  return iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'never';
}

export function tokenField(session: Session): Html {
  return html`<input type="hidden" name="token" value="${session.formToken}" />`;
}

export function errorText(error: string | undefined): Html | undefined {
  return error === undefined ? undefined : html`<p class="error" role="alert">${error}</p>`;
}

/** A one-button form posting to a fixed path of this server. */
export function button(session: Session, action: string, label: string): Html {
  return html`<form method="post" action="${action}" class="inline">
    ${tokenField(session)}
    <button type="submit">${label}</button>
  </form>`;
}

// new: on the pages that create an account, which also say the name is unique
export function nameField({ server }: Text, value = '', { new: creating = false } = {}): Html {
  return html`<label for="name">${server.field.username}</label>
    <input
      id="name"
      name="name"
      type="text"
      value="${value}"
      autocomplete="username"
      ${creating && html`aria-describedby="name-hint"`}
      required
    />
    ${creating && html`<p id="name-hint" class="hint">${server.field.usernameHint}</p>`}`;
}

export function passwordField(
  label: string,
  name: string,
  autocomplete: 'current-password' | 'new-password',
  id = name,
): Html {
  const min = autocomplete === 'new-password' ? MIN_PASSWORD_LENGTH : 1;
  return html`<label for="${id}">${label}</label>
    <input
      id="${id}"
      name="${name}"
      type="password"
      autocomplete="${autocomplete}"
      minlength="${min}"
      required
    />`;
}

export function hidden(name: string, value: string): Html {
  return html`<input type="hidden" name="${name}" value="${value}" />`;
}
