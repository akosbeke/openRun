import { EXAMPLES } from './examples.js';
import type { Text } from './text.js';

type Entry = readonly [name: string, lines: readonly string[]];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

// What a runner reads of a value: a marked sentence and a measure are one line, the texts of a list
// or an object a line each
function linesOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    const parts: unknown[] = value;
    const partsWith = (key: string) => parts.some((p) => isObject(p) && key in p);
    const texts = parts.flatMap(linesOf);
    if (partsWith('mark')) return [texts.join('')];
    return partsWith('num') ? [texts.join(' ')] : texts;
  }
  if (!isObject(value)) throw new Error(`Not a text: ${String(value)}`);
  if ('mark' in value || 'num' in value) return linesOf(value['text']);
  return Object.values(value).flatMap(linesOf);
}

type Call = (...args: unknown[]) => unknown;

function said(name: string, call: Call, examples: unknown): Entry[] {
  if (examples === 'notText') return [];
  if (Array.isArray(examples)) {
    return [[name, (examples as unknown[][]).flatMap((args) => linesOf(call(...args)))]];
  }
  if (!isObject(examples) || Object.keys(examples).length === 0) {
    throw new Error(`No example for ${name}`);
  }
  return Object.entries(examples).flatMap(([key, some]) => said(`${name}.${key}`, call, some));
}

function walk(name: string, value: unknown, examples: unknown): Entry[] {
  if (typeof value === 'function') return said(name, value as Call, examples);
  if (!isObject(value) || Array.isArray(value)) return [[name, linesOf(value)]];
  const inside = isObject(examples) ? examples : {};
  return Object.entries(value).flatMap(([key, v]) =>
    walk(name === '' ? key : `${name}.${key}`, v, inside[key]),
  );
}

// Every text of a language by the path of its entry, in the order of the entries. One with values is
// said with each of its examples
export function entriesOf(
  text: Text,
  examples: unknown = EXAMPLES,
): ReadonlyMap<string, readonly string[]> {
  // The other forms of format hold the same values
  const format = Object.entries(text.format).filter(
    ([name]) => name !== 'unbroken' && !name.endsWith('Parts'),
  );
  // Which language it is, not a text
  const texts = Object.entries(text).filter(([name]) => name !== 'language');
  return new Map(
    walk('', { ...Object.fromEntries(texts), format: Object.fromEntries(format) }, examples),
  );
}
