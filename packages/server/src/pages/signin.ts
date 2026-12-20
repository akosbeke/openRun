import { checkPassword, rateLimitName } from '../accounts.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Router } from '../http.js';
import { clearSessionCookie, endSession, readSession, startSession } from '../sessions.js';
import {
  attempt,
  errorText,
  hidden,
  ipKey,
  nameField,
  pageHandler,
  passwordField,
  publicForm,
  safeNext,
  sessionForm,
  type PageDeps,
} from './common.js';

// The same answer for a wrong name and a wrong password: the name is not echoed.
function signInPage(status: number, next: string, error?: string): Reply {
  return htmlReply(
    status,
    page(
      'Sign in',
      html`<main>
        <h1>Sign in</h1>
        ${errorText(error)}
        <form method="post" action="/signin">
          ${hidden('next', next)} ${nameField()}
          ${passwordField('Password', 'password', 'current-password')}
          <button type="submit">Sign in</button>
        </form>
      </main>`,
    ),
  );
}

export function registerSignIn(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.signIn;

  router.get(
    '/signin',
    pageHandler((req) => {
      const next = safeNext(req.query.get('next'));
      return readSession(deps, req) ? redirect(next) : signInPage(200, next);
    }),
  );

  router.post(
    '/signin',
    pageHandler(async (req) => {
      const form = await publicForm(deps, req);
      const name = form.get('name') ?? '';
      const next = safeNext(form.get('next'));
      const keys = [ipKey(deps, req), rateLimitName(name)];
      const now = deps.clock();
      if (!limiter.check(keys, now)) {
        return signInPage(429, next, 'Too many tries. Wait 15 minutes, then try again.');
      }
      const account = await attempt(limiter, keys, now, () =>
        checkPassword(deps.db, deps.hasher, name, form.get('password') ?? ''),
      );
      if (!account) return signInPage(401, next, 'Wrong name or password.');
      if (account.disabled) {
        return signInPage(403, next, 'This account is disabled. Ask the server’s admin.');
      }
      return redirect(next, { 'Set-Cookie': startSession(deps, req, account.id) });
    }),
  );

  router.post(
    '/signout',
    pageHandler(async (req) => {
      const { session } = await sessionForm(deps, req);
      endSession(deps.db, session.secret);
      return redirect('/signin', { 'Set-Cookie': clearSessionCookie(deps.config.publicUrl) });
    }),
  );
}
