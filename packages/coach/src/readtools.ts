import {
  InvalidRequestError,
  activityLoad,
  countedRuns,
  averagePaceS,
  hrSummary,
  paceCheck,
  personalRecords,
  raceEstimates,
  repResults,
  resolveZones,
  runBestEfforts,
  runById,
  strengthChecklist,
  timeInZones,
  unitSplits,
} from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  FitnessCause,
  Plan,
  RunSummary,
  SessionLog,
  StrengthSession,
  Week,
} from '@plansays/engine';
import type { Format, Text } from '@plansays/text';
import { loadHr, planOf, unitOf } from './data.js';
import type { CoachData } from './data.js';
import { PAST_PLANS_TOOL } from './history.js';
import { contextOf, sharedNote } from './operation.js';
import { READ_ONLY } from './tool.js';
import type { CoachContext, Tool, ToolResult } from './tool.js';
import { NO_MAX_HR, runnerText, sessionLine } from './text.js';

const NO_PLAN = 'No plan in Plan Says Run yet.';
// As long as the engine lets injury notes be
const INJURY_NOTES_MAX = 500;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

const LIST_SCHEMA = {
  type: 'object',
  properties: {
    from: { type: 'string', description: 'First date wanted (YYYY-MM-DD), inclusive' },
    to: { type: 'string', description: 'Last date wanted (YYYY-MM-DD), inclusive' },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: MAX_LIMIT,
      description: `How many to give, newest first (default ${DEFAULT_LIMIT})`,
    },
  },
  additionalProperties: false,
} as const;

const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false } as const;

export function dateArg(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  const text = value as string;
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : undefined;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw new InvalidRequestError(field, 'must be a date as YYYY-MM-DD');
  }
  return text;
}

// Newest first, as the data is
function inRange<T extends { date: string }>(
  items: readonly T[],
  args: Record<string, unknown>,
): T[] {
  const from = dateArg(args.from, 'from');
  const to = dateArg(args.to, 'to');
  if (from !== undefined && to !== undefined && from > to) {
    throw new InvalidRequestError('from', 'must not be after to');
  }
  const limit = (args.limit as number | undefined) ?? DEFAULT_LIMIT;
  return items
    .filter((i) => (from === undefined || i.date >= from) && (to === undefined || i.date <= to))
    .slice(0, limit);
}

const effortText = (effort: number | undefined) =>
  effort === undefined ? [] : [`Effort ${effort}/10`];

function runLine(run: RunSummary, { data, text }: CoachContext): string {
  const { format } = text;
  const unit = unitOf(data);
  const pace = averagePaceS(run, unit);
  return [
    `${format.date(run.date, 'weekdayShort')}: ${format.distance(run.distanceM, unit)} in ${format.raceTime(run.movingS)}`,
    pace === undefined ? undefined : `at ${format.paceWithUnit(pace, unit)}`,
    runnerText(text.sourceName(run.source)),
    run.planned && runnerText(text.runName(run.planned.nameId)),
  ]
    .filter((x) => x !== undefined)
    .join(' · ');
}

function listRuns(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const { data, text } = ctx;
  const runs = inRange(data.doc.runs, args);
  if (runs.length === 0) return { text: 'No runs in this range.', data: { runs: [] } };
  return {
    text: runs.map((r) => runLine(r, ctx)).join('\n'),
    data: {
      runs: runs.map((r) => ({
        id: r.id,
        date: r.date,
        distanceM: r.distanceM,
        movingS: r.movingS,
        averagePaceSPerKm: averagePaceS(r, unitOf(data)) ?? null,
        source: text.sourceName(r.source),
        sourceId: r.source.bundleId,
        sessionName: r.planned ? text.runName(r.planned.nameId) : null,
        nameId: r.planned?.nameId ?? null,
      })),
    },
  };
}

// The plan whose log links the run: this plan, the next one, then past plans
function linkedLog(data: CoachData, runId: string): { plan: Plan; log: SessionLog } | undefined {
  const plans = [
    planOf(data),
    data.doc.chain?.next?.plan,
    ...data.doc.pastPlans.map((p) => p.plan),
  ];
  for (const plan of plans) {
    const log = plan?.log?.find((l) => l.status === 'done' && l.runId === runId);
    if (plan && log) return { plan, log };
  }
  return undefined;
}

const speedText = (f: Format, kph: number, unit: DistanceUnit): string =>
  f.measure(f.speedNumber(kph, unit), f.speedUnit(unit));

const bestLine = ({ format }: Text, b: { distanceM: number; timeS: number }, unit: DistanceUnit) =>
  `${format.raceDistance(b.distanceM, unit)}: ${format.raceTime(b.timeS)}`;

