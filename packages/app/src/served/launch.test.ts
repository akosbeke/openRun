import type { IsoDate } from '@plansays/engine';
import { emptyDocument } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import exampleJson from '../lib/export/example-export.json';
import { chainOf } from '../lib/export/collect';
import type { ExportTraining } from '../lib/export/collect';

const pages = vi.hoisted(() => ({ openSignIn: vi.fn(), reloadPage: vi.fn() }));
vi.mock('./pages', () => pages);

const today = '2026-12-16' as IsoDate;
const doc: TrainingDocument = {
  ...emptyDocument,
  chain: chainOf((exampleJson as unknown as { training: ExportTraining }).training),
  unit: 'mi',
};
const json = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });
const status = { account: 'Ana', minimumClient: '0.6.0' };
const stored = (document: TrainingDocument, version: number) =>
  json(200, { generation: 'gen-1', version, document });

type Answer = Response | Error;
let requests: { path: string; init: RequestInit }[];
// By method and path, in the order they are given
let answers: Record<string, Answer[]>;

// A fresh module is a fresh launch
async function launch() {
  vi.resetModules();
  const { loadTraining } = await import('./launch');
  const ready = await loadTraining();
  return { ready, ...(await import('../lib/storage')) };
}

beforeEach(() => {
  localStorage.clear();
  requests = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const path = input.slice(window.location.origin.length);
    if (path === '/health') return json(200, { app: 'plansays', server: '0.6.0' });
    requests.push({ path, init });
    const answer = answers[`${init.method} ${path}`]?.shift();
    if (answer === undefined) throw new Error(`no answer for ${init.method} ${path}`);
    if (answer instanceof Error) throw answer;
    return answer;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("puts the server's training and what to sync from in memory", async () => {
  answers = {
    'GET /api/status': [json(200, { ...status, generation: 'gen-1', version: 7 })],
    'GET /api/document': [stored(doc, 7)],
  };
  const { ready, readWriteStorage } = await launch();
  expect(ready).toBe(true);
  const { loadTrainingDocument } = await import('../lib/trainingStore');
  const { loadSyncState } = await import('../lib/sync/state');
  const { readStoredFormat } = await import('../lib/storedFormat');
  expect(readStoredFormat(readWriteStorage)).toBe('ok');
  expect(loadTrainingDocument(readWriteStorage, today).doc.chain?.currentId).toBe(
    doc.chain?.currentId,
  );
  expect(loadSyncState(readWriteStorage, today)).toMatchObject({
    connection: { address: window.location.origin, account: 'Ana', generation: 'gen-1' },
    confirmed: { version: 7 },
    queue: [],
  });
  expect(localStorage.length).toBe(0);
});

it.each([
  ['makes an empty document', json(201, { generation: 'gen-1', version: 0 }), emptyDocument, 0],
  ['reads the document that a phone made meanwhile', json(409, { status: 'notEmpty' }), doc, 2],
])('%s for an account without one', async (_, upload, read, version) => {
  answers = {
    'GET /api/status': [json(200, status)],
    'GET /api/document': [json(404, { status: 'empty' }), stored(read, version)],
    'POST /api/document': [upload],
  };
  const { ready, readWriteStorage } = await launch();
  expect(ready).toBe(true);
  const sent = requests.find((r) => r.init.method === 'POST');
  expect(JSON.parse(String(sent?.init.body))).toEqual({
    document: JSON.parse(JSON.stringify(emptyDocument)) as unknown,
    tracks: {},
  });
  const { loadSyncState } = await import('../lib/sync/state');
  expect(loadSyncState(readWriteStorage, today)).toMatchObject({ confirmed: { version } });
});

it.each(['status', 'document'])(
  'goes to the sign-in page when the %s needs a session',
  async (which) => {
    const ended = json(401, { status: 'unauthorized' });
    answers = {
      'GET /api/status': [which === 'status' ? ended : json(200, status)],
      'GET /api/document': [ended],
    };
    expect((await launch()).ready).toBe(false);
    expect(pages.openSignIn).toHaveBeenCalledOnce();
  },
);

it.each<[string, Answer, Answer]>([
  ['no answer', new TypeError('offline'), new TypeError('offline')],
  ['no answer to the second request', json(200, status), new TypeError('offline')],
  ['a document it cannot read', json(200, status), json(200, { generation: 'g', version: 1 })],
  ['a document that is refused', json(200, status), json(403, { status: 'forbidden' })],
])('does not start with %s', async (_, first, second) => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  answers = { 'GET /api/status': [first], 'GET /api/document': [second] };
  await expect(launch()).rejects.toThrow('The training could not be loaded');
  expect(pages.openSignIn).not.toHaveBeenCalled();
  vi.mocked(console.warn).mockRestore();
});

it('loads again when Back brings the page out of the cache of the browser', async () => {
  answers = {
    'GET /api/status': [json(200, { ...status, generation: 'gen-1', version: 7 })],
    'GET /api/document': [stored(doc, 7)],
  };
  await launch();
  const shown = (persisted: boolean) =>
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
  shown(false);
  expect(pages.reloadPage).not.toHaveBeenCalled();
  shown(true);
  expect(pages.reloadPage).toHaveBeenCalled();
});
