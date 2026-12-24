import type { AccountProblem, Text } from '@plansays/text';
import {
  cleanName,
  insertAccount,
  nameProblem,
  nameTaken,
  passwordProblem,
  setPasswordHash,
} from '../accounts.js';
import { removeCalendarLink } from '../calendarLink.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Router } from '../http.js';
import { revokeAccountDevices } from '../devices.js';
import { markUsed, openLink, type OpenLink } from '../invites.js';
import { MIN_PASSWORD_LENGTH } from '../passwords.js';
import { deleteAccountCodes } from '../oauth.js';
import { endAccountSessions, startSession } from '../sessions.js';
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

function invitePage(
  text: Text,
  status: number,
  link: OpenLink,
  code: string,
  name = '',
  problem?: AccountProblem,
): Reply {
  const { invite, newPassword, field } = text.server;
  const error = errorText(problem && text.server.problem(problem));
  const body =
    link.kind === 'invite'
      ? html`<h1>${invite.title}</h1>
          <p>${invite.sub}</p>
          ${error}
          <form method="post" action="/invite">
            ${hidden('code', code)} ${nameField(text, name, { new: true })}
            ${passwordField(field.choosePassword(MIN_PASSWORD_LENGTH), 'password', 'new-password')}
            <button type="submit">${invite.action}</button>
          </form>`
      : html`<h1>${newPassword.title}</h1>
          <p>${newPassword.sub(link.name)}</p>
          <p>${newPassword.madeByAdmin}</p>
          <p>${newPassword.disconnects(link.name)}</p>
          ${error}
          <form method="post" action="/invite">
            ${hidden('code', code)}
            ${passwordField(field.newPassword(MIN_PASSWORD_LENGTH), 'password', 'new-password')}
            <button type="submit">${newPassword.action}</button>
          </form>`;
  return htmlReply(
    status,
    page(
      text.language,
      link.kind === 'invite' ? invite.pageTitle : newPassword.title,
      html`<main>${body}</main>`,
    ),
  );
}

export function registerInvite(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.invite;

  /** The open link of a code, counting a wrong or spent code as a failure. */
  function checkCode(code: string, ip: string, text: Text): OpenLink {
    const now = deps.clock();
    if (!limiter.check([ip], now)) stop(tooManyTries(text, limiter));
    const link = openLink(deps.db, code, now);
    if (!link) {
      limiter.fail([ip], now);
      stop(notFound(text));
    }
    return link;
  }

  router.get(
    '/invite',
    pageHandler((req, text) => {
      const code = req.query.get('code') ?? '';
      return invitePage(text, 200, checkCode(code, ipKey(deps, req), text), code);
    }),
  );

  router.post(
    '/invite',
    pageHandler(async (req, text) => {
      const form = await publicForm(deps, req, text);
      const code = form.get('code') ?? '';
      const password = form.get('password') ?? '';
      const link = checkCode(code, ipKey(deps, req), text);
      const name = link.kind === 'invite' ? cleanName(form.get('name') ?? '') : link.name;
      const problem =
        (link.kind === 'invite' ? nameProblem(name) : undefined) ?? passwordProblem(password);
      if (problem) return invitePage(text, 400, link, code, name, problem);
      const passwordHash = await deps.hasher.hash(password);
      const now = deps.clock();
      const result = deps.db.transaction((): number | 'gone' | 'taken' => {
        if (openLink(deps.db, code, now)?.id !== link.id) return 'gone';
        let accountId: number;
        if (link.kind === 'invite') {
          if (nameTaken(deps.db, name)) return 'taken';
          accountId = insertAccount(deps.db, { name, passwordHash, isAdmin: false, now });
        } else {
          accountId = link.accountId;
          setPasswordHash(deps.db, accountId, passwordHash);
          endAccountSessions(deps.db, accountId);
          revokeAccountDevices(deps.db, accountId, now);
          removeCalendarLink(deps.db, accountId);
          deleteAccountCodes(deps.db, accountId);
        }
        markUsed(deps.db, link.id, accountId, now);
        return accountId;
      });
      if (result === 'gone') return notFound(text);
      if (result === 'taken') {
        return invitePage(text, 400, link, code, name, { code: 'nameTaken' });
      }
      return redirect('/account', { 'Set-Cookie': startSession(deps, req, result) });
    }),
  );
}
