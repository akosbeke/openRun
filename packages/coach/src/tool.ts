import { InvalidRequestError } from '@plansays/engine';
import type { ChangeNote } from '@plansays/engine';
import type { Text } from '@plansays/text';
import type { Access, Category, CoachData, Grants } from './data.js';
import type { Preview, PreviewBook } from './preview.js';
import { checkArgs } from './schema.js';
import type { JsonSchema } from './schema.js';

export type ToolResult = { text: string; data?: unknown; isError?: true };

export type CoachContext = {
  data: CoachData;
  // In the runner's language; labels and guidance for the assistant itself are English
  text: Text;
  grants: Grants;
  now: Date;
  previews: PreviewBook;
  apply: (p: Preview) => string;
  // For a preview id the book no longer holds: the change the host saved under it, if any
  alreadyApplied?: (previewId: string) => { note?: ChangeNote } | undefined;
  onError?: (e: unknown) => void;
};

// MCP hints for clients: a preview changes nothing; an applied change can be undone; every tool
// acts only on the runner's own Plan Says Run data
export type ToolAnnotations = {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  openWorldHint: boolean;
};
export const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
};
export const CHANGES_PLAN: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
};

export type Tool = {
  name: string;
  title: string;
  description: string;
  annotations: ToolAnnotations;
  category: Category;
  access: 'see' | 'change';
  // A second category whose grant also unlocks the tool
  alsoFor?: Category;
  inputSchema: JsonSchema;
  run(ctx: CoachContext, args: Record<string, unknown>): ToolResult;
};

const covers = (granted: Access, needed: 'see' | 'change'): boolean =>
  granted === 'change' || (granted === 'see' && needed === 'see');

const allowed = (tool: Tool, grants: Grants): boolean =>
  covers(grants[tool.category], tool.access) ||
  (tool.alsoFor !== undefined && covers(grants[tool.alsoFor], tool.access));

const error = (text: string): ToolResult => ({ text, isError: true });

export const listTools = (tools: readonly Tool[], grants: Grants): Tool[] =>
  tools.filter((tool) => allowed(tool, grants));

export function callTool(
  tools: readonly Tool[],
  ctx: CoachContext,
  name: string,
  args: unknown,
): ToolResult {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return error(`Unknown tool ${name}.`);
  if (!allowed(tool, ctx.grants)) {
    return error(`Not allowed: ${tool.category} is not shared with the assistant.`);
  }
  try {
    return tool.run(ctx, checkArgs(tool.inputSchema, args));
  } catch (e) {
    if (e instanceof InvalidRequestError) return error(`${e.field}: ${e.message}`);
    ctx.onError?.(e);
    return error("Something went wrong in Plan Says Run's coach tools.");
  }
}
