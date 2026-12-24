import type { AccountProblem, Text } from '@plansays/text';
import {
  checkPassword,
  deleteAccount,
  passwordProblem,
  rateLimitName,
  setPasswordHash,
} from '../accounts.js';
import { listAssistants, revokeAssistant } from '../assistants.js';
import { calendarLinkMadeAt, makeCalendarLink, removeCalendarLink } from '../calendarLink.js';
import { UNNAMED } from '../clients.js';
import { html, page, type Html } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { keepLanguage } from '../language.js';
import { MIN_PASSWORD_LENGTH } from '../passwords.js';
import {
  clearSessionCookie,
  endAccountSessions,
  sessionIsLive,
  type Session,
} from '../sessions.js';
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
  // address: of a link made just now, which no later page can show
  function calendarSection(req: Request, text: Text, session: Session, address?: string): Html {
    const words = text.server.account.calendar;
    const madeAt = calendarLinkMadeAt(deps.db, session.account.id);
    // The answer opens at this section, where the new address is
    const make = `${keepLanguage(req, '/account/calendar')}#calendar`;
    return html`<h2 id="calendar">${words.title}</h2>
      <p>${words.what}</p>
      <p>${words.who}</p>
      <p>${words.notBoth}</p>
      ${
        address !== undefined &&
        html`<p>${words.once}</p>
          <input
            id="calendar-link"
            type="text"
            value="${address}"
            readonly
            aria-label="${words.title}"
          />
          <button type="button" data-copy="calendar-link" data-copied="${words.copied}" hidden>
            ${words.copy}
          </button>
          <span role="status"></span>
          <script src="/copy.js" defer></script>`
      }
      ${
        madeAt === undefined
          ? button(session, make, words.make)
          : html`${address === undefined && html`<p>${words.made(madeAt)}</p>`}
              <div class="actions">
                ${button(session, make, words.replace)}
                ${button(session, keepLanguage(req, '/account/calendar/remove'), words.remove)}
              </div>
              <p class="hint">${words.oldStops}</p>`
      }`;
  }

  function accountPage(
    req: Request,
    text: Text,
    status: number,
    session: Session,
    {
      notice,
      error,
      calendarAddress,
    }: {
      notice?: string | undefined;
      error?: string | undefined;
      calendarAddress?: string;
    } = {},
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
          ${calendarSection(req, text, session, calendarAddress)}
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

  /** Changes the calendar link, unless the session ended while the post was on its way. */
  function changeCalendarLink<T>(req: Request, session: Session, change: () => T): T {
    return deps.db.transaction(() => {
      if (!sessionIsLive(deps.db, session.secret, deps.clock())) {
        stop(redirect(keepLanguage(req, '/signin')));
      }
      return change();
    });
  }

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

  // The answer that shows a new link stays in the address bar, where it can be opened again
  router.get('/account/calendar', (req) => redirect(keepLanguage(req, '/account')));

  router.post(
    '/account/calendar',
    pageHandler(async (req, text) => {
      const { session } = await sessionForm(deps, req, text);
      const calendarAddress = changeCalendarLink(req, session, () =>
        makeCalendarLink(deps.db, deps.config.publicUrl, session.account.id, deps.clock()),
      );
      return accountPage(req, text, 200, session, { calendarAddress });
    }),
  );

  router.post(
    '/account/calendar/remove',
    pageHandler(async (req, text) => {
      const { session } = await sessionForm(deps, req, text);
      changeCalendarLink(req, session, () => removeCalendarLink(deps.db, session.account.id));
      return redirect(keepLanguage(req, '/account?done=calendar'));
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
