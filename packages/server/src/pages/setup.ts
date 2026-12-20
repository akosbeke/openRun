import { cleanName, insertAccount, nameProblem, passwordProblem } from '../accounts.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Router } from '../http.js';
import { markUsed, openSetupCode } from '../invites.js';
import { hashPassword } from '../passwords.js';
import { startSession } from '../sessions.js';
import {
  errorText,
  hidden,
  ipKey,
  nameField,
  notFound,
  pageHandler,
  passwordField,
  publicForm,
  stop,
  tooManyTries,
  type PageDeps,
} from './common.js';

function setupPage(status: number, code: string, name = '', error?: string): Reply {
  return htmlReply(
    status,
    page(
      'Set up',
      html`<main>
        <h1>Set up this server</h1>
        <p>Create the first account. It becomes the admin, who invites the other runners.</p>
        ${errorText(error)}
        <form method="post" action="/setup">
          ${hidden('code', code)} ${nameField(name)}
          ${passwordField('Password (at least 10 characters)', 'password', 'new-password')}
          <button type="submit">Create the admin account</button>
        </form>
      </main>`,
    ),
  );
}

export function registerSetup(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.setup;

  /** The setup code's invite id, counting a wrong code as a failure. */
  function checkCode(code: string, ip: string): number {
    const now = deps.clock();
    if (!limiter.check([ip], now)) stop(tooManyTries());
    const id = openSetupCode(deps.db, code);
    if (id === undefined) {
      limiter.fail([ip], now);
      stop(notFound());
    }
    return id;
  }

  router.get(
    '/setup',
    pageHandler((req) => {
      const code = req.query.get('code') ?? '';
      checkCode(code, ipKey(deps, req));
      return setupPage(200, code);
    }),
  );

  router.post(
    '/setup',
    pageHandler(async (req) => {
      const form = await publicForm(deps, req);
      const code = form.get('code') ?? '';
      const name = cleanName(form.get('name') ?? '');
      const password = form.get('password') ?? '';
      checkCode(code, ipKey(deps, req));
      const problem = nameProblem(name) ?? passwordProblem(password);
      if (problem) return setupPage(400, code, name, problem);
      const passwordHash = hashPassword(password);
      const now = deps.clock();
      const accountId = deps.db.transaction(() => {
        const id = openSetupCode(deps.db, code);
        if (id === undefined) return undefined;
        const accountId = insertAccount(deps.db, { name, passwordHash, isAdmin: true, now });
        markUsed(deps.db, id, accountId, now);
        return accountId;
      });
      if (accountId === undefined) return notFound();
      return redirect('/admin', { 'Set-Cookie': startSession(deps, req, accountId) });
    }),
  );
}
