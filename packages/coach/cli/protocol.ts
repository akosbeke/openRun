import { COACH_INSTRUCTIONS, COACH_TOOLS, callTool, listTools } from '../src/index.js';
import type { CoachContext } from '../src/index.js';

const SERVER_INFO = { name: 'openrun-coach-test', version: '0.1.0' };
const LEGACY_VERSION = '2025-11-25';
const SUPPORTED_VERSIONS = ['2026-07-28', LEGACY_VERSION];
const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
const INFO_KEY = 'io.modelcontextprotocol/serverInfo';
const TTL_MS = 3_600_000;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const UNSUPPORTED_VERSION = -32022;

type Id = string | number | null;
type Params = Record<string, unknown>;

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

const isRecord = (v: unknown): v is Params =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const reply = (id: Id, body: object) => JSON.stringify({ jsonrpc: '2.0', id, ...body });
const fail = (id: Id, code: number, message: string, data?: unknown) =>
  reply(id, { error: { code, message, ...(data !== undefined && { data }) } });

// Modern requests name their version in _meta; legacy ones follow `initialize`
function requestedVersion(params: Params): string | undefined {
  const meta = params._meta;
  if (!isRecord(meta) || !(VERSION_KEY in meta)) return undefined;
  const version = meta[VERSION_KEY];
  return typeof version === 'string' ? version : String(version);
}

function toolList(ctx: CoachContext) {
  return {
    tools: listTools(COACH_TOOLS, ctx.grants).map(({ name, title, description, inputSchema }) => ({
      name,
      title,
      description,
      inputSchema,
    })),
  };
}

function toolCall(ctx: CoachContext, params: Params) {
  if (typeof params.name !== 'string') throw new RpcError(INVALID_PARAMS, 'name must be a string');
  if (!COACH_TOOLS.some((t) => t.name === params.name)) {
    throw new RpcError(INVALID_PARAMS, `Unknown tool: ${params.name}`);
  }
  const result = callTool(COACH_TOOLS, ctx, params.name, params.arguments ?? {});
  // Some clients show the model structuredContent instead of the text, so send the text only
  return {
    content: [{ type: 'text', text: result.text }],
    isError: result.isError === true,
  };
}

const modernMeta = { _meta: { [INFO_KEY]: SERVER_INFO } };
const complete = { resultType: 'complete' };
const cacheable = { ttlMs: TTL_MS, cacheScope: 'private' };

function legacyResult(ctx: CoachContext, method: string, params: Params): object {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: LEGACY_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
        instructions: COACH_INSTRUCTIONS,
      };
    case 'ping':
      return {};
    case 'tools/list':
      return toolList(ctx);
    case 'tools/call':
      return toolCall(ctx, params);
    default:
      throw new RpcError(METHOD_NOT_FOUND, 'Method not found');
  }
}

function modernResult(ctx: CoachContext, method: string, params: Params): object {
  switch (method) {
    case 'server/discover':
      return {
        ...complete,
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {} },
        instructions: COACH_INSTRUCTIONS,
        ...cacheable,
        ...modernMeta,
      };
    case 'tools/list':
      return { ...complete, ...toolList(ctx), ...cacheable, ...modernMeta };
    case 'tools/call':
      return { ...complete, ...toolCall(ctx, params), ...modernMeta };
    default:
      throw new RpcError(METHOD_NOT_FOUND, 'Method not found');
  }
}

function result(ctx: CoachContext, method: string, params: Params): object {
  const version = requestedVersion(params);
  if (version === undefined) return legacyResult(ctx, method, params);
  if (!SUPPORTED_VERSIONS.includes(version)) {
    throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', {
      supported: SUPPORTED_VERSIONS,
      requested: version,
    });
  }
  return modernResult(ctx, method, params);
}

export function createServer(ctx: CoachContext): (line: string) => string | undefined {
  return (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return fail(null, PARSE_ERROR, 'Parse error');
    }
    if (!isRecord(message) || typeof message.method !== 'string') {
      return fail(null, INVALID_REQUEST, 'Invalid request');
    }
    // A notification has no id and gets no answer, whatever it says
    if (!('id' in message)) return undefined;
    const id = message.id as Id;
    if (typeof id !== 'string' && typeof id !== 'number') {
      return fail(null, INVALID_REQUEST, 'Invalid request');
    }
    if (message.params !== undefined && !isRecord(message.params)) {
      return fail(id, INVALID_PARAMS, 'params must be an object');
    }
    try {
      return reply(id, { result: result(ctx, message.method, message.params ?? {}) });
    } catch (e) {
      if (e instanceof RpcError) return fail(id, e.code, e.message, e.data);
      ctx.onError?.(e);
      return fail(id, INTERNAL_ERROR, 'Internal error');
    }
  };
}
