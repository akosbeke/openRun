import type { AppDeps } from '../app.js';
import { html, page, type Html } from '../html.js';
import { MIN_PASSWORD_LENGTH } from '../passwords.js';
import { htmlReply, redirect, type Handler, type Reply, type Request } from '../http.js';
import { RateLimiter, clientAddress } from '../rateLimit.js';
import { formTokenMatches, readSession, type Session } from '../sessions.js';

export interface Limits {
  signIn: RateLimiter;
  setup: RateLimiter;
  invite: RateLimiter;
}

export interface PageDeps extends AppDeps {
  limits: Limits;
}

export function newLimits(): Limits {
  return { signIn: new RateLimiter(), setup: new RateLimiter(), invite: new RateLimiter() };
}

/** A finished answer thrown from a check inside a page handler. */
class Stop extends Error {
  override name = 'Stop';
  constructor(readonly reply: Reply) {
    super('stop');
  }
}

/** Wraps a page handler so its checks can stop it with an answer. */
export function pageHandler(handler: Handler): Handler {
  return async (req) => {
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof Stop) return e.reply;
      throw e;
    }
  };
}

export function stop(reply: Reply): never {
  throw new Stop(reply);
}

export function messagePage(status: number, title: string, text: string, extra?: Html): Reply {
  return htmlReply(
    status,
    page(
      title,
      html`<main>
        <h1>${title}</h1>
        <p>${text}</p>
        ${extra}
      </main>`,
    ),
  );
}

export const notFound = () =>
  messagePage(404, 'Not found', 'This link does not work: it may be used, expired or mistyped.');

export const forbidden = () =>
  messagePage(
    403,
    'Form refused',
    'This form came from another site or an old page. Go back, reload the page and try again.',
  );

export const tooManyTries = () =>
  messagePage(429, 'Too many tries', 'Wait 15 minutes, then try again.');

export function ipKey(deps: AppDeps, req: Request): string {
  return `ip:${clientAddress(req, deps.config.trustProxy)}`;
}

/** Refuses a post whose Origin is not this server's own address. */
function checkOrigin(deps: AppDeps, req: Request): void {
  if (req.headers.origin !== deps.config.publicUrl.origin) stop(forbidden());
}

/** A form posted from this server's own pages by a visitor who may be signed out. */
export async function publicForm(deps: AppDeps, req: Request): Promise<URLSearchParams> {
  checkOrigin(deps, req);
  return req.form();
}

/** A form posted by a signed-in account from one of its own pages. */
export async function sessionForm(
  deps: AppDeps,
  req: Request,
): Promise<{ session: Session; form: URLSearchParams }> {
  checkOrigin(deps, req);
  const session = readSession(deps, req) ?? stop(redirect('/signin'));
  const form = await req.form();
  if (!formTokenMatches(session, form.get('token'))) stop(forbidden());
  return { session, form };
}

export function signedIn(deps: AppDeps, req: Request): Session {
  return readSession(deps, req) ?? stop(redirect(`/signin?next=${encodeURIComponent(req.path)}`));
}

/** An address on this server to go to after signing in: one starting with a single `/`. */
export function safeNext(next: string | null): string {
  // eslint-disable-next-line no-control-regex
  return next && /^\/(?![/\\])/.test(next) && !/[\u0000-\u001f\u007f\\]/.test(next)
    ? next
    : '/account';
}

/** A database id from a path parameter, or a 404. */
export function idParam(req: Request, name = 'id'): number {
  const value = req.params[name] ?? '';
  return /^[1-9]\d{0,14}$/.test(value) ? Number(value) : stop(notFound());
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

export function nameField(value = ''): Html {
  return html`<label for="name">Sign-in name</label>
    <input id="name" name="name" type="text" value="${value}" autocomplete="username" required />`;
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
