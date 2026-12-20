import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Router } from '../http.js';
import {
  CLIENT_ID,
  CLIENT_NAME,
  REDIRECT_URI,
  issueCode,
  parseAuthorize,
  type AuthorizeRequest,
} from '../oauth.js';
import type { Session } from '../sessions.js';
import {
  hidden,
  messagePage,
  pageHandler,
  sessionForm,
  signedIn,
  tokenField,
  type PageDeps,
} from './common.js';

// Browsers apply form-action to the redirect after the post too, so it must allow the app's address.
const CONNECT_CSP = "default-src 'self'; form-action 'self' openrun:; frame-ancestors 'none'";

const refused = () =>
  messagePage(
    400,
    'Can’t connect',
    'This connect link is not valid. Start connecting again from the app.',
  );

function connectPage(session: Session, request: AuthorizeRequest): Reply {
  return htmlReply(
    200,
    page(
      'Connect',
      html`<main>
        <h1>Connect a device</h1>
        <p>
          The ${CLIENT_NAME} on “${request.deviceName}” asks to connect to ${session.account.name}’s
          account. It will be able to read and change your training on this server.
        </p>
        <p>Only connect if you just started connecting from the openRun app.</p>
        <form method="post" action="/authorize">
          ${tokenField(session)} ${hidden('client_id', CLIENT_ID)}
          ${hidden('redirect_uri', REDIRECT_URI)} ${hidden('state', request.state)}
          ${hidden('code_challenge', request.codeChallenge)}
          ${hidden('code_challenge_method', 'S256')} ${hidden('device_name', request.deviceName)}
          <button type="submit">Connect</button>
        </form>
        <p><a href="/account">Cancel</a></p>
      </main>`,
    ),
    { 'Content-Security-Policy': CONNECT_CSP },
  );
}

export function registerAuthorize(router: Router, deps: PageDeps): void {
  router.get(
    '/authorize',
    pageHandler((req) => {
      // Checked before sign-in: a link for another client or address never gets further.
      const request = parseAuthorize(req.query);
      if (!request) return refused();
      return connectPage(signedIn(deps, req), request);
    }),
  );

  router.post(
    '/authorize',
    pageHandler(async (req) => {
      const { session, form } = await sessionForm(deps, req);
      const request = parseAuthorize(form);
      if (!request) return refused();
      return redirect(issueCode(deps.db, session.account.id, request, deps.clock()));
    }),
  );
}