function runDetail(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const { data, text } = ctx;
  const { format } = text;
  const { today } = data;
  const unit = unitOf(data);
  const run = data.doc.runs.find((r) => r.id === args.runId);
  if (!run) throw new InvalidRequestError('runId', 'no run with this id');
  const track = data.tracks.get(run.id) ?? [];
  const pace = averagePaceS(run, unit);
  const hr = hrSummary(track);
  const splits = run.location === 'outdoor' ? unitSplits(track, unit) : [];
  const zones = hr ? resolveZones(data.doc.hr, data.healthBirthDate, today) : undefined;
  const zoneSeconds = zones ? timeInZones(track, zones.limits) : undefined;
  const reps = run.planned && run.planned.reps.length > 0 ? repResults(run.planned) : [];
  const linked = linkedLog(data, run.id);
  const planned = linked && runById(linked.plan, linked.log.sessionId);
  const nameId = planned?.nameId ?? run.planned?.nameId;
  const verdict =
    linked?.log.repKph && linked.plan.request.kind !== 'runWalk'
      ? paceCheck(linked.plan, today)?.sessions.find((s) => s.sessionId === linked.log.sessionId)
          ?.verdict
      : undefined;
  const loggedEffort = linked?.log.effort;
  const bests = runBestEfforts(run, track, personalRecords(countedRuns(data.doc.runs)));

  const lines = [
    runLine(run, ctx),
    `${run.location === 'outdoor' ? 'Outdoor' : 'Indoor'} run`,
    ...(hr
      ? [`Heart rate: average ${format.heartRate(hr.avg)}, max ${format.heartRate(hr.max)}`]
      : []),
    ...(run.ascentM !== undefined ? [`Ascent ${format.climb(run.ascentM, unit)}`] : []),
    ...(run.descentM !== undefined ? [`Descent ${format.climb(run.descentM, unit)}`] : []),
    ...effortText(loggedEffort ?? run.effort),
  ];
  if (planned) lines.push(`Planned session: ${runnerText(text.runName(planned.nameId))}`);
  if (verdict) lines.push(`Verdict: ${verdict}`);
  reps.forEach((r, i) => {
    const band = `${speedText(format, r.band.minKph, unit)}–${speedText(format, r.band.maxKph, unit)}`;
    lines.push(
      `Rep ${i + 1}: ${r.kph === undefined ? 'no speed' : speedText(format, r.kph, unit)} (target ${band})${r.verdict ? ` ${r.verdict}` : ''}`,
    );
  });
  if (splits.length > 0) {
    lines.push(
      'Splits:',
      ...splits.map(
        (s) =>
          `${s.index}: ${format.paceWithUnit(s.paceS, unit)}${s.avgHr !== undefined ? ` · ${format.heartRate(s.avgHr)}` : ''}${s.distanceM < 900 ? ` (${format.distance(s.distanceM, unit)})` : ''}`,
      ),
    );
  }
  if (zones && zoneSeconds) {
    lines.push(
      `Time in zones (limits ${zones.limits.join('/')} bpm): ${zoneSeconds.map((s, i) => `Z${i + 1} ${format.raceTime(s)}`).join(', ')}`,
    );
  }
  if (bests.length > 0) {
    lines.push('Best efforts:', ...bests.map((b) => bestLine(text, b, unit)));
  }
  return {
    text: lines.join('\n'),
    data: {
      id: run.id,
      date: run.date,
      location: run.location,
      distanceM: run.distanceM,
      movingS: run.movingS,
      elapsedS: run.elapsedS,
      averagePaceSPerKm: pace ?? null,
      source: text.sourceName(run.source),
      sourceId: run.source.bundleId,
      sessionName: nameId === undefined ? null : text.runName(nameId),
      nameId: nameId ?? null,
      ascentM: run.ascentM ?? null,
      descentM: run.descentM ?? null,
      hr: hr ?? null,
      zones: zones && zoneSeconds ? { limits: zones.limits, seconds: zoneSeconds } : null,
      splits: splits.map((s) => ({
        index: s.index,
        distanceM: s.distanceM,
        movingS: s.movingS,
        paceSPerKm: s.paceS,
        avgHr: s.avgHr ?? null,
      })),
      reps,
      verdict: verdict ?? null,
      loggedEffort: loggedEffort ?? null,
      watchEffort: run.effort ?? null,
      bests,
    },
  };
}

function activityLine(a: ActivityRecord, load: number, { data, text }: CoachContext): string {
  const { format } = text;
  return [
    `${format.date(a.date, 'weekdayShort')}: ${text.activityName(a.type)}`,
    format.raceTime(a.durationS),
    a.distanceM !== undefined ? format.distance(a.distanceM, unitOf(data)) : undefined,
    a.avgHr !== undefined ? format.heartRate(a.avgHr) : undefined,
    `load ${load}`,
  ]
    .filter((x) => x !== undefined)
    .join(' · ');
}

