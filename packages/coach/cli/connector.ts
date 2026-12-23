/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { textFor } from '@plansays/text';
import { DEFAULT_GRANTS, PreviewBook, serveLine } from '../src/index.js';
import type { Access, Category, CoachContext, Grants } from '../src/index.js';
import { readExport } from './readExport.js';

const USAGE =
  'Usage: connector <export.json> [--today YYYY-MM-DD] [--grant plan=change,runs=see,...]\n' +
  'Categories: plan, runs, fitness, profile, strength. Access: none, see, change.';

const CATEGORIES: readonly Category[] = Object.keys(DEFAULT_GRANTS) as Category[];
const ACCESS: readonly Access[] = ['none', 'see', 'change'];

class UsageError extends Error {}

const localDate = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function parseGrants(text: string): Grants {
  const grants = { ...DEFAULT_GRANTS };
  for (const part of text.split(',')) {
    const [category, access, ...extra] = part.split('=');
    if (
      !CATEGORIES.includes(category as Category) ||
      !ACCESS.includes(access as Access) ||
      extra.length > 0
    ) {
      throw new UsageError(`Cannot read --grant entry "${part}".`);
    }
    grants[category as Category] = access as Access;
  }
  return grants;
}

function parseArgs(argv: string[]): { file: string; today: string; grants: Grants } {
  const positional: string[] = [];
  let today = localDate(new Date());
  let grants: Grants = DEFAULT_GRANTS;
  const rest = [...argv];
  for (let arg = rest.shift(); arg !== undefined; arg = rest.shift()) {
    if (arg === '--today' || arg === '--grant') {
      const value = rest.shift();
      if (value === undefined) throw new UsageError(`${arg} needs a value.`);
      if (arg === '--grant') grants = parseGrants(value);
      else if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value))) today = value;
      else throw new UsageError(`--today must be a date like 2026-12-09, not "${value}".`);
    } else if (arg.startsWith('--')) {
      throw new UsageError(`Unknown option ${arg}.`);
    } else {
      positional.push(arg);
    }
  }
  const [file, ...extra] = positional;
  if (file === undefined || extra.length > 0) {
    throw new UsageError('Give exactly one export file.');
  }
  return { file, today, grants };
}

function main(): void {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`${e.message}\n${USAGE}`);
    process.exit(1);
  }

  let text: string;
  try {
    text = readFileSync(args.file, 'utf8');
  } catch (e) {
    const cause = e instanceof Error ? ((e as NodeJS.ErrnoException).code ?? e.message) : String(e);
    console.error(`Cannot read ${args.file}: ${cause}`);
    process.exit(1);
  }
  let loaded: ReturnType<typeof readExport>;
  try {
    loaded = readExport(JSON.parse(text), args.today);
  } catch (e) {
    console.error(`Cannot use ${args.file}: ${e instanceof Error ? e.message : 'not valid JSON'}`);
    process.exit(1);
  }
  for (const line of loaded.skipped) console.error(`Skipped ${line}`);

  const ctx: CoachContext = {
    data: loaded.data,
    text: textFor('en'),
    grants: args.grants,
    get now() {
      return new Date();
    },
    previews: new PreviewBook(randomUUID),
    apply: (p) =>
      `Not saved: this is Plan Says Run's test connector. In the app this change would be "${p.label}". Nothing changed; later answers still see the old plan.`,
    onError: (e) => console.error(e instanceof Error ? (e.stack ?? e.message) : String(e)),
  };
  // The client closed its end: nothing left to answer
  process.stdout.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EPIPE') throw e;
    process.exit(0);
  });
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.trim() === '') return;
    const out = serveLine(ctx, line);
    if (out !== undefined) process.stdout.write(`${out}\n`);
  });
}

main();
