import { summarize } from '@plansays/engine';
import type { RunRecord } from '@plansays/engine';
import {
  applyOperation,
  emptyDocument,
  fingerprint,
  makeOperation,
  newChainState,
} from '@plansays/training';
import type { Operation, TrainingDocument } from '@plansays/training';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import runFixture from '../test/fixtures/run.json';
import { fixturePlans } from '../test/plans';

const pages = vi.hoisted(() => ({ openSignIn: vi.fn(), reloadPage: vi.fn() }));
vi.mock('./pages', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./pages')>()),
  ...pages,
}));

const NOW = '2026-12-11T12:00:00';
const GENERATION = 'gen-1';
const run = runFixture as unknown as RunRecord;
const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });

// The server's side: its document, its log and what it was asked
let doc: TrainingDocument;
let log: { version: number; id: string; operation: Operation }[];
let requests: string[];
// Answers in place of the server's
let instead: (() => Response) | undefined;

function apply(id: string, operation: Operation): Response {
  doc = applyOperation(doc, operation).doc;
  log.push({ version: log.length + 1, id, operation });
  return json(200, {
    status: 'applied',
    generation: GENERATION,
    version: log.length,
    fingerprint: fingerprint(doc),
    outcome: { kind: 'none' },
  });
}

function answer(method: string, url: URL, body: unknown): Response {
  if (url.pathname === '/health') return json(200, { app: 'plansays', server: '0.6.0' });
  requests.push(`${method} ${url.pathname}`);
  if (instead) return instead();
  switch (`${method} ${url.pathname}`) {
    case 'GET /api/status':
      return json(200, { account: 'Ana', minimumClient: '0.6.0' });
    case 'GET /api/document':
      return json(200, { generation: GENERATION, version: log.length, document: doc });
    case `GET /api/tracks/${run.id}`:
      return json(200, { track: run.track });
    case 'GET /api/operations': {
      const from = Number(url.searchParams.get('after'));
      return json(200, { operations: log.filter((e) => e.version > from), more: false });
    }
    case 'POST /api/operations': {
      const { id, operation } = body as { id: string; operation: Operation };
      return apply(id, operation);
    }
  }
  throw new Error(`Not expected: ${method} ${url.pathname}`);
}

const opened = vi.fn();

// A fresh module is a fresh load of the page
async function load(hash = '#/today?date=2026-12-11') {
  window.location.hash = hash;
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await act(async () => {
    await import('../main');
  });
}
const open = (hash: string) => act(async () => void (window.location.hash = hash));
const comeBack = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')));
const sent = () => requests.filter((r) => r === 'POST /api/operations');

