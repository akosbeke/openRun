import { InvalidRequestError } from '@plansays/engine';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRANTS } from './data.js';
import type { Grants } from './data.js';
import { PreviewBook } from './preview.js';
import { callTool, listTools } from './tool.js';
import type { CoachContext, Tool } from './tool.js';
import { ENGLISH, raceData } from './fixtures.test-helpers.js';
import { COACH_TOOLS } from './index.js';

const base = {
  title: '',
  description: '',
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
} as const;
const seeTool: Tool = {
  ...base,
  name: 'see_runs',
  category: 'runs',
  access: 'see',
  run: () => ({ text: 'ok' }),
};
const changeTool: Tool = {
  ...base,
  name: 'change_runs',
  category: 'runs',
  access: 'change',
  run: () => ({ text: 'changed' }),
};
const tools = [seeTool, changeTool];
const grants = (g: Partial<Grants>): Grants => ({ ...DEFAULT_GRANTS, ...g });
const names = (list: Tool[]) => list.map((t) => t.name);
const ctx = (g: Grants = DEFAULT_GRANTS): CoachContext => ({
  data: raceData(),
  text: ENGLISH,
  grants: g,
  now: new Date('2026-12-09T10:00:00Z'),
  previews: new PreviewBook(() => 'id'),
  apply: () => 'applied',
});

describe('tool annotations', () => {
  it('every tool lists a title and closed-world annotations; only apply_change is not read-only, and nothing is destructive', () => {
    for (const tool of COACH_TOOLS) {
      expect(tool.title, tool.name).not.toBe('');
      expect(tool.annotations, tool.name).toEqual({
        readOnlyHint: tool.name !== 'apply_change',
        destructiveHint: false,
        openWorldHint: false,
      });
    }
    expect(COACH_TOOLS.find((t) => t.name === 'accept_suggestion')?.annotations.readOnlyHint).toBe(
      true,
    );
    expect(COACH_TOOLS.some((t) => t.name === 'apply_change')).toBe(true);
  });
});

describe('listTools', () => {
  it('lists only tools whose category is granted at their access level', () => {
    expect(names(listTools(tools, grants({ runs: 'none' })))).toEqual([]);
    expect(names(listTools(tools, grants({ runs: 'see' })))).toEqual(['see_runs']);
    expect(names(listTools(tools, grants({ runs: 'change' })))).toEqual([
      'see_runs',
      'change_runs',
    ]);
  });

  it('lists a tool when either its category or its alsoFor category covers it', () => {
    const move: Tool = { ...changeTool, name: 'move', category: 'plan', alsoFor: 'strength' };
    expect(names(listTools([move], grants({ plan: 'see', strength: 'change' })))).toEqual(['move']);
    expect(names(listTools([move], grants({ plan: 'change', strength: 'none' })))).toEqual([
      'move',
    ]);
    expect(listTools([move], grants({ plan: 'see', strength: 'see' }))).toEqual([]);
    expect(callTool([move], ctx(grants({ plan: 'see', strength: 'change' })), 'move', {})).toEqual({
      text: 'changed',
    });
  });
});

describe('callTool', () => {
  it('refuses a tool whose category is not granted', () => {
    expect(callTool(tools, ctx(grants({ runs: 'none' })), 'see_runs', {})).toEqual({
      text: 'Not allowed: runs is not shared with the assistant.',
      isError: true,
    });
    expect(callTool(tools, ctx(grants({ runs: 'see' })), 'change_runs', {}).isError).toBe(true);
  });

  it('refuses an unknown tool', () => {
    expect(callTool(tools, ctx(), 'nope', {})).toEqual({
      text: 'Unknown tool nope.',
      isError: true,
    });
  });

  it('refuses arguments that are not an object', () => {
    const result = callTool(tools, ctx(grants({ runs: 'change' })), 'see_runs', 'text');
    expect(result).toEqual({ text: 'arguments: must be an object', isError: true });
  });

  it('turns an engine InvalidRequestError into a readable tool error', () => {
    const bad: Tool = {
      ...seeTool,
      run: () => {
        throw new InvalidRequestError('day.celsius', 'must be between -20 and 50');
      },
    };
    expect(callTool([bad], ctx(), 'see_runs', {})).toEqual({
      text: 'day.celsius: must be between -20 and 50',
      isError: true,
    });
  });

  it('hides unexpected errors', () => {
    const broken: Tool = {
      ...seeTool,
      run: () => {
        throw new TypeError('x is undefined');
      },
    };
    const result = callTool([broken], ctx(), 'see_runs', {});
    expect(result).toEqual({
      text: "Something went wrong in Plan Says Run's coach tools.",
      isError: true,
    });
  });

  it('reports an unexpected error to onError but not to the caller', () => {
    const cause = new TypeError('x is undefined');
    const broken: Tool = {
      ...seeTool,
      run: () => {
        throw cause;
      },
    };
    const seen: unknown[] = [];
    const result = callTool([broken], { ...ctx(), onError: (e) => seen.push(e) }, 'see_runs', {});
    expect(seen).toEqual([cause]);
    expect(result.text).not.toContain('undefined');
  });

  it('does not report a readable InvalidRequestError to onError', () => {
    const bad: Tool = {
      ...seeTool,
      run: () => {
        throw new InvalidRequestError('day', 'is bad');
      },
    };
    const seen: unknown[] = [];
    callTool([bad], { ...ctx(), onError: (e) => seen.push(e) }, 'see_runs', {});
    expect(seen).toEqual([]);
  });
});
