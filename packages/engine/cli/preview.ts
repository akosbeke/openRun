/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { weekdayOf } from '../src/dates.js';
import { EngineError, InvalidRequestError } from '../src/errors.js';
import { explain } from '../src/explain.js';
import { generatePlan } from '../src/generate.js';
import type { Plan, Session, Week } from '../src/types.js';

const km = (m: number): string => `${(m / 1000).toFixed(1)} km`;
const minutes = (s: number): string => `${Math.round(s / 60)} min`;

function volume(s: Session): string {
  if (s.kind === 'race' || s.kind === 'tuneUp') return km(s.distanceM);
  if (s.kind === 'strength') return '';
  return s.estimatedDistanceM === undefined
    ? minutes(s.estimatedDurationS)
    : km(s.estimatedDistanceM);
}

function weekHeader(w: Week): string {
  const total =
    w.plannedDistanceM === undefined ? minutes(w.plannedDurationS) : km(w.plannedDistanceM);
  const cutback = w.isCutback ? '  Cutback' : '';
  return `Week ${w.index}  ${w.startDate}  ${w.phase}  ${total}${cutback}`;
}

function row(s: Session): string[] {
  const name = s.kind === 'strength' ? 'Strength' : s.name;
  const effort = s.kind === 'strength' ? '' : `E${s.effort}`;
  const strength = s.kind === 'strength' ? `${s.type}, ${s.intensity}` : '';
  return [s.date, weekdayOf(s.date), name, volume(s), effort, strength];
}

export function formatPlan(plan: Plan, opts: { why: boolean }): string {
  const rows = plan.weeks.flatMap((w) => w.sessions.map(row));
  const widths = [0, 1, 2, 3, 4].map((c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  const out: string[] = [];
  for (const w of plan.weeks) {
    out.push('', weekHeader(w));
    for (const s of w.sessions) {
      const cells = row(s);
      const line = cells.map((c, i) => (i < 5 ? c.padEnd(widths[i] ?? 0) : c)).join('  ');
      out.push(`  ${line.trimEnd()}`);
      if (opts.why) for (const r of s.why) out.push(`      Why: ${explain(r)}`);
    }
  }
  if (plan.warnings.length > 0) {
    out.push('', 'Warnings');
    for (const r of plan.warnings) out.push(`  ${explain(r)}`);
  }
  return out.join('\n').trimStart();
}

export function errorText(e: unknown): string {
  if (e instanceof InvalidRequestError) return `${e.name}: ${e.field} ${e.message}`;
  if (e instanceof EngineError) return `${e.name}: ${e.message}`;
  return e instanceof Error ? (e.stack ?? `${e.name}: ${e.message}`) : String(e);
}

// Returns the exit code
export function main(
  args: readonly string[],
  print: (s: string) => void = console.log,
  printError: (s: string) => void = console.error,
): number {
  const why = args.includes('--why');
  const path = args.find((a) => !a.startsWith('--'));
  if (path === undefined) {
    printError('usage: preview <request.json> [--why]');
    return 1;
  }
  try {
    // The file is a system boundary: generatePlan validates the parsed content
    print(formatPlan(generatePlan(JSON.parse(readFileSync(path, 'utf8'))), { why }));
    return 0;
  } catch (e) {
    printError(errorText(e));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
