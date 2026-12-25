import type { Text } from '@plansays/text';
import { deleteAccount, getAccount } from '../accounts.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { ENGLISH } from '../language.js';
import { createInvite, createResetLink, type NewLink } from '../invites.js';
import { endAccountSessions, type Session } from '../sessions.js';
import {
  button,
  englishPage,
  idParam,
  messagePage,
  notFound,
  sessionForm,
  signedIn,
  stop,
  type PageDeps,
} from './common.js';

// The admin reads accounts and invites only: never documents, operations or tracks.

interface AccountRow {
  id: number;
  name: string;
  is_admin: number;
  disabled: number;
  created_at: string;
  last_active_at: string | null;
}

interface InviteRow {
  id: number;
  kind: 'invite' | 'reset';
  name: string | null;
  created_at: string;
  expires_at: string;
}

function status(row: AccountRow): string {
  if (row.is_admin) return 'Admin';
  return row.disabled ? 'Disabled' : 'Active';
}

function formatTime(iso: string | null): string {
  return iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'never';
}

export function registerAdmin(router: Router, deps: PageDeps): void {
  function adminSession(req: Request, text: Text): Session {
    const session = signedIn(deps, req);
    return session.account.isAdmin ? session : stop(notFound(text));
  }

  async function adminForm(req: Request, text: Text): Promise<Session> {
    const { session } = await sessionForm(deps, req, text);
    return session.account.isAdmin ? session : stop(notFound(text));
  }

  /** Another account than the admin's own, or a stop. */
  function otherAccount(req: Request, session: Session, text: Text) {
    const account = getAccount(deps.db, idParam(req, text)) ?? stop(notFound(text));
    if (account.id === session.account.id) {
      stop(
        messagePage(text, 400, {
          title: 'Not possible',
          text: 'The admin can’t disable or delete their own account.',
        }),
      );
    }
    return account;
  }

  function linkPage(title: string, what: string, link: NewLink): Reply {
    const address = `${deps.config.publicUrl.origin}/invite?code=${link.code}`;
    return messagePage(
      ENGLISH,
      200,
      {
        title,
        text: `${what} It works once, until ${formatTime(link.expiresAt.toISOString())}. This page shows it only once.`,
      },
      html`<input type="text" value="${address}" readonly aria-label="Link" />
        <p><a href="/admin">Back to the admin page</a></p>`,
    );
  }

  router.get(
    '/admin',
    englishPage((req, text) => {
      const session = adminSession(req, text);
      const accounts = deps.db
        .prepare(
          `SELECT id, name, is_admin, disabled, created_at, last_active_at FROM accounts
           ORDER BY created_at, id`,
        )
        .all() as unknown as AccountRow[];
      const invites = deps.db
        .prepare(
          `SELECT i.id, i.kind, a.name, i.created_at, i.expires_at FROM invites i
           LEFT JOIN accounts a ON a.id = i.account_id
           WHERE i.kind IN ('invite', 'reset') AND i.used_at IS NULL AND i.expires_at > ?
           ORDER BY i.created_at, i.id`,
        )
        .all(deps.clock().toISOString()) as unknown as InviteRow[];
      return htmlReply(
        200,
        page(
          text.language,
          'Admin',
          html`<main>
            <h1>Admin</h1>
            <p><a href="/account">Your account</a></p>
            <h2>Accounts</h2>
            <table>
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Created</th>
                  <th>Last active</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${accounts.map(
                  (a) =>
                    html`<tr>
                      <td>${a.name}</td>
                      <td>${formatTime(a.created_at)}</td>
                      <td>${formatTime(a.last_active_at)}</td>
                      <td>${status(a)}</td>
                      <td>
                        ${
                          !a.disabled &&
                          button(session, `/admin/accounts/${a.id}/reset`, 'Password-reset link')
                        }
                        ${
                          a.id !== session.account.id && [
                            !a.disabled &&
                              button(session, `/admin/accounts/${a.id}/disable`, 'Disable'),
                            button(session, `/admin/accounts/${a.id}/delete`, 'Delete'),
                          ]
                        }
                      </td>
                    </tr>`,
                )}
              </tbody>
            </table>
            <h2>Open links</h2>
            ${
              invites.length
                ? html`<ul>
                    ${invites.map(
                      (i) =>
                        html`<li>
                          ${i.kind === 'invite' ? 'Invite' : `Password reset for ${i.name ?? ''}`},
                          created ${formatTime(i.created_at)}, expires ${formatTime(i.expires_at)}
                          ${button(session, `/admin/invites/${i.id}/revoke`, 'Revoke')}
                        </li>`,
                    )}
                  </ul>`
                : html`<p>No open links.</p>`
            }
            ${button(session, '/admin/invites', 'Create an invite link')}
            <p class="hint">Plan Says Run ${deps.version}</p>
          </main>`,
        ),
      );
    }),
  );

  router.post(
    '/admin/invites',
    englishPage(async (req, text) => {
      const session = await adminForm(req, text);
      const link = createInvite(deps.db, session.account.id, deps.clock());
      return linkPage('Invite link', 'Send this link to the runner you invite.', link);
    }),
  );

  router.post(
    '/admin/invites/:id/revoke',
    englishPage(async (req, text) => {
      await adminForm(req, text);
      const removed = deps.db
        .prepare(
          "DELETE FROM invites WHERE id = ? AND kind IN ('invite', 'reset') AND used_at IS NULL",
        )
        .run(idParam(req, text));
      return removed.changes ? redirect('/admin') : notFound(text);
    }),
  );

  router.post(
    '/admin/accounts/:id/reset',
    englishPage(async (req, text) => {
      const session = await adminForm(req, text);
      const account = getAccount(deps.db, idParam(req, text)) ?? stop(notFound(text));
      if (account.disabled) {
        return messagePage(text, 400, {
          title: 'Not possible',
          text: 'A disabled account can’t sign in.',
        });
      }
      const link = createResetLink(deps.db, account.id, session.account.id, deps.clock());
      return linkPage(
        'Password-reset link',
        `Send this link to ${account.name} to choose a new password.`,
        link,
      );
    }),
  );

  router.post(
    '/admin/accounts/:id/disable',
    englishPage(async (req, text) => {
      const account = otherAccount(req, await adminForm(req, text), text);
      deps.db.transaction(() => {
        deps.db.prepare('UPDATE accounts SET disabled = 1 WHERE id = ?').run(account.id);
        deps.db
          .prepare(
            "DELETE FROM invites WHERE kind = 'reset' AND account_id = ? AND used_at IS NULL",
          )
          .run(account.id);
        endAccountSessions(deps.db, account.id);
      });
      return redirect('/admin');
    }),
  );

  router.post(
    '/admin/accounts/:id/delete',
    englishPage(async (req, text) => {
      const account = otherAccount(req, await adminForm(req, text), text);
      deleteAccount(deps.db, account.id);
      return redirect('/admin');
    }),
  );
}
