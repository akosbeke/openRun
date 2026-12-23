import type { AccountProblem, Text } from '@plansays/text';
import { cleanName, insertAccount, nameProblem, passwordProblem } from '../accounts.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Router } from '../http.js';
import { ENGLISH } from '../language.js';
import { markUsed, openSetupCode } from '../invites.js';
import { MIN_PASSWORD_LENGTH } from '../passwords.js';
import { startSession } from '../sessions.js';
import {
  englishPage,
  errorText,
  hidden,
  ipKey,
  nameField,
  notFound,
  passwordField,
  publicForm,
  stop,
  tooManyTries,
  type PageDeps,
} from './common.js';

function setupPage(status: number, code: string, name = '', problem?: AccountProblem): Reply {
  const { language, server } = ENGLISH;
  return htmlReply(
    status,
    page(
      language,
      'Set up',
      html`<main>
        <h1>Set up this server</h1>
        <p>Create the first account. It becomes the admin, who invites the other runners.</p>
        ${errorText(problem && server.problem(problem))}
        <form method="post" action="/setup">
          ${hidden('code', code)} ${nameField(ENGLISH, name, { new: true })}
          ${passwordField(server.field.choosePassword(MIN_PASSWORD_LENGTH), 'password', 'new-password')}
          <button type="submit">Create the admin account</button>
        </form>
      </main>`,
    ),
  );
}

export function registerSetup(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.setup;

  /** The setup code's invite id, counting a wrong code as a failure. */
  function checkCode(code: string, ip: string, text: Text): number {
    const now = deps.clock();
    if (!limiter.check([ip], now)) stop(tooManyTries(text, limiter));
    const id = openSetupCode(deps.db, code);
    if (id === undefined) {
      limiter.fail([ip], now);
      stop(notFound(text));
    }
    return id;
  }

  router.get(
    '/setup',
    englishPage((req, text) => {
      const code = req.query.get('code') ?? '';
      checkCode(code, ipKey(deps, req), text);
      return setupPage(200, code);
    }),
  );

  router.post(
    '/setup',
    englishPage(async (req, text) => {
      const form = await publicForm(deps, req, text);
      const code = form.get('code') ?? '';
      const name = cleanName(form.get('name') ?? '');
      const password = form.get('password') ?? '';
      checkCode(code, ipKey(deps, req), text);
      const problem = nameProblem(name) ?? passwordProblem(password);
      if (problem) return setupPage(400, code, name, problem);
      const passwordHash = await deps.hasher.hash(password);
      const now = deps.clock();
      const accountId = deps.db.transaction(() => {
        const id = openSetupCode(deps.db, code);
        if (id === undefined) return undefined;
        const accountId = insertAccount(deps.db, { name, passwordHash, isAdmin: true, now });
        markUsed(deps.db, id, accountId, now);
        return accountId;
      });
      if (accountId === undefined) return notFound(text);
      return redirect('/admin', { 'Set-Cookie': startSession(deps, req, accountId) });
    }),
  );
}