function listActivities(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const { data } = ctx;
  const items = inRange(data.doc.activities, args);
  if (items.length === 0) return { text: 'No activities in this range.', data: { activities: [] } };
  const hr = loadHr(data);
  const vdot = planOf(data)?.profile.vdot;
  const rows = items.map((a) => ({ a, load: Math.round(activityLoad(a, hr, vdot)) }));
  return {
    text: rows.map(({ a, load }) => activityLine(a, load, ctx)).join('\n'),
    data: {
      activities: rows.map(({ a, load }) => ({
        id: a.id,
        date: a.date,
        type: a.type,
        durationS: a.durationS,
        distanceM: a.distanceM ?? null,
        avgHr: a.avgHr ?? null,
        load,
      })),
    },
  };
}

function causeText(cause: FitnessCause, { data, grants, text }: CoachContext): string {
  switch (cause.kind) {
    case 'plan':
      return `plan started (${cause.planKind})`;
    case 'change':
      return runnerText(text.change(sharedNote(cause.note, grants), contextOf(data)));
    case 'raceResult':
      return 'goal race result';
  }
}

function fitness(ctx: CoachContext): ToolResult {
  const { data, grants, text } = ctx;
  const { format } = text;
  const unit = unitOf(data);
  const vdot = data.doc.fitness.at(-1)?.vdot ?? planOf(data)?.profile.vdot;
  if (vdot === undefined) return { text: 'No fitness estimate in Plan Says Run yet.' };
  const estimates = raceEstimates(vdot);
  const records = personalRecords(countedRuns(data.doc.runs));
  const bests = records.distances.flatMap(({ distanceM, best }) =>
    best ? [{ distanceM, timeS: best.timeS, date: best.run.date }] : [],
  );
  const lines = [
    `Current VDOT: ${format.vdot(vdot)}`,
    'Estimated race times at this fitness:',
    ...estimates.map((e) => bestLine(text, e, unit)),
  ];
  if (data.doc.fitness.length > 0) {
    lines.push(
      'Fitness log:',
      ...data.doc.fitness.map(
        (e) =>
          `${format.date(e.date, 'short')}: VDOT ${format.vdot(e.vdot)} · ${causeText(e.cause, ctx)}`,
      ),
    );
  }
  if (bests.length > 0) {
    lines.push(
      'Best efforts across runs:',
      ...bests.map((b) => `${bestLine(text, b, unit)} (${format.date(b.date, 'short')})`),
    );
  }
  return {
    text: lines.join('\n'),
    data: {
      vdot,
      estimates,
      log: data.doc.fitness.map((e) => ({
        date: e.date,
        vdot: e.vdot,
        cause: causeText(e.cause, ctx),
        kind: e.cause.kind,
        ...(e.cause.kind === 'change' && { note: sharedNote(e.cause.note, grants) }),
      })),
      bests,
    },
  };
}