async function easeBackIn() {
  fireEvent.click(await screen.findByRole('button', { name: 'Ease back in' }));
  const preview = within(await screen.findByRole('dialog', { name: 'Proposed change' }));
  await act(async () => void fireEvent.click(preview.getByRole('button', { name: 'Apply' })));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
  vi.stubGlobal('__SERVED__', true);
  vi.stubGlobal('localStorage', new Storage());
  vi.stubGlobal('sessionStorage', new Storage());
  vi.stubGlobal('indexedDB', { open: opened });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) =>
    answer(
      init.method ?? 'GET',
      new URL(input),
      typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    ),
  );
  doc = {
    ...emptyDocument,
    chain: newChainState(fixturePlans.benchmark, 'plan-1'),
    runs: [summarize(run)],
    unit: 'km',
  };
  log = [];
  requests = [];
  instead = undefined;
});
afterEach(() => {
  // The root of main is not one that cleanup knows
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

// First in the file: only on the first load does StrictMode run the effects again late enough for a
// tap to land before
it('keeps the preview of a tap that comes as soon as the button is there', async () => {
  const tapped = vi.fn();
  const tapAtOnce = new MutationObserver(() => {
    const button = screen.queryByText('Ease back in');
    if (!button) return;
    tapAtOnce.disconnect();
    button.click();
    tapped();
  });
  tapAtOnce.observe(document.body, { subtree: true, childList: true });
  await load();
  await waitFor(() => expect(tapped).toHaveBeenCalledOnce());
  // It can be there for a moment and close again, so this looks once the effects have run
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  screen.getByRole('dialog', { name: 'Proposed change' });
});

it('leaves nothing in the browser after a load, a plan change and an opened run', async () => {
  await load();
  await easeBackIn();
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(doc.chain?.current.history).toHaveLength(1);
  expect(requests).not.toContain(`GET /api/tracks/${run.id}`);

  await open(`#/run/${run.id}?date=2026-12-11`);
  await waitFor(() => expect(document.querySelector('.hr-chart')).not.toBeNull());
  expect(requests).toContain(`GET /api/tracks/${run.id}`);

  expect({ ...localStorage }).toEqual({});
  expect({ ...sessionStorage }).toEqual({});
  expect(opened).not.toHaveBeenCalled();
});

it('keeps the theme and the language for the next visit', async () => {
  await load('#/settings?date=2026-12-11');
  fireEvent.click(await screen.findByRole('button', { name: 'Dark' }));
  fireEvent.click(screen.getByRole('button', { name: /^Language/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Magyar' }));
  expect({ ...localStorage }).toEqual({ 'plansays.theme': 'dark', 'plansays.language': 'hu' });
});

it('shows the server in Settings, and only the export under Your data', async () => {
  await load('#/settings?date=2026-12-11');
  const group = (await screen.findByRole('heading', { name: 'Your server' })).closest('div');
  expect(group?.textContent).toContain('Signed in as Ana');
  expect(document.body.textContent).not.toMatch(/this phone|Connect a server/);
  await open('#/settings/data?date=2026-12-11');
  await screen.findByRole('button', { name: /^Export everything/ });
  expect(screen.queryByText('Restore from a file')).toBeNull();
  expect(screen.queryByText('Delete my data')).toBeNull();
});

it('shows what another device changed when the page is looked at again', async () => {
  await load('#/settings?date=2026-12-11');
  const miles = await screen.findByRole('button', { name: 'miles' });
  expect(miles.getAttribute('aria-pressed')).toBe('false');
  const at = { today: '2026-12-11', at: '2026-12-11T11:00:00.000Z' };
  apply('phone-1', makeOperation({ op: 'setUnit', args: { unit: 'mi' } }, at, []));
  await comeBack();
  await waitFor(() => expect(miles.getAttribute('aria-pressed')).toBe('true'));
});

it('says on top of the page that changes wait, until they are sent', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await load();
  await screen.findByRole('button', { name: 'Ease back in' });
  instead = () => {
    throw new TypeError('offline');
  };
  await easeBackIn();
  const said = "Can't reach the server. 1 change isn't saved yet, so keep this page open.";
  const notice = (await screen.findByText(said)).closest('section');
  instead = undefined;
  fireEvent.click(within(notice as HTMLElement).getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByText(said)).toBeNull());
  expect(doc.chain?.current.history).toHaveLength(1);
});

it('says what is lost when the session ended with a change waiting', async () => {
  await load();
  await screen.findByRole('button', { name: 'Ease back in' });
  instead = () => json(401, { status: 'unauthorized' });
  await easeBackIn();
  await screen.findByText(
    "You're signed out, so nothing is saved here anymore. 1 change didn't reach your server.",
  );
  expect(pages.openSignIn).not.toHaveBeenCalled();
  // The next one at this computer may be someone else
  expect(screen.queryByRole('heading', { level: 1, name: 'Today' })).toBeNull();
  expect(screen.queryByRole('navigation')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(pages.openSignIn).toHaveBeenCalledOnce();
});

it('goes to the sign-in page, without the app, when nobody is signed in', async () => {
  instead = () => json(401, { status: 'unauthorized' });
  await load();
  expect(pages.openSignIn).toHaveBeenCalledOnce();
  expect(document.getElementById('root')?.textContent).toBe('');
});

it('says that it could not start when the server cannot be read', async () => {
  const fail = vi.fn();
  vi.stubGlobal('plansaysSplash', { fail, ready: vi.fn() });
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  instead = () => json(500, {});
  await load();
  await waitFor(() => expect(fail).toHaveBeenCalledOnce());
  expect(logged).toHaveBeenCalledWith('Could not start: TrainingNotLoadedError');
  expect(document.getElementById('root')?.textContent).toBe('');
});
