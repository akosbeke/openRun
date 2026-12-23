import { CHANGE_TOOLS } from './changetools.js';
import { COACH_INSTRUCTIONS } from './instructions.js';
import { PLAN_TOOLS } from './plantools.js';
import { READ_TOOLS } from './readtools.js';
import { callTool, listTools } from './tool.js';
import type { CoachContext } from './tool.js';

export const COACH_TOOLS = [...PLAN_TOOLS, ...READ_TOOLS, ...CHANGE_TOOLS];

export const LEGACY_VERSION = '2025-11-25';
export const SUPPORTED_VERSIONS: readonly string[] = ['2026-07-28', LEGACY_VERSION];
export const VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';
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
type ServerInfo = { name: string; title?: string; version: string };

// What a host with none of its own says it is
const TEST_SERVER: ServerInfo = { name: 'plansays-coach-test', version: '0.2.0' };

export type ProtocolOptions = { serverInfo?: ServerInfo };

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

const reply = (id: Id, body: object) => ({ jsonrpc: '2.0', id, ...body });
const fail = (id: Id, code: number, message: string, data?: unknown) =>
  reply(id, { error: { code, message, ...(data !== undefined && { data }) } });

// Modern requests name their version in _meta; legacy ones follow `initialize`
function requestedVersion(params: Params): string | undefined {
  const meta = params._meta;
  if (!isRecord(meta) || !(VERSION_KEY in meta)) return undefined;
  const version = meta[VERSION_KEY];
  return typeof version === 'string' ? version : String(version);
}

// The title goes at the top level (2025-06-18 on) and in the annotations (earlier clients)
function toolList(ctx: CoachContext) {
  return {
    tools: listTools(COACH_TOOLS, ctx.grants).map(
      ({ name, title, description, inputSchema, annotations }) => ({
        name,
        title,
        description,
        inputSchema,
        annotations: { title, ...annotations },
      }),
    ),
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

const modernMeta = (info: ServerInfo) => ({ _meta: { [INFO_KEY]: info } });
const complete = { resultType: 'complete' };
const cacheable = { ttlMs: TTL_MS, cacheScope: 'private' };

function legacyResult(ctx: CoachContext, info: ServerInfo, method: string, params: Params): object {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: LEGACY_VERSION,
        capabilities: { tools: {} },
        serverInfo: info,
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

function modernResult(ctx: CoachContext, info: ServerInfo, method: string, params: Params): object {
  switch (method) {
    case 'server/discover':
      return {
        ...complete,
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {} },
        instructions: COACH_INSTRUCTIONS,
        ...cacheable,
        ...modernMeta(info),
      };
    case 'tools/list':
      return { ...complete, ...toolList(ctx), ...cacheable, ...modernMeta(info) };
    case 'tools/call':
      return { ...complete, ...toolCall(ctx, params), ...modernMeta(info) };
    default:
      throw new RpcError(METHOD_NOT_FOUND, 'Method not found');
  }
}

function result(ctx: CoachContext, info: ServerInfo, method: string, params: Params): object {
  const version = requestedVersion(params);
  if (version === undefined) return legacyResult(ctx, info, method, params);
  if (!SUPPORTED_VERSIONS.includes(version)) {
    throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', {
      supported: SUPPORTED_VERSIONS,
      requested: version,
    });
  }
  return modernResult(ctx, info, method, params);
}

// One parsed JSON-RPC message in, its reply out; undefined for a notification
export function handleMessage(
  ctx: CoachContext,
  message: unknown,
  { serverInfo = TEST_SERVER }: ProtocolOptions = {},
): object | undefined {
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
    return reply(id, { result: result(ctx, serverInfo, message.method, message.params ?? {}) });
  } catch (e) {
    if (e instanceof RpcError) return fail(id, e.code, e.message, e.data);
    ctx.onError?.(e);
    return fail(id, INTERNAL_ERROR, 'Internal error');
  }
}

// The stdio transport: one JSON line in, one JSON line out
export function serveLine(
  ctx: CoachContext,
  line: string,
  options?: ProtocolOptions,
): string | undefined {
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return JSON.stringify(fail(null, PARSE_ERROR, 'Parse error'));
  }
  const out = handleMessage(ctx, message, options);
  return out === undefined ? undefined : JSON.stringify(out);
}
