import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { COACH_TOOLS, listTools, type Grants } from '@openrun/coach';
import { InvalidRequestError } from '@openrun/engine';
import type { IsoDate, PlanRequest, Session } from '@openrun/engine';
import * as training from '@openrun/training';
import {
  applyOperation,
  emptyDocument,
  fingerprint,
  makeOperation,
  type Operation,
  type OperationBody,
  type TrainingDocument,
} from '@openrun/training';
import { PasswordHasher } from './passwords.js';
import { SERVER_VERSION } from './sync.js';
import {
  connectAssistant,
  connectDevice,
  count,
  setUpAdmin,
  signUpRunner,
  startTestServer,
  type TestServer,
} from './test-helpers.js';

// Passes through to the real engine; one test makes it refuse at apply time
vi.mock('@openrun/training', async (original) => {
  const actual = await original<typeof training>();
  return { ...actual, applyOperation: vi.fn(actual.applyOperation) };
});

const TODAY: IsoDate = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const ADA = { name: 'Ada', password: 'ada password 1' };
const BO = { name: 'Bo', password: 'bo password 12' };
const REQUEST = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;
const MODERN = '2026-07-28';
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';

const fastHasher = new PasswordHasher({
  derive: (password, salt, keyBytes) =>
    Promise.resolve(
      createHash('sha256').update(password).update(salt).digest().subarray(0, keyBytes),
    ),
});

let server: TestServer;
let phone: string;
let token: string;

beforeEach(async () => {
  server = await startTestServer({ now: new Date(AT), hasher: fastHasher });
  const admin = await setUpAdmin(server);
  await signUpRunner(server, admin, ADA);
  await signUpRunner(server, admin, BO);
  phone = await connectDevice(server, { ...ADA, deviceName: 'iPhone' });
  token = (await connectAssistant(server, ADA)).access_token;
});

afterEach(async () => {
  await server.close();
});

interface Answer {
  status: number;
  headers: Headers;
  text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked by the tests
  body: any;
}

async function post(
  body: unknown,
  headers: Record<string, string> = {},
  key: string | null = token,
): Promise<Answer> {
  const res = await fetch(`${server.url}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(key && { Authorization: `Bearer ${key}` }),
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    text,
    body:
      text && res.headers.get('content-type')?.startsWith('application/json')
        ? JSON.parse(text)
        : null,
  };
}

let ids = 0;
const rpc = (method: string, params?: object) => ({
  jsonrpc: '2.0',
  id: ++ids,
  method,
  ...(params && { params }),
});

/** A 2025-11-25 tool call; the text and whether it is an error. */
async function tool(
  name: string,
  args: object = {},
  key: string = token,
): Promise<{ text: string; isError: boolean }> {
  const res = await post(
    rpc('tools/call', { name, arguments: args }),
    { 'MCP-Protocol-Version': '2025-11-25' },
    key,
  );
  expect(res.status).toBe(200);
  const [content] = res.body.result.content as { text: string }[];
  return { text: content?.text ?? '', isError: res.body.result.isError };
}

const make = (body: OperationBody): Operation => makeOperation(body, { today: TODAY, at: AT }, []);

async function phoneSend(op: Operation, key = phone): Promise<number> {
  const status = await fetch(`${server.url}/api/document`, {
    headers: { Authorization: `Bearer ${key}`, 'OpenRun-Client-Version': '0.2.0' },
  });
  const stored =
    status.status === 200
      ? ((await status.json()) as {
          generation: string;
          version: number;
          document: TrainingDocument;
        })
      : undefined;
  const document = stored?.document ?? emptyDocument;
  const res = await fetch(`${server.url}/api/operations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'OpenRun-Client-Version': '0.2.0',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: `phone-${++ids}`,
      ...(stored && { generation: stored.generation }),
      base: stored?.version ?? 0,
      operation: op,
      expect: fingerprint(applyOperation(document, op).doc),
    }),
  });
  return res.status;
}

const startPlan = (key = phone) =>
  phoneSend(make({ op: 'startPlan', args: { request: REQUEST, id: 'p1', unit: 'km' } }), key);

