import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const example = fileURLToPath(
  new URL('../../app/src/lib/export/example-export.json', import.meta.url),
);
const connector = fileURLToPath(new URL('../dist/cli/connector.js', import.meta.url));
// The example plan's week 3 runs 7 to 13 Dec 2026
const TODAY = '2026-12-09';

beforeAll(() => {
  execFileSync(
    process.execPath,
    [fileURLToPath(import.meta.resolve('typescript/bin/tsc')), '-p', 'tsconfig.build.json'],
    {
      cwd: root,
    },
  );
}, 120_000);

type Reply = {
  result: {
    serverInfo: { name: string };
    tools: { name: string }[];
    content: { text: string }[];
    structuredContent: { previewId: string };
    isError: boolean;
    resultType: string;
    supportedVersions: string[];
  };
};

function at<T>(list: T[], i: number): T {
  const item = list[i];
  if (item === undefined) throw new Error(`no item ${i}`);
  return item;
}

// Sends the lines, closes stdin and collects the replies once the connector exits
function converse(args: string[], requests: object[]) {
  return new Promise<{ replies: Reply[]; stderr: string; code: number | null }>((resolve) => {
    const child = spawn(process.execPath, [connector, ...args]);
    let out = '';
    let stderr = '';
    child.stdout.on('data', (c) => (out += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('close', (code) =>
      resolve({
        replies: out
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.parse(l)),
        stderr,
        code,
      }),
    );
    for (const r of requests) child.stdin.write(`${JSON.stringify(r)}\n`);
    child.stdin.end();
  });
}

const rpc = (id: number, method: string, params: object = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
});
const call = (id: number, name: string, args: object = {}) =>
  rpc(id, 'tools/call', { name, arguments: args });
const modern = (params: object = {}) => ({
  ...params,
  _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
});

describe('connector process', () => {
  it('speaks the legacy era: initialize, tools/list, plan_week and a move preview', async () => {
    const first = await converse(
      [example, '--today', TODAY],
      [
        rpc(1, 'initialize', { protocolVersion: '2025-11-25' }),
        rpc(2, 'tools/list'),
        call(3, 'plan_week', { week: 3 }),
        call(4, 'move_session', { sessionId: '2026-12-11-run-1', toDate: '2026-12-12' }),
      ],
    );
    expect(first.code).toBe(0);
    expect(at(first.replies, 0).result.serverInfo.name).toBe('openrun-coach-test');
    expect(at(first.replies, 1).result.tools.map((t: { name: string }) => t.name)).toContain(
      'apply_change',
    );
    const before = at(first.replies, 2)
      .result.content.map((c) => c.text)
      .join('');
    expect(before).toContain('2026-12-11');
    expect(at(first.replies, 3).result.isError).toBe(false);
  }, 30_000);

  it('applies a previewed change without saving it', async () => {
    const child = spawn(process.execPath, [connector, example, '--today', TODAY]);
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c));
    let buffer = '';
    const waiting: ((r: Reply) => void)[] = [];
    child.stdout.on('data', (c) => {
      buffer += c;
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        waiting.shift()?.(JSON.parse(line));
      }
    });
    const send = (r: object) =>
      new Promise<Reply>((resolve) => {
        waiting.push(resolve);
        child.stdin.write(`${JSON.stringify(r)}\n`);
      });

    const preview = await send(
      call(1, 'move_session', { sessionId: '2026-12-11-run-1', toDate: '2026-12-12' }),
    );
    const id = preview.result.structuredContent.previewId;
    const applied = await send(call(2, 'apply_change', { preview_id: id }));
    const week = await send(call(3, 'plan_week', { week: 3 }));
    child.stdin.end();

    expect(applied.result.isError).toBe(false);
    expect(applied.result.content.map((c) => c.text).join('')).toMatch(
      /^Not saved: this is openRun's test connector\. In the app this change would be "[^"]+"\. Nothing changed; later answers still see the old plan\.$/,
    );
    expect(week.result.content.map((c) => c.text).join('')).toContain('2026-12-11');
    expect(week.result.content.map((c) => c.text).join('')).not.toContain('2026-12-12');
    expect(stderr).toBe('');
  }, 30_000);

  it('speaks the modern era: server/discover and tools/list', async () => {
    const { replies } = await converse(
      [example, '--today', TODAY],
      [rpc(1, 'server/discover', modern()), rpc(2, 'tools/list', modern())],
    );
    expect(at(replies, 0).result.supportedVersions).toEqual(['2026-07-28', '2025-11-25']);
    expect(at(replies, 1).result.resultType).toBe('complete');
  }, 30_000);

  it('honours --grant', async () => {
    const { replies } = await converse(
      [example, '--today', TODAY, '--grant', 'plan=see,strength=see'],
      [rpc(1, 'tools/list')],
    );
    const names = at(replies, 0).result.tools.map((t: { name: string }) => t.name);
    expect(names).not.toContain('apply_change');
    expect(names).toContain('plan_week');
  }, 30_000);

  it('exits 1 with a message for a missing file', async () => {
    const { code, stderr } = await converse(['/nonexistent/export.json'], []);
    expect(code).toBe(1);
    expect(stderr).toContain('Cannot read');
  }, 30_000);

  it('exits 1 with usage for a bad --grant, --today or no file', async () => {
    for (const args of [
      [example, '--grant', 'plan=maybe'],
      [example, '--grant', 'cardio=see'],
      [example, '--today', 'yesterday'],
      [],
    ]) {
      const { code, stderr } = await converse(args, []);
      expect(code, args.join(' ')).toBe(1);
      expect(stderr).toContain('Usage');
    }
  }, 30_000);
});
