import { averagePaceS, hrSummary } from '@plansays/engine';
import type { RunSummary } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { trackOf } from './json';
import type { ExportContext } from './json';

const HEADER = [
  'id',
  'date',
  'start',
  'end',
  'app',
  'location',
  'distance_m',
  'moving_s',
  'elapsed_s',
  'avg_pace_s_per_km',
  'avg_hr',
  'max_hr',
  'effort',
  'session_name',
  'ascent_m',
  'descent_m',
];

// A spreadsheet that separates cells with `;` starts a new cell after one, quoted or not
const FORMULA = /(^|;)([\s"]*)(?=[=+\-@])/g;
const CONTROL_START = /^[\t\r]/;
const NEEDS_QUOTES = /[",;\r\n]/;

function text(value: string): string {
  const guarded = value.replace(FORMULA, "$1$2'");
  const safe = CONTROL_START.test(value) ? `'${guarded}` : guarded;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const line = (cells: readonly (string | number | undefined)[]) =>
  `${cells.map((c) => (c === undefined ? '' : String(c))).join(',')}\r\n`;

// The effort typed in a done log wins: the current plan, then next, then past plans newest first
function loggedEfforts({ snapshot }: ExportContext): Map<string, number> {
  const plans = [
    snapshot.training?.plan,
    snapshot.training?.next?.plan,
    ...snapshot.pastPlans.map((p) => p.plan),
  ];
  const efforts = new Map<string, number>();
  for (const plan of plans) {
    for (const log of plan?.log ?? []) {
      const { runId, effort } = log;
      if (log.status === 'done' && runId !== undefined && effort !== undefined) {
        if (!efforts.has(runId)) efforts.set(runId, effort);
      }
    }
  }
  return efforts;
}

// The header, then one run per chunk; a byte-order mark opens the file for Excel
export async function* csvChunks(
  context: ExportContext,
  { runName, sourceName }: Text,
): AsyncGenerator<string> {
  const efforts = loggedEfforts(context);
  yield `\uFEFF${line(HEADER)}`;
  for (const run of context.snapshot.runs) {
    const hr = hrSummary(await trackOf(run, context));
    const name = run.planned && runName(run.planned.nameId);
    yield rowOf(run, hr, efforts.get(run.id) ?? run.effort, name, sourceName(run.source));
  }
}

function rowOf(
  run: RunSummary,
  hr: { avg: number; max: number } | undefined,
  effort: number | undefined,
  sessionName: string | undefined,
  app: string,
): string {
  return line([
    text(run.id),
    run.date,
    text(run.start),
    text(run.end),
    text(app),
    run.location,
    run.distanceM,
    run.movingS,
    run.elapsedS,
    averagePaceS(run, 'km'),
    hr?.avg,
    hr?.max,
    effort,
    sessionName === undefined ? undefined : text(sessionName),
    run.ascentM,
    run.descentM,
  ]);
}
