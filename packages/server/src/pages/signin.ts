import type { Text } from '@plansays/text';
import { MAX_NAME_LENGTH, checkPassword, cleanName, rateLimitName } from '../accounts.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { keepLanguage } from '../language.js';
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
  waitMinutes,
  type PageDeps,
} from './common.js';

// The same answer for a wrong name and a wrong password: the name is not echoed.
function signInPage(req: Request, text: Text, status: number, next: string, error?: string): Reply {
  const { signIn, field } = text.server;
  return htmlReply(
    status,
    page(
      text.language,
      signIn.title,
      html`<main>
        <h1>${signIn.title}</h1>
        ${errorText(error)}
        <form method="post" action="${keepLanguage(req, '/signin')}">
          ${hidden('next', next)} ${nameField(text)}
          ${passwordField(field.password, 'password', 'current-password')}
          <button type="submit">${signIn.action}</button>
        </form>
      </main>`,
    ),
  );
}

export function registerSignIn(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.signIn;

  router.get(
    '/signin',
    pageHandler((req, text) => {
      const next = safeNext(req.query.get('next') ?? keepLanguage(req, '/account'));
      return readSession(deps, req) ? redirect(next) : signInPage(req, text, 200, next);
    }),
  );

  router.post(
    '/signin',
    pageHandler(async (req, text) => {
      const { signIn } = text.server;
      const form = await publicForm(deps, req, text);
      const name = form.get('name') ?? '';
      const next = safeNext(form.get('next'));
      // No account has a longer name: refused before the limiter, which would keep it
      if ([...cleanName(name)].length > MAX_NAME_LENGTH) {
        return signInPage(req, text, 401, next, signIn.wrong);
      }
      const keys = [ipKey(deps, req), rateLimitName(name)];
      const now = deps.clock();
      if (!limiter.check(keys, now)) {
        return signInPage(req, text, 429, next, signIn.tooManyTries(waitMinutes(limiter)));
      }
      const account = await attempt(limiter, keys, now, () =>
        checkPassword(deps.db, deps.hasher, name, form.get('password') ?? ''),
      );
      if (!account) return signInPage(req, text, 401, next, signIn.wrong);
      if (account.disabled) {
        return signInPage(req, text, 403, next, signIn.disabled);
      }
      return redirect(next, { 'Set-Cookie': startSession(deps, req, account.id) });
    }),
  );

  router.post(
    '/signout',
    pageHandler(async (req, text) => {
      const { session } = await sessionForm(deps, req, text);
      endSession(deps.db, session.secret);
      return redirect(keepLanguage(req, '/signin'), {
        'Set-Cookie': clearSessionCookie(deps.config.publicUrl),
      });
    }),
  );
}
