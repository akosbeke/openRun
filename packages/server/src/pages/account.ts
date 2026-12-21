import type { Grants } from '@openrun/coach';
import {
  checkPassword,
  deleteAccount,
  passwordProblem,
  rateLimitName,
  setPasswordHash,
} from '../accounts.js';
import { listAssistants, revokeAssistant } from '../assistants.js';
import { CATEGORIES } from '../clients.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { clearSessionCookie, endAccountSessions, type Session } from '../sessions.js';
import { CHOICES, ROWS } from './authorize.js';
import {
  attempt,
  button,
  errorText,
  formatTime,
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

const NOTICES: Record<string, string> = {
  password: 'Your password is changed. Other browsers are signed out.',
  revoked: 'The device is disconnected.',
  assistant: 'The assistant is disconnected.',
};

/** "Plan: see and change · Runs: see", leaving out what the assistant can't reach; "Nothing" if all. */
const categories = (grants: Grants) =>
  CATEGORIES.filter((category) => grants[category] !== 'none')
    .map((category) => `${ROWS[category].label}: ${CHOICES[grants[category]].toLowerCase()}`)
    .join(' · ') || CHOICES.none;

export function registerAccount(router: Router, deps: PageDeps): void {
  function accountPage(status: number, session: Session, notice?: string, error?: string): Reply {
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
        'Account',
        html`<main>
          <h1>${account.name}</h1>
          ${notice === undefined ? undefined : html`<p role="status">${notice}</p>`}
          ${errorText(error)} ${account.isAdmin && html`<p><a href="/admin">Admin</a></p>`}
          <h2>Devices</h2>
          ${
            devices.length
              ? html`<ul>
                  ${devices.map(
                    (d) =>
                      html`<li>
                        ${d.name}, last used ${formatTime(d.last_used_at)}
                        ${button(session, `/account/devices/${d.id}/revoke`, 'Disconnect')}
                      </li>`,
                  )}
                </ul>`
              : html`<p>No devices are connected.</p>`
          }
          <h2>Assistants</h2>
          ${
            assistants.length
              ? html`<ul>
                  ${assistants.map(
                    (a) =>
                      html`<li>
                        ${a.name}. ${categories(a.grants)}. Connected ${formatTime(a.createdAt)},
                        last used ${formatTime(a.lastUsedAt)}
                        ${button(session, `/account/assistants/${a.id}/revoke`, 'Disconnect')}
                      </li>`,
                  )}
                </ul>`
              : html`<p>No assistants connected.</p>`
          }
          <h2>Change password</h2>
          <form method="post" action="/account/password">
            ${tokenField(session)}
            ${passwordField('Current password', 'current', 'current-password')}
            ${passwordField('New password (at least 10 characters)', 'password', 'new-password')}
            <button type="submit">Change password</button>
          </form>
          <h2>Delete account</h2>
          ${
            account.isAdmin
              ? html`<p>The admin account can’t be deleted.</p>`
              : html`<p>
                    This deletes your training, its history and your devices from this server.
                  </p>
                  <form method="post" action="/account/delete">
                    ${tokenField(session)}
                    ${passwordField('Password', 'password', 'current-password', 'delete-password')}
                    <button type="submit">Delete my account</button>
                  </form>`
          }
          ${button(session, '/signout', 'Sign out')}
        </main>`,
      ),
    );
  }

  /** Checks the session's own password, under the sign-in rate limit. */
  async function confirmPassword(req: Request, session: Session, password: string) {
    const keys = [ipKey(deps, req), rateLimitName(session.account.name)];
    const now = deps.clock();
    if (!deps.limits.signIn.check(keys, now)) stop(tooManyTries());
    const account = await attempt(deps.limits.signIn, keys, now, async () => {
      const found = await checkPassword(deps.db, deps.hasher, session.account.name, password);
      return found?.id === session.account.id ? found : undefined;
    });
    return account !== undefined;
  }

  router.get(
    '/account',
    pageHandler((req) => {
      const notice = NOTICES[req.query.get('done') ?? ''];
      return accountPage(200, signedIn(deps, req), notice);
    }),
  );

  router.post(
    '/account/password',
    pageHandler(async (req) => {
      const { session, form } = await sessionForm(deps, req);
      const password = form.get('password') ?? '';
      if (!(await confirmPassword(req, session, form.get('current') ?? ''))) {
        return accountPage(400, session, undefined, 'The current password is wrong.');
      }
      const problem = passwordProblem(password);
      if (problem) return accountPage(400, session, undefined, problem);
      const passwordHash = await deps.hasher.hash(password);
      deps.db.transaction(() => {
        setPasswordHash(deps.db, session.account.id, passwordHash);
        endAccountSessions(deps.db, session.account.id, session);
      });
      return redirect('/account?done=password');
    }),
  );

  router.post(
    '/account/devices/:id/revoke',
    pageHandler(async (req) => {
      const { session } = await sessionForm(deps, req);
      const revoked = deps.db
        .prepare(
          `UPDATE devices SET revoked_at = ?
           WHERE id = ? AND account_id = ? AND client <> 'assistant' AND revoked_at IS NULL`,
        )
        .run(deps.clock().toISOString(), idParam(req), session.account.id);
      return revoked.changes ? redirect('/account?done=revoked') : notFound();
    }),
  );

  router.post(
    '/account/assistants/:id/revoke',
    pageHandler(async (req) => {
      const { session } = await sessionForm(deps, req);
      const id = idParam(req);
      const own = deps.db
        .prepare(
          `SELECT 1 FROM devices
           WHERE id = ? AND account_id = ? AND client = 'assistant' AND revoked_at IS NULL`,
        )
        .get(id, session.account.id);
      if (!own) return notFound();
      deps.db.transaction(() => revokeAssistant(deps.db, id, deps.clock()));
      return redirect('/account?done=assistant');
    }),
  );

  router.post(
    '/account/delete',
    pageHandler(async (req) => {
      const { session, form } = await sessionForm(deps, req);
      if (session.account.isAdmin) {
        return accountPage(400, session, undefined, 'The admin account can’t be deleted.');
      }
      if (!(await confirmPassword(req, session, form.get('password') ?? ''))) {
        return accountPage(400, session, undefined, 'The password is wrong.');
      }
      deleteAccount(deps.db, session.account.id);
      const reply = messagePage(
        200,
        'Account deleted',
        'Your account and its training are deleted.',
      );
      return {
        ...reply,
        headers: { ...reply.headers, 'Set-Cookie': clearSessionCookie(deps.config.publicUrl) },
      };
    }),
  );
}
