import { describe, expect, it } from 'vitest';
import { COACH_INSTRUCTIONS, COACH_TOOLS, DEFAULT_GRANTS, PreviewBook } from './index.js';
import type { CoachContext, Grants } from './index.js';
import { ENGLISH, raceData } from './fixtures.test-helpers.js';
import { handleMessage, serveLine } from './protocol.js';

const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const INFO_KEY = 'io.modelcontextprotocol/serverInfo';
const SERVER_INFO = { name: 'plansays-coach-test', version: '0.2.0' };

const ctx = (grants: Grants = DEFAULT_GRANTS): CoachContext => ({
  data: raceData(),
  text: ENGLISH,
  grants,
  now: new Date('2026-12-09T10:00:00Z'),
  previews: new PreviewBook(() => 'id-1'),
  apply: () => 'Not saved: test.',
});

const lines = (c: CoachContext) => (line: string) => serveLine(c, line);

const raw = (server: (line: string) => string | undefined, line: string) => {
  const out = server(line);
  if (out === undefined) throw new Error('no response');
  return JSON.parse(out);
};
const ask = (
  server: (line: string) => string | undefined,
  method: string,
  params?: Record<string, unknown>,
  id: number | string = 1,
) => {
  return raw(server, JSON.stringify({ jsonrpc: '2.0', id, method, params }));
};
const modern = (version: string, params: Record<string, unknown> = {}) => ({
  ...params,
  _meta: { [VERSION_KEY]: version },
});

describe('legacy era (initialize)', () => {
  it('initializes with instructions and the tools capability', () => {
    const res = ask(lines(ctx()), 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'c', version: '1' },
    });
    expect(res).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions: COACH_INSTRUCTIONS,
      },
    });
  });

  it('answers 2025-11-25 even when the client asks for another version', () => {
    const res = ask(lines(ctx()), 'initialize', { protocolVersion: '2024-11-05' });
    expect(res.result.protocolVersion).toBe('2025-11-25');
  });

  it('says nothing to notifications', () => {
    const server = lines(ctx());
    expect(server(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))).toBe(
      undefined,
    );
    expect(
      server(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: {} })),
    ).toBe(undefined);
  });

  it('answers ping with an empty result', () => {
    expect(ask(lines(ctx()), 'ping').result).toEqual({});
  });

  it('lists the tools allowed by the grants, with apply_change by default', () => {
    const names = (g: Grants) =>
      ask(lines(ctx(g)), 'tools/list').result.tools.map((t: { name: string }) => t.name);
    expect(names(DEFAULT_GRANTS)).toContain('apply_change');
    expect(names({ ...DEFAULT_GRANTS, plan: 'see', strength: 'see' })).not.toContain(
      'apply_change',
    );
    const res = ask(lines(ctx()), 'tools/list').result;
    expect(res.resultType).toBeUndefined();
    expect(Object.keys(res.tools[0]).sort()).toEqual([
      'annotations',
      'description',
      'inputSchema',
      'name',
      'title',
    ]);
  });

  it('lists each tool with its title and read-only and destructive hints', () => {
    const tools = ask(lines(ctx()), 'tools/list').result.tools;
    const apply = tools.find((t: { name: string }) => t.name === 'apply_change');
    expect(apply.title).toBe('Apply a change');
    expect(apply.annotations).toEqual({
      title: 'Apply a change',
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    });
    const week = tools.find((t: { name: string }) => t.name === 'plan_week');
    expect(week.annotations).toEqual({
      title: 'Plan week',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
  });

  it('calls a tool and returns text content only', () => {
    const res = ask(lines(ctx()), 'tools/call', { name: 'plan_overview', arguments: {} });
    expect(res.result.isError).toBe(false);
    expect(res.result.content[0].type).toBe('text');
    expect(res.result.content[0].text.length).toBeGreaterThan(0);
    expect(res.result).not.toHaveProperty('structuredContent');
  });

  it('answers an unknown tool with -32602', () => {
    const res = ask(lines(ctx()), 'tools/call', { name: 'nope', arguments: {} });
    expect(res.error).toEqual({ code: -32602, message: 'Unknown tool: nope' });
  });

  it('returns a tool that is not granted as an isError result', () => {
    const server = lines(ctx({ ...DEFAULT_GRANTS, plan: 'see', strength: 'see' }));
    const res = ask(server, 'tools/call', { name: 'apply_change', arguments: {} });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe('Not allowed: plan is not shared with the assistant.');
  });

  it('rejects tools/call without a tool name as invalid params', () => {
    expect(ask(lines(ctx()), 'tools/call', {}).error.code).toBe(-32602);
    expect(
      ask(lines(ctx()), 'tools/call', { name: 'plan_week', arguments: 5 }).result.isError,
    ).toBe(true);
  });
});

