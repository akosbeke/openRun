import type { Access, Category, Grants } from '@openrun/coach';
import { MAX_ASSISTANTS, assistantsFull } from '../assistants.js';
import { CATEGORIES, parseScopes } from '../clients.js';
import { html, page } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import {
  CLIENT_ID,
  CLIENT_NAME,
  REDIRECT_URI,
  issueCode,
  parseAuthorize,
  redirectBack,
  single,
  type AppRequest,
  type AssistantRequest,
  type AuthorizeRequest,
} from '../oauth.js';
import type { Session } from '../sessions.js';
import { issuer, mcpResource } from '../wellKnown.js';
import {
  hidden,
  messagePage,
  networkKey,
  pageHandler,
  sessionForm,
  signedIn,
  stop,
  tokenField,
  tooManyTries,
  type PageDeps,
} from './common.js';

// Browsers apply form-action to the redirect after the post too, so it must allow the client's address.
const connectCsp = (redirectOrigin: string) =>
  `default-src 'self'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'`;

/** Each category's label and the access the consent page offers for it. */
export const ROWS = {
  plan: { label: 'Plan', offered: ['none', 'see', 'change'] },
  runs: { label: 'Runs', offered: ['none', 'see'] },
  fitness: { label: 'Fitness', offered: ['none', 'see'] },
  profile: { label: 'Profile', offered: ['none', 'see'] },
  strength: { label: 'Strength', offered: ['none', 'see', 'change'] },
} as const satisfies Record<Category, { label: string; offered: readonly Access[] }>;

export const CHOICES: Record<Access, string> = {
  none: 'Nothing',
  see: 'See',
  change: 'See and change',
};

const refused = (fromApp: boolean) =>
  messagePage(
    400,
    'Can’t connect',
    `This connect link is not valid. Start connecting again from the ${fromApp ? 'app' : 'assistant'}.`,
  );

// A page, not a redirect: a link can't use this server to bounce someone to a registered address.
const unknownScope = () =>
  messagePage(
    400,
    'Can’t connect',
    'The assistant asks for access this server doesn’t offer. Start connecting again from the assistant.',
  );

const tooManyAssistants = () =>
  messagePage(
    409,
    'Can’t connect',
    `You have ${MAX_ASSISTANTS} assistants connected. Disconnect one on your account page first.`,
    html`<p><a href="/account">Account</a></p>`,
  );

function connectPage(session: Session, request: AppRequest): Reply {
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
    { 'Content-Security-Policy': connectCsp('openrun:') },
  );
}

function consentPage(session: Session, request: AssistantRequest, grants: Grants): Reply {
  const back = new URL(request.redirectUri);
  return htmlReply(
    200,
    page(
      'Connect',
      html`<main>
        <h1>Connect an assistant</h1>
        <p>
          ${request.client.name} wants to read and change your training. The name comes from the
          assistant and isn’t checked.
        </p>
        <p>After you connect, you go back to ${back.host}.</p>
        <form method="post" action="/authorize">
          ${tokenField(session)} ${hidden('client_id', request.client.id)}
          ${hidden('redirect_uri', request.redirectUri)} ${hidden('state', request.state)}
          ${hidden('code_challenge', request.codeChallenge)}
          ${hidden('code_challenge_method', 'S256')} ${hidden('resource', request.resource)}
          <fieldset>
            <legend>What it may use</legend>
            ${CATEGORIES.map(
              (category) =>
                html`<label for="${category}">${ROWS[category].label}</label>
                  <select id="${category}" name="${category}">
                    ${ROWS[category].offered.map((access) =>
                      access === grants[category]
                        ? html`<option value="${access}" selected>${CHOICES[access]}</option>`
                        : html`<option value="${access}">${CHOICES[access]}</option>`,
                    )}
                  </select>`,
            )}
          </fieldset>
          <button type="submit" name="answer" value="connect">Connect</button>
          <button type="submit" name="answer" value="cancel">Cancel</button>
        </form>
      </main>`,
    ),
    { 'Content-Security-Policy': connectCsp(back.origin) },
  );
}

/** The access chosen on the consent page, if every category has one it offers. */
function chosenGrants(form: URLSearchParams): Grants | undefined {
  const pick = (category: Category): Access | undefined =>
    ROWS[category].offered.find((a) => a === single(form, category));
  const [plan, runs, fitness, profile, strength] = [
    pick('plan'),
    pick('runs'),
    pick('fitness'),
    pick('profile'),
    pick('strength'),
  ];
  if (!plan || !runs || !fitness || !profile || !strength) return undefined;
  return { plan, runs, fitness, profile, strength };
}

export function registerAuthorize(router: Router, deps: PageDeps): void {
  const limiter = deps.limits.clientLookup;

  /** The request, or a stop with an error page: nothing goes back to an address not yet checked. */
  async function checked(req: Request, fields: URLSearchParams): Promise<AuthorizeRequest> {
    const now = deps.clock();
    const fromApp = single(fields, 'client_id') === CLIENT_ID;
    if (!fromApp) {
      const keys = [networkKey(deps, req)];
      if (!limiter.check(keys, now)) stop(tooManyTries());
      limiter.fail(keys, now);
    }
    const request = await parseAuthorize(fields, {
      db: deps.db,
      now,
      resource: mcpResource(deps.config),
      fetchDocument: deps.fetchDocument,
    });
    return request ?? stop(refused(fromApp));
  }

  const back = (request: AuthorizeRequest, params: Record<string, string>) =>
    redirect(redirectBack(request, params, issuer(deps.config)));

  router.get(
    '/authorize',
    pageHandler(async (req) => {
      // Checked before sign-in: a link for an unknown client or address never gets further.
      const request = await checked(req, req.query);
      const session = signedIn(deps, req);
      if (request.kind === 'app') return connectPage(session, request);
      const scopes = req.query.getAll('scope');
      const grants = scopes.length > 1 ? undefined : parseScopes(scopes[0]);
      if (!grants) return unknownScope();
      return consentPage(session, request, grants);
    }),
  );

  router.post(
    '/authorize',
    pageHandler(async (req) => {
      const { session, form } = await sessionForm(deps, req);
      const request = await checked(req, form);
      const accountId = session.account.id;
      if (request.kind === 'app') {
        return back(request, { code: issueCode(deps.db, accountId, request, deps.clock()) });
      }
      const answer = single(form, 'answer');
      if (answer === 'cancel') return back(request, { error: 'access_denied' });
      const grants = answer === 'connect' ? chosenGrants(form) : undefined;
      if (!grants) return refused(false);
      if (assistantsFull(deps.db, accountId)) return tooManyAssistants();
      const code = issueCode(deps.db, accountId, { ...request, grants }, deps.clock());
      return back(request, { code });
    }),
  );
}