/** The phone syncs in a language, which the account then keeps. */
async function phoneSpeaks(language: string, key = phone): Promise<void> {
  const res = await fetch(`${server.url}/api/status`, {
    headers: {
      Authorization: `Bearer ${key}`,
      'OpenRun-Client-Version': '0.2.0',
      'OpenRun-Language': language,
    },
  });
  expect(res.status).toBe(200);
}

const version = () =>
  (server.db.prepare('SELECT version FROM documents').get() as { version: number } | undefined)
    ?.version;

/** A run after today and another day of its week after today, to move it to. */
function movable(): { sessionId: string; toDate: IsoDate } {
  const row = server.db.prepare('SELECT document FROM documents').get() as { document: string };
  const doc = JSON.parse(row.document) as TrainingDocument;
  for (const week of doc.chain?.current.plan.weeks ?? []) {
    const runs = week.sessions.filter((s: Session) => s.kind === 'run' && s.date > TODAY);
    const run = runs[0];
    if (!run) continue;
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(`${week.startDate}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10) as IsoDate;
    });
    const toDate = days.find((d) => d > TODAY && d !== run.date);
    if (toDate) return { sessionId: run.id, toDate };
  }
  throw new Error('No session to move');
}

/** Previews moving a session; the preview id. */
async function previewMove(key: string = token): Promise<{
  id: string;
  move: { sessionId: string; toDate: IsoDate };
}> {
  const move = movable();
  const preview = await tool('move_session', move, key);
  expect(preview.isError).toBe(false);
  const id = /Preview id: (\S+)$/.exec(preview.text)?.[1];
  if (!id) throw new Error(`No preview id in ${preview.text}`);
  return { id, move };
}

describe('the /mcp transport', () => {
  it('no token gives 401 with resource_metadata and scope in WWW-Authenticate', async () => {
    const res = await post(rpc('ping'), {}, null);
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain(
      `resource_metadata="${server.url}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(challenge).toMatch(/scope="[^"]+"/);
  });

  it('a device key gives 401', async () => {
    const res = await post(rpc('ping'), {}, phone);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('GET and DELETE give 405', async () => {
    for (const method of ['GET', 'DELETE']) {
      const res = await fetch(`${server.url}/mcp`, {
        method,
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
      });
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });

  it('a foreign Origin gives 403, no Origin is fine', async () => {
    const foreign = await post(rpc('ping'), { Origin: 'https://evil.example' });
    expect(foreign.status).toBe(403);
    const own = await post(rpc('ping'), { Origin: server.url });
    expect(own.status).toBe(200);
    const none = await post(rpc('ping'));
    expect(none).toMatchObject({ status: 200, body: { jsonrpc: '2.0', result: {} } });
  });

  it('a notification gives 202 with no body', async () => {
    const res = await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(res.status).toBe(202);
    expect(res.text).toBe('');
  });

  it('initializes as openrun with the coach instructions', async () => {
    const res = await post(rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {} }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(res.body.result.serverInfo).toEqual({ name: 'openrun', version: SERVER_VERSION });
    expect(res.body.result.instructions).toContain('open openRun to put it on their Watch');
    expect(res.headers.get('mcp-session-id')).toBeNull();
  });

  it('an unsupported MCP-Protocol-Version gives 400', async () => {
    const res = await post(rpc('ping'), { 'MCP-Protocol-Version': '2024-01-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(-32022);
    expect(res.body.error.data.supported).toEqual(['2026-07-28', '2025-11-25']);
  });

  it('a 2026 request whose Mcp-Method differs from the body gives 400', async () => {
    const meta = { _meta: { [VERSION_KEY]: MODERN } };
    const headers = { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/list' };
    const ok = await post(rpc('tools/list', meta), headers);
    expect(ok.status).toBe(200);
    expect(ok.body.result.tools.length).toBeGreaterThan(0);

    const wrong = await post(rpc('tools/list', meta), { ...headers, 'Mcp-Method': 'tools/call' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe(-32020);
    const missing = await post(rpc('tools/list', meta), { 'MCP-Protocol-Version': MODERN });
    expect(missing.status).toBe(400);
    const versions = await post(rpc('tools/list', meta), {
      ...headers,
      'MCP-Protocol-Version': '2025-11-25',
    });
    expect(versions.status).toBe(400);
  });

  it('a 2026 tools/call needs Mcp-Name to match the tool, Base64 sentinel decoded', async () => {
    const call = rpc('tools/call', {
      name: 'profile',
      arguments: {},
      _meta: { [VERSION_KEY]: MODERN },
    });
    const headers = { 'MCP-Protocol-Version': MODERN, 'Mcp-Method': 'tools/call' };
    expect((await post(call, { ...headers, 'Mcp-Name': 'profile' })).status).toBe(200);
    const encoded = `=?base64?${Buffer.from('profile').toString('base64')}?=`;
    expect((await post(call, { ...headers, 'Mcp-Name': encoded })).status).toBe(200);
    expect((await post(call, { ...headers, 'Mcp-Name': 'fitness' })).status).toBe(400);
    expect((await post(call, headers)).status).toBe(400);
  });

  it('a 2026 request for an unknown method gives 404 with -32601', async () => {
    const res = await post(rpc('resources/list', { _meta: { [VERSION_KEY]: MODERN } }), {
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': 'resources/list',
    });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe(-32601);
  });

  it('malformed JSON gives a parse error and a batch an invalid request', async () => {
    const parse = await post('{"jsonrpc":');
    expect(parse.status).toBe(400);
    expect(parse.body).toEqual({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
    const batch = await post([rpc('ping')]);
    expect(batch.status).toBe(400);
    expect(batch.body.error.code).toBe(-32600);
  });

  it('another Content-Type gives 415', async () => {
    const res = await post(rpc('ping'), { 'Content-Type': 'text/plain' });
    expect(res.status).toBe(415);
  });

  it('the 121st request in a minute gives 429', async () => {
    for (let i = 0; i < 120; i++) expect((await post(rpc('ping'))).status).toBe(200);
    const res = await post(rpc('ping'));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    // Another connection has its own allowance
    const other = (await connectAssistant(server, ADA)).access_token;
    expect((await post(rpc('ping'), {}, other)).status).toBe(200);
    server.clock.set(new Date(Date.parse(AT) + 60_000));
    expect((await post(rpc('ping'))).status).toBe(200);
  });

  it('a body over 1 MiB gives 413', async () => {
    const res = await post({ ...rpc('ping'), padding: 'x'.repeat(1024 * 1024) });
    expect(res.status).toBe(413);
  });

  it('logs the method and outcome, never the arguments', async () => {
    await startPlan();
    await tool('session_detail', { sessionId: 'secret-session-id' });
    const line = server.logs.filter((l) => l.path === '/mcp').at(-1);
    expect(line).toMatchObject({ method: 'POST', status: 200, rpc: 'tools/call session_detail' });
    expect(JSON.stringify(server.logs)).not.toContain('secret-session-id');
  });
});

describe("the runner's language on /mcp", () => {
  const TUESDAY = {
    en: 'Tue 8 Dec: Easy run · 9.5 km',
    hu: 'dec. 8., kedd: Könnyű futás · 9,5 km',
  };

  it('is English until an app has said another', async () => {
    await startPlan();
    expect((await tool('plan_overview')).text).toContain(TUESDAY.en);
    await phoneSpeaks('hu-HU');
    expect((await tool('plan_overview')).text).toContain(TUESDAY.hu);
  });

  it('is English after an app has said German, which is not reviewed yet', async () => {
    await startPlan();
    await phoneSpeaks('de-DE');
    const { text } = await tool('plan_overview');
    // Its region still writes the numbers
    expect(text).toContain('Easy run · 9,5 km');
  });

  it('is each account’s own, also at the same moment', async () => {
    const boPhone = await connectDevice(server, { ...BO, deviceName: 'iPhone' });
    const bo = (await connectAssistant(server, BO)).access_token;
    await startPlan();
    await startPlan(boPhone);
    await phoneSpeaks('hu-HU');
    await phoneSpeaks('en-GB', boPhone);
    const answers = await Promise.all(
      [token, bo, token, bo].map((key) => tool('plan_overview', {}, key)),
    );
    const languages = answers.map(({ text }) => [
      text.includes(TUESDAY.hu),
      text.includes(TUESDAY.en),
    ]);
    const [hungarian, english] = [
      [true, false],
      [false, true],
    ];
    expect(languages).toEqual([hungarian, english, hungarian, english]);
  });

  it('can change between a preview and its apply, which saves the same note', async () => {
    await startPlan();
    await phoneSpeaks('hu-HU');
    const move = { sessionId: '2026-12-10-run-1', toDate: '2026-12-11' };
    const preview = await tool('move_session', move);
    expect(preview.text.split('\n')[0]).toBe('Áthelyezés péntekre: Folyamatos tempófutás');
    const id = /Preview id: (\S+)$/.exec(preview.text)?.[1] ?? '';
    await phoneSpeaks('en-GB');
    expect(await tool('apply_change', { preview_id: id })).toEqual({
      text: 'Applied: Move Continuous tempo to Friday. It reaches the Watch once the runner opens openRun.',
      isError: false,
    });
    const saved = server.db.prepare('SELECT operation FROM operations WHERE op_id = ?').get(id) as {
      operation: string;
    };
    expect(JSON.parse(saved.operation)).toMatchObject({
      entry: {
        id,
        note: {
          kind: 'move',
          session: 'tempo-continuous',
          fromDate: '2026-12-10',
          toDate: '2026-12-11',
        },
      },
    });
    await phoneSpeaks('hu-HU');
    expect((await tool('apply_change', { preview_id: id })).text).toBe(
      'Already applied: Áthelyezés péntekre: Folyamatos tempófutás.',
    );
    expect(JSON.stringify(server.logs)).not.toMatch(/hu-HU|en-GB|tempo|péntek/i);
  });
});

describe('the coach tools on /mcp', () => {
  it('apply_change ends the change with one full stop when its last word has its own', async () => {
    await startPlan();
    await phoneSpeaks('hu-HU');
    const trip = { start: '2026-12-14', end: '2026-12-18', running: 'none' };
    const preview = await tool('go_away', trip);
    expect(preview.text.split('\n')[0]).toBe('Távollét: dec. 14–18.');
    const id = /Preview id: (\S+)$/.exec(preview.text)?.[1] ?? '';
    expect((await tool('apply_change', { preview_id: id })).text).toBe(
      'Applied: Távollét: dec. 14–18. It reaches the Watch once the runner opens openRun.',
    );
    expect((await tool('apply_change', { preview_id: id })).text).toBe(
      'Already applied: Távollét: dec. 14–18.',
    );
  });

  it("tools/list lists only the grant's tools", async () => {
    const grants: Grants = {
      plan: 'see',
      runs: 'none',
      fitness: 'see',
      profile: 'none',
      strength: 'none',
    };
    server.db.prepare('UPDATE assistants SET grants = ?').run(JSON.stringify(grants));
    const res = await post(rpc('tools/list'));
    const names = (res.body.result.tools as { name: string }[]).map((t) => t.name);
    expect(names).toEqual(listTools(COACH_TOOLS, grants).map((t) => t.name));
    expect(names).not.toContain('apply_change');
    expect((await tool('list_runs')).isError).toBe(true);
  });

  it("plan_overview uses the runner's today", async () => {
    await startPlan();
    await fetch(`${server.url}/api/status`, {
      headers: {
        Authorization: `Bearer ${phone}`,
        'OpenRun-Client-Version': '0.2.0',
        'OpenRun-Time-Zone': 'Europe/Budapest',
      },
    });
    server.clock.set(new Date('2026-12-21T23:30:00Z'));
    token = (await connectAssistant(server, ADA)).access_token;
    expect((await tool('plan_overview')).text).toContain('22 Dec 2026');
  });

  it("a preview then apply_change saves a new version and the phone's pull sees it", async () => {
    await startPlan();
    const before = version() ?? 0;
    const { id, move } = await previewMove();
    expect(version()).toBe(before);
    const applied = await tool('apply_change', { preview_id: id });
    expect(applied.isError).toBe(false);
    expect(version()).toBe(before + 1);

    const generation = (
      server.db.prepare('SELECT generation FROM documents').get() as { generation: string }
    ).generation;
    const pull = await fetch(
      `${server.url}/api/operations?generation=${generation}&after=${before}`,
      { headers: { Authorization: `Bearer ${phone}`, 'OpenRun-Client-Version': '0.2.0' } },
    );
    const { operations } = (await pull.json()) as {
      operations: { id: string; operation: Operation }[];
    };
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({ id, operation: { op: 'moveSession', args: move } });
    const logged = server.db
      .prepare(
        'SELECT d.client FROM operations o JOIN devices d ON d.id = o.device_id WHERE o.op_id = ?',
      )
      .get(id) as { client: string };
    expect(logged.client).toBe('assistant');
  });

  it('apply_change after the phone changed the plan is refused and saves nothing', async () => {
    await startPlan();
    const { id, move } = await previewMove();
    expect(
      await phoneSend(
        make({
          op: 'moveSession',
          args: move,
          entry: {
            id: 'phone-move',
            note: {
              kind: 'move',
              session: 'easy',
              fromDate: move.sessionId.slice(0, 10),
              toDate: move.toDate,
            },
          },
        }),
      ),
    ).toBe(200);
    const after = version();
    const res = await tool('apply_change', { preview_id: id });
    expect(res.isError).toBe(true);
    expect(res.text).toContain('preview the change again');
    expect(version()).toBe(after);
  });

  it("an engine refusal comes back as the tool's error text", async () => {
    await startPlan();
    const before = version();
    const { id } = await previewMove();
    vi.mocked(training.applyOperation).mockImplementationOnce(() => {
      throw new InvalidRequestError('toDate', 'is not in the plan');
    });
    const res = await tool('apply_change', { preview_id: id });
    expect(res).toEqual({ text: 'toDate: is not in the plan', isError: true });
    expect(version()).toBe(before);
  });

  it('the same preview applied twice saves once', async () => {
    await startPlan();
    const before = version() ?? 0;
    const { id } = await previewMove();
    expect((await tool('apply_change', { preview_id: id })).isError).toBe(false);
    const again = await tool('apply_change', { preview_id: id });
    expect(again.isError).toBe(false);
    expect(again.text).toMatch(/^Already applied: Move .+\.$/);
    expect(version()).toBe(before + 1);
    expect(count(server.db, 'operations', 'op_id = ?', id)).toBe(1);
  });

  it("another assistant of the account retrying an applied preview gets 'is unknown'", async () => {
    await startPlan();
    const { id } = await previewMove();
    expect((await tool('apply_change', { preview_id: id })).isError).toBe(false);
    const other = (await connectAssistant(server, ADA)).access_token;
    const res = await tool('apply_change', { preview_id: id }, other);
    expect(res.isError).toBe(true);
    expect(res.text).toContain('is unknown');
  });

  it("keeps one assistant's previews from another on the same account", async () => {
    await startPlan();
    const { id } = await previewMove();
    const other = (await connectAssistant(server, ADA)).access_token;
    for (let i = 0; i < 20; i++) await previewMove(other);
    const res = await tool('apply_change', { preview_id: id }, other);
    expect(res.isError).toBe(true);
    expect(res.text).toContain('is unknown');
    expect((await tool('apply_change', { preview_id: id })).isError).toBe(false);
  });

  it("keeps one account's previews from another", async () => {
    await startPlan();
    const { id } = await previewMove();
    const bo = (await connectAssistant(server, BO)).access_token;
    const res = await post(
      rpc('tools/call', { name: 'apply_change', arguments: { preview_id: id } }),
      {},
      bo,
    );
    expect(res.body.result.isError).toBe(true);
    expect(res.body.result.content[0].text).toContain('is unknown');
  });
});