describe('errors', () => {
  it('answers a malformed line with a parse error', () => {
    expect(raw(lines(ctx()), '{nope')).toEqual({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  });

  it('answers an unknown method with -32601 and keeps the id', () => {
    const res = ask(lines(ctx()), 'foo/bar', undefined, 'abc');
    expect(res.id).toBe('abc');
    expect(res.error.code).toBe(-32601);
  });

  it('answers a line that is not a request with -32600', () => {
    expect(raw(lines(ctx()), '[1]').error.code).toBe(-32600);
    expect(raw(lines(ctx()), '{"jsonrpc":"2.0","id":3}').error.code).toBe(-32600);
  });
});

describe('internal failures', () => {
  it('reports an unexpected throw to onError and answers -32603 for that request', () => {
    const seen: unknown[] = [];
    const broken = {
      ...ctx(),
      get grants(): Grants {
        throw new Error('boom');
      },
      onError: (e: unknown) => seen.push(e),
    };
    const server = lines(broken);
    const res = ask(server, 'tools/list', undefined, 7);
    expect(res).toEqual({
      jsonrpc: '2.0',
      id: 7,
      error: { code: -32603, message: 'Internal error' },
    });
    expect(seen).toHaveLength(1);
    expect(ask(server, 'ping').result).toEqual({});
  });
});

describe('modern era (_meta protocol version)', () => {
  it('discovers the server', () => {
    const res = ask(lines(ctx()), 'server/discover', modern('2026-07-28'));
    expect(res.result).toEqual({
      resultType: 'complete',
      supportedVersions: ['2026-07-28', '2025-11-25'],
      capabilities: { tools: {} },
      instructions: COACH_INSTRUCTIONS,
      ttlMs: 3600000,
      cacheScope: 'private',
      _meta: { [INFO_KEY]: SERVER_INFO },
    });
  });

  it('lists tools with cache hints and server info', () => {
    const res = ask(lines(ctx()), 'tools/list', modern('2026-07-28')).result;
    expect(res.resultType).toBe('complete');
    expect(res.ttlMs).toBe(3600000);
    expect(res.cacheScope).toBe('private');
    expect(res._meta[INFO_KEY]).toEqual(SERVER_INFO);
    expect(res.tools.length).toBeGreaterThan(0);
    expect(
      res.tools.find((t: { name: string }) => t.name === 'accept_suggestion').annotations,
    ).toEqual({
      title: 'Accept a suggestion',
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
  });

  it('calls a tool with modern result fields', () => {
    const res = ask(
      lines(ctx()),
      'tools/call',
      modern('2026-07-28', { name: 'plan_overview', arguments: {} }),
    ).result;
    expect(res.resultType).toBe('complete');
    expect(res.isError).toBe(false);
    expect(res._meta[INFO_KEY]).toEqual(SERVER_INFO);
  });

  it('serves a request that names the earlier version with modern shapes', () => {
    const res = ask(lines(ctx()), 'tools/list', modern('2025-11-25')).result;
    expect(res.resultType).toBe('complete');
  });

  it('refuses an unsupported version with -32022', () => {
    const res = ask(lines(ctx()), 'tools/list', modern('2030-01-01'));
    expect(res.error).toEqual({
      code: -32022,
      message: 'Unsupported protocol version',
      data: { supported: ['2026-07-28', '2025-11-25'], requested: '2030-01-01' },
    });
  });

  it('has no ping or initialize in modern mode', () => {
    expect(ask(lines(ctx()), 'ping', modern('2026-07-28')).error.code).toBe(-32601);
  });

  it('does not know server/discover without a version', () => {
    expect(COACH_TOOLS.length).toBeGreaterThan(0);
    expect(ask(lines(ctx()), 'server/discover').error.code).toBe(-32601);
  });
});

describe('handleMessage', () => {
  it('answers a parsed request with a reply object as the server given', () => {
    const res = handleMessage(
      ctx(),
      { jsonrpc: '2.0', id: 2, method: 'server/discover', params: modern('2026-07-28') },
      { serverInfo: { name: 'plansays', version: '0.3.0' } },
    ) as { result: { _meta: Record<string, unknown> } };
    expect(res.result._meta[INFO_KEY]).toEqual({ name: 'plansays', version: '0.3.0' });
  });

  it('returns nothing for a notification and an invalid-request error for a non-request', () => {
    expect(handleMessage(ctx(), { jsonrpc: '2.0', method: 'notifications/initialized' })).toBe(
      undefined,
    );
    expect(handleMessage(ctx(), 'text')).toEqual({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid request' },
    });
  });
});