function ageOn(birthDate: string, today: string): number {
  const [by = 0, bm = 0, bd = 0] = birthDate.split('-').map(Number);
  const [ty = 0, tm = 0, td = 0] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

function profile(data: CoachData): ToolResult {
  const { today } = data;
  const { hr } = data.doc;
  const plan = planOf(data);
  if (!plan) return { text: NO_PLAN };
  const { runner } = plan.request;
  const birthDate = hr.birthDate ?? data.healthBirthDate;
  const age = birthDate === undefined ? undefined : ageOn(birthDate, today);
  const zones = resolveZones(hr, data.healthBirthDate, today);
  const lines = [
    `Level ${runner.level} of 5, ${runner.runsPerWeek} runs a week, long run on ${runner.longRunDay}`,
    ...(age !== undefined ? [`Age ${age}`] : []),
    ...(zones
      ? [
          `Max heart rate ${zones.maxHr} bpm (${zones.maxHrFrom === 'set' ? 'set by the runner' : 'from age'})`,
        ]
      : [NO_MAX_HR]),
    ...(hr.restHr !== undefined ? [`Resting heart rate ${hr.restHr} bpm`] : []),
    ...(zones ? [`Zone limits (upper bpm of zones 1-4): ${zones.limits.join(', ')}`] : []),
    `Injury history: ${runner.injuryHistory ? 'yes' : 'no'}`,
    ...(runner.injuryNotes
      ? [`Runner's text: ${runnerText(runner.injuryNotes, INJURY_NOTES_MAX)}`]
      : []),
  ];
  return {
    text: lines.join('\n'),
    data: {
      level: runner.level,
      runsPerWeek: runner.runsPerWeek,
      availableDays: runner.availableDays,
      longRunDay: runner.longRunDay,
      age: age ?? null,
      maxHr: zones?.maxHr ?? null,
      maxHrFrom: zones?.maxHrFrom ?? null,
      restHr: hr.restHr ?? null,
      zoneLimits: zones?.limits ?? null,
      injuryHistory: runner.injuryHistory,
      injuryNotes: runner.injuryNotes ?? null,
    },
  };
}

function strengthWeek({ data, text }: CoachContext, args: Record<string, unknown>): ToolResult {
  const { today } = data;
  const plan = planOf(data);
  if (!plan) return { text: NO_PLAN };
  const number = args.week as number | undefined;
  let week: Week | undefined;
  if (number !== undefined) {
    week = plan.weeks.find((w) => w.index === number);
    if (!week) {
      throw new InvalidRequestError(
        'week',
        `the plan has weeks ${plan.weeks[0]?.index} to ${plan.weeks.at(-1)?.index}`,
      );
    }
  } else {
    week = plan.weeks.find((w) => w.startDate <= today && today <= weekEnd(w));
    if (!week) {
      throw new InvalidRequestError('week', 'today is outside the plan; give a week number');
    }
  }
  const sessions = week.sessions.filter((s): s is StrengthSession => s.kind === 'strength');
  if (sessions.length === 0) {
    return {
      text: `No strength sessions in week ${week.index}.`,
      data: { week: week.index, sessions: [] },
    };
  }
  const rows = sessions.map((s) => ({ s, items: strengthChecklist(plan, s.id) }));
  return {
    text: [
      `Week ${week.index}`,
      ...rows.flatMap(({ s, items }) => [
        sessionLine(text, s, unitOf(data)),
        ...items.map((i) => `- ${text.plan.session.strengthItem(i)}`),
      ]),
    ].join('\n'),
    data: {
      week: week.index,
      sessions: rows.map(({ s, items }) => ({
        id: s.id,
        date: s.date,
        type: s.type,
        intensity: s.intensity,
        minutes: s.minutes,
        items: items.map((i) => ({ ...i, name: text.exercise(i.exerciseId) })),
      })),
    },
  };
}

const weekEnd = (week: Week): string =>
  new Date(Date.parse(`${week.startDate}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);

export const READ_TOOLS: readonly Tool[] = [
  {
    name: 'list_runs',
    title: 'List runs',
    description:
      "Lists the runner's recorded runs, newest first: date, distance, moving time, average pace, source app and the planned session it matched. Give from and to dates (inclusive) and a limit to narrow it. Use run_detail with a run id for one run.",
    category: 'runs',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: LIST_SCHEMA,
    run: listRuns,
  },
  {
    name: 'run_detail',
    title: 'Run detail',
    description:
      'Shows one recorded run: splits, heart rate and time in each zone, climb, rep-by-rep results against the planned paces with the session verdict, best efforts and the effort the runner logged. Use it to answer whether a session was on target. Give a run id from list_runs.',
    category: 'runs',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: {
      type: 'object',
      properties: { runId: { type: 'string', description: 'Run id from list_runs' } },
      required: ['runId'],
      additionalProperties: false,
    },
    run: runDetail,
  },
  {
    name: 'list_activities',
    title: 'List activities',
    description:
      "Lists the runner's other workouts (rides, walks, strength and so on), newest first: date, type, duration, distance, average heart rate and training load. Give from and to dates (inclusive) and a limit to narrow it.",
    category: 'runs',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: LIST_SCHEMA,
    run: listActivities,
  },
  {
    name: 'fitness',
    title: 'Fitness',
    description:
      "Gives the runner's current VDOT, the estimated race times at that fitness, the log of VDOT changes with their causes, and the best effort per distance across all recorded runs. Use it to answer whether the runner is on track or what a trial result means.",
    category: 'fitness',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: NO_ARGS,
    run: fitness,
  },
  {
    name: 'profile',
    title: 'Runner profile',
    description:
      "Gives the runner's level, runs per week, age, max and resting heart rate, heart-rate zone limits and injury history with the runner's own injury notes. Use it before advising on heart-rate zones or injury risk.",
    category: 'profile',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: NO_ARGS,
    run: ({ data }) => profile(data),
  },
  {
    name: 'strength_week',
    title: 'Strength week',
    description:
      'Shows the strength sessions of one week with their date, type, intensity and the exercise checklist (sets, reps or seconds). Give a week number as the plan shows it; with none it shows this week.',
    category: 'strength',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: {
      type: 'object',
      properties: {
        week: { type: 'integer', minimum: 0, description: 'Week number as the plan shows it' },
      },
      additionalProperties: false,
    },
    run: strengthWeek,
  },
  PAST_PLANS_TOOL,
];
