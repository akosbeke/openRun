import type { Access, Category, Grants } from '@plansays/coach';
import type { Text } from '@plansays/text';
import { MAX_ASSISTANTS, assistantsFull } from '../assistants.js';
import { CATEGORIES, UNNAMED, parseScopes } from '../clients.js';
import { html, page, type Html } from '../html.js';
import { htmlReply, redirect, type Reply, type Request, type Router } from '../http.js';
import { keepLanguage } from '../language.js';
import {
  CLIENT_ID,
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

/** The access the consent page offers for each category. */
const OFFERED = {
  plan: ['none', 'see', 'change'],
  runs: ['none', 'see'],
  fitness: ['none', 'see'],
  profile: ['none', 'see'],
  strength: ['none', 'see', 'change'],
} as const satisfies Record<Category, readonly Access[]>;

function cantConnect(text: Text, status: number, why: string, extra?: Html): Reply {
  const { title } = text.server.connect.failed;
  return messagePage(text, status, { title, text: why }, extra);
}

const refused = (text: Text, fromApp: boolean) =>
  cantConnect(text, 400, text.server.connect.failed.badLink[fromApp ? 'app' : 'assistant']);

// A page, not a redirect: a link can't use this server to bounce someone to a registered address.
const unknownScope = (text: Text) =>
  cantConnect(text, 400, text.server.connect.failed.unknownAccess);

const tooManyAssistants = (req: Request, text: Text) =>
  cantConnect(
    text,
    409,
    text.server.connect.failed.tooManyAssistants(MAX_ASSISTANTS),
    html`<p><a href="${keepLanguage(req, '/account')}">${text.server.account.title}</a></p>`,
  );

function connectPage(req: Request, text: Text, session: Session, request: AppRequest): Reply {
  const { pageTitle, action, device } = text.server.connect;
  return htmlReply(
    200,
    page(
      text.language,
      pageTitle,
      html`<main>
        <h1>${device.title}</h1>
        <p>${device.asks(request.deviceName, session.account.name)}</p>
        <p>${device.onlyIfYou}</p>
        <form method="post" action="${keepLanguage(req, '/authorize')}">
          ${tokenField(session)} ${hidden('client_id', CLIENT_ID)}
          ${hidden('redirect_uri', REDIRECT_URI)} ${hidden('state', request.state)}
          ${hidden('code_challenge', request.codeChallenge)}
          ${hidden('code_challenge_method', 'S256')} ${hidden('device_name', request.deviceName)}
          <button type="submit">${action}</button>
        </form>
        <p><a href="${keepLanguage(req, '/account')}">${text.shared.cancel}</a></p>
      </main>`,
    ),
    { 'Content-Security-Policy': connectCsp('run.plansays.app:') },
  );
}

function consentPage(
  req: Request,
  text: Text,
  session: Session,
  request: AssistantRequest,
  grants: Grants,
): Reply {
  const { pageTitle, action, assistant } = text.server.connect;
  const { name } = request.client;
  const choice = assistant.accessOption;
  const back = new URL(request.redirectUri);
  return htmlReply(
    200,
    page(
      text.language,
      pageTitle,
      html`<main>
        <h1>${assistant.title}</h1>
        <p>${name === UNNAMED ? assistant.asksUnnamed : assistant.asks(name)}</p>
        <p>${assistant.goesBack(back.host)}</p>
        <form method="post" action="${keepLanguage(req, '/authorize')}">
          ${tokenField(session)} ${hidden('client_id', request.client.id)}
          ${hidden('redirect_uri', request.redirectUri)} ${hidden('state', request.state)}
          ${hidden('code_challenge', request.codeChallenge)}
          ${hidden('code_challenge_method', 'S256')} ${hidden('resource', request.resource)}
          <fieldset>
            <legend>${assistant.mayUse}</legend>
            ${CATEGORIES.map(
              (category) =>
                html`<label for="${category}">${assistant.category[category]}</label>
                  <select id="${category}" name="${category}">
                    ${OFFERED[category].map((access) =>
                      access === grants[category]
                        ? html`<option value="${access}" selected>${choice[access]}</option>`
                        : html`<option value="${access}">${choice[access]}</option>`,
                    )}
                  </select>`,
            )}
          </fieldset>
          <button type="submit" name="answer" value="connect">${action}</button>
          <button type="submit" name="answer" value="cancel">${text.shared.cancel}</button>
        </form>
      </main>`,
    ),
    { 'Content-Security-Policy': connectCsp(back.origin) },
  );
}

/** The access chosen on the consent page, if every category has one it offers. */
function chosenGrants(form: URLSearchParams): Grants | undefined {
  const pick = (category: Category): Access | undefined =>
    OFFERED[category].find((a) => a === single(form, category));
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
  async function checked(
    req: Request,
    text: Text,
    fields: URLSearchParams,
  ): Promise<AuthorizeRequest> {
    const now = deps.clock();
    const fromApp = single(fields, 'client_id') === CLIENT_ID;
    if (!fromApp) {
      const keys = [networkKey(deps, req)];
      if (!limiter.check(keys, now)) stop(tooManyTries(text, limiter));
      limiter.fail(keys, now);
    }
    const request = await parseAuthorize(fields, {
      db: deps.db,
      now,
      resource: mcpResource(deps.config),
      fetchDocument: deps.fetchDocument,
    });
    return request ?? stop(refused(text, fromApp));
  }

  const back = (request: AuthorizeRequest, params: Record<string, string>) =>
    redirect(redirectBack(request, params, issuer(deps.config)));

  router.get(
    '/authorize',
    pageHandler(async (req, text) => {
      // Checked before sign-in: a link for an unknown client or address never gets further.
      const request = await checked(req, text, req.query);
      const session = signedIn(deps, req);
      if (request.kind === 'app') return connectPage(req, text, session, request);
      const scopes = req.query.getAll('scope');
      const grants = scopes.length > 1 ? undefined : parseScopes(scopes[0]);
      if (!grants) return unknownScope(text);
      return consentPage(req, text, session, request, grants);
    }),
  );

  router.post(
    '/authorize',
    pageHandler(async (req, text) => {
      const { session, form } = await sessionForm(deps, req, text);
      const request = await checked(req, text, form);
      const accountId = session.account.id;
      if (request.kind === 'app') {
        return back(request, { code: issueCode(deps.db, accountId, request, deps.clock()) });
      }
      const answer = single(form, 'answer');
      if (answer === 'cancel') return back(request, { error: 'access_denied' });
      const grants = answer === 'connect' ? chosenGrants(form) : undefined;
      if (!grants) return refused(text, false);
      if (assistantsFull(deps.db, accountId)) return tooManyAssistants(req, text);
      const code = issueCode(deps.db, accountId, { ...request, grants }, deps.clock());
      return back(request, { code });
    }),
  );
}
