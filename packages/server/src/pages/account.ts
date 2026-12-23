import type { AccountProblem, Text } from '@plansays/text';
import {
  checkPassword,
  deleteAccount,
  passwordProblem,
  rateLimitName,
  setPasswordHash,
} from '../accounts.js';
import { listAssistants, revokeAssistant } from '../assistants.js';
import { UNNAMED } from '../clients.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { keepLanguage } from '../language.js';
import { MIN_PASSWORD_LENGTH } from '../passwords.js';
import { clearSessionCookie, endAccountSessions, type Session } from '../sessions.js';
import {
  attempt,
  button,
  errorText,
  idParam,
  ipKey,
  messagePage,
  notFound,
  pageHandler,
  passwordField,
  sessionForm,
  signedIn,
  stop,
  tokenField,
  tooManyTries,
  type PageDeps,
} from './common.js';

interface DeviceRow {
  id: number;
  name: string;
  last_used_at: string | null;
}

export function registerAccount(router: Router, deps: PageDeps): void {
  function accountPage(
    req: Request,
    text: Text,
    status: number,
    session: Session,
    { notice, error }: { notice?: string | undefined; error?: string | undefined } = {},
  ): Reply {
    const { account: words, connect, field } = text.server;
    const disconnect = text.data.server.disconnect.action;
    const to = (path: string) => keepLanguage(req, path);
    const devices = deps.db
      .prepare(
        `SELECT id, name, last_used_at FROM devices
         WHERE account_id = ? AND client <> 'assistant' AND revoked_at IS NULL ORDER BY created_at, id`,
      )
      .all(session.account.id) as unknown as DeviceRow[];
    const assistants = listAssistants(deps.db, session.account.id);
    const { account } = session;
    return htmlReply(
      status,
      page(
        text.language,
        words.title,
        html`<main>
          <h1>${account.name}</h1>
          ${notice === undefined ? undefined : html`<p role="status">${notice}</p>`}
          ${errorText(error)} ${deps.webApp && html`<p><a href="/">${words.openApp}</a></p>`}
          ${account.isAdmin && html`<p><a href="/admin">${words.admin}</a></p>`}
          <h2>${words.devices}</h2>
          ${
            devices.length
              ? html`<ul>
                  ${devices.map(
                    (d) =>
                      html`<li>
                        ${words.device(d.name, d.last_used_at)}
                        ${button(session, to(`/account/devices/${d.id}/revoke`), disconnect)}
                      </li>`,
                  )}
                </ul>`
              : html`<p>${words.noDevices}</p>`
          }
          <h2>${words.assistants}</h2>
          ${
            assistants.length
              ? html`<ul>
                  ${assistants.map(
                    (a) =>
                      html`<li>
                        ${words.assistant(
                          a.name === UNNAMED ? connect.assistant.unnamed : a.name,
                          a.grants,
                          a.createdAt,
                          a.lastUsedAt,
                        )}
                        ${button(session, to(`/account/assistants/${a.id}/revoke`), disconnect)}
                      </li>`,
                  )}
                </ul>`
              : html`<p>${words.noAssistants}</p>`
          }
          <h2>${words.changePassword.title}</h2>
          <form method="post" action="${to('/account/password')}">
            ${tokenField(session)}
            ${passwordField(field.currentPassword, 'current', 'current-password')}
            ${passwordField(field.newPassword(MIN_PASSWORD_LENGTH), 'password', 'new-password')}
            <button type="submit">${words.changePassword.action}</button>
          </form>
          <h2>${words.delete.title}</h2>
          ${
            account.isAdmin
              ? html`<p>${words.delete.notAdmin}</p>`
              : html`<p>${words.delete.sub}</p>
                  <form method="post" action="${to('/account/delete')}">
                    ${tokenField(session)}
                    ${passwordField(field.password, 'password', 'current-password', 'delete-password')}
                    <button type="submit">${words.delete.action}</button>
                  </form>`
          }
          ${button(session, to('/signout'), text.server.signOut)}
        </main>`,
      ),
    );
  }

  const problemPage = (req: Request, text: Text, session: Session, problem: AccountProblem) =>
    accountPage(req, text, 400, session, { error: text.server.problem(problem) });

  /** Checks the session's own password, under the sign-in rate limit. */
  async function confirmPassword(req: Request, text: Text, session: Session, password: string) {
    const keys = [ipKey(deps, req), rateLimitName(session.account.name)];
    const now = deps.clock();
    if (!deps.limits.signIn.check(keys, now)) stop(tooManyTries(text, deps.limits.signIn));
    const account = await attempt(deps.limits.signIn, keys, now, async () => {
      const found = await checkPassword(deps.db, deps.hasher, session.account.name, password);
      return found?.id === session.account.id ? found : undefined;
    });
    return account !== undefined;
  }

  router.get(
    '/account',
    pageHandler((req, text) => {
      const session = signedIn(deps, req);
      const notices: Record<string, string> = text.server.account.notice;
      const done = req.query.get('done') ?? '';
      const notice = Object.hasOwn(notices, done) ? notices[done] : undefined;
      return accountPage(req, text, 200, session, { notice });
    }),
  );

  router.post(
    '/account/password',
    pageHandler(async (req, text) => {
      const { session, form } = await sessionForm(deps, req, text);
      const password = form.get('password') ?? '';
      if (!(await confirmPassword(req, text, session, form.get('current') ?? ''))) {
        return problemPage(req, text, session, { code: 'wrongCurrentPassword' });
      }
      const problem = passwordProblem(password);
      if (problem) return problemPage(req, text, session, problem);
      const passwordHash = await deps.hasher.hash(password);
      deps.db.transaction(() => {
        setPasswordHash(deps.db, session.account.id, passwordHash);
        endAccountSessions(deps.db, session.account.id, session);
      });
      return redirect(keepLanguage(req, '/account?done=password'));
    }),
  );

  router.post(
    '/account/devices/:id/revoke',
    pageHandler(async (req, text) => {
      const { session } = await sessionForm(deps, req, text);
      const revoked = deps.db
        .prepare(
          `UPDATE devices SET revoked_at = ?
           WHERE id = ? AND account_id = ? AND client <> 'assistant' AND revoked_at IS NULL`,
        )
        .run(deps.clock().toISOString(), idParam(req, text), session.account.id);
      return revoked.changes
        ? redirect(keepLanguage(req, '/account?done=revoked'))
        : notFound(text);
    }),
  );

  router.post(
    '/account/assistants/:id/revoke',
    pageHandler(async (req, text) => {
      const { session } = await sessionForm(deps, req, text);
      const id = idParam(req, text);
      const own = deps.db
        .prepare(
          `SELECT 1 FROM devices
           WHERE id = ? AND account_id = ? AND client = 'assistant' AND revoked_at IS NULL`,
        )
        .get(id, session.account.id);
      if (!own) return notFound(text);
      deps.db.transaction(() => revokeAssistant(deps.db, id, deps.clock()));
      return redirect(keepLanguage(req, '/account?done=assistant'));
    }),
  );

  router.post(
    '/account/delete',
    pageHandler(async (req, text) => {
      const { session, form } = await sessionForm(deps, req, text);
      if (session.account.isAdmin) {
        return accountPage(req, text, 400, session, {
          error: text.server.account.delete.notAdmin,
        });
      }
      if (!(await confirmPassword(req, text, session, form.get('password') ?? ''))) {
        return problemPage(req, text, session, { code: 'wrongPassword' });
      }
      deleteAccount(deps.db, session.account.id);
      const reply = messagePage(text, 200, text.server.account.delete.done);
      return {
        ...reply,
        headers: { ...reply.headers, 'Set-Cookie': clearSessionCookie(deps.config.publicUrl) },
      };
    }),
  );
}
