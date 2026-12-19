/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { weekdayOf } from '../src/dates.js';
import { EngineError, InvalidRequestError } from '../src/errors.js';
import { explain } from '../src/explain.js';
import { generatePlan } from '../src/generate.js';
import type { DistanceUnit, Plan, Session, Week } from '../src/types.js';
import { metresPer } from '../src/units.js';

const distance = (m: number, unit: DistanceUnit): string =>
  `${(m / metresPer(unit)).toFixed(1)} ${unit}`;
const minutes = (s: number): string => `${Math.round(s / 60)} min`;

function volume(s: Session, unit: DistanceUnit): string {
  if (s.kind === 'race' || s.kind === 'tuneUp') return distance(s.distanceM, unit);
  if (s.kind === 'strength') return '';
  if (s.kind === 'activity') return minutes(s.minutes * 60);
  return s.estimatedDistanceM === undefined
    ? minutes(s.estimatedDurationS)
    : distance(s.estimatedDistanceM, unit);
}

function weekHeader(w: Week, unit: DistanceUnit): string {
  const total =
    w.plannedDistanceM === undefined
      ? minutes(w.plannedDurationS)
      : distance(w.plannedDistanceM, unit);
  const cutback = w.isCutback ? '  Cutback' : '';
  return `Week ${w.index}  ${w.startDate}  ${w.phase}  ${total}${cutback}`;
}

function row(s: Session, unit: DistanceUnit): string[] {
  const name = s.kind === 'strength' ? 'Strength' : s.kind === 'activity' ? s.type : s.name;
  const effort = s.kind === 'strength' || s.effort === undefined ? '' : `E${s.effort}`;
  const strength = s.kind === 'strength' ? `${s.type}, ${s.intensity}` : '';
  return [s.date, weekdayOf(s.date), name, volume(s, unit), effort, strength];
}

export function formatPlan(plan: Plan, opts: { why: boolean }): string {
  const unit = plan.request.unit ?? 'km';
  const rows = plan.weeks.flatMap((w) => w.sessions.map((s) => row(s, unit)));
  const widths = [0, 1, 2, 3, 4].map((c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  const out: string[] = [];
  for (const w of plan.weeks) {
    out.push('', weekHeader(w, unit));
    for (const s of w.sessions) {
      const cells = row(s, unit);
      const line = cells.map((c, i) => (i < 5 ? c.padEnd(widths[i] ?? 0) : c)).join('  ');
      out.push(`  ${line.trimEnd()}`);
      if (opts.why) for (const r of s.why) out.push(`      Why: ${explain(r, unit)}`);
    }
  }
  if (plan.warnings.length > 0) {
    out.push('', 'Warnings');
    for (const r of plan.warnings) out.push(`  ${explain(r, unit)}`);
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
