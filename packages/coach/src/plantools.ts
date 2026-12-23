import {
  InvalidRequestError,
  distanceMetres,
  logFor,
  plannedKph,
  resolveZones,
  runDaysOn,
  strengthChecklist,
  windowEnd,
} from '@plansays/engine';
import type {
  Block,
  DistanceUnit,
  Plan,
  PlanRecord,
  RunSteps,
  Session,
  SessionLog,
  Step,
  Week,
  ZoneLimits,
} from '@plansays/engine';
import type { StepGroup, Text } from '@plansays/text';
import { changeNote } from '@plansays/training';
import type { PlanChangeBody } from '@plansays/training';
import { historyOf, planOf, unitOf } from './data.js';
import { contextOf, sharedNote } from './operation.js';
import { READ_ONLY } from './tool.js';
import type { CoachContext, Tool, ToolResult } from './tool.js';
import { NO_MAX_HR, runnerText, sessionLine } from './text.js';

const NO_PLAN = 'No plan in Plan Says Run yet.';

const DAY_MS = 86_400_000;
const addDays = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const weekEnd = (week: Week): string => addDays(week.startDate, 6);
const inWeek = (week: Week, date: string): boolean =>
  week.startDate <= date && date <= weekEnd(week);
const overlapsWeek = (week: Week, start: string, end: string): boolean =>
  start <= weekEnd(week) && end >= week.startDate;

const noPlan = (): ToolResult => ({ text: NO_PLAN });

// Weeks are numbered by the engine index, which can start at 0 with a lead-in
const lastWeek = (plan: Plan): number | undefined => plan.weeks.at(-1)?.index;

export function goalText(
  { format, shared }: Text,
  plan: Plan,
  unit: DistanceUnit,
): { text: string; data: object } {
  const { request } = plan;
  if (request.kind !== 'race') {
    return { text: shared.planName(request, unit), data: { kind: request.kind } };
  }
  const { race } = request;
  const metres = distanceMetres(race.distance);
  const parts = [
    ...(race.name ? [`Runner's text: ${runnerText(race.name)}`] : []),
    format.raceDistance(metres, unit),
    format.date(race.date, 'weekdayShort'),
    ...(race.goalTimeS !== undefined ? [`goal time ${format.raceTime(race.goalTimeS)}`] : []),
  ];
  return {
    text: `Race, ${parts.join(' · ')}`,
    data: {
      kind: 'race',
      name: race.name ?? null,
      distanceM: metres,
      date: race.date,
      goalTimeS: race.goalTimeS ?? null,
    },
  };
}

const currentWeek = (plan: Plan, today: string): Week | undefined =>
  plan.weeks.find((w) => inWeek(w, today));

const statusOf = (plan: Plan, s: Session): 'done' | 'skipped' | 'planned' =>
  logFor(plan, s.id)?.status ?? 'planned';

function statusText(log: SessionLog | undefined): string {
  if (!log) return 'planned';
  return log.status === 'skipped' && log.skipReason ? `skipped (${log.skipReason})` : log.status;
}

const sessionData = (text: Text, plan: Plan, s: Session, unit: DistanceUnit) => ({
  id: s.id,
  date: s.date,
  kind: s.kind,
  nameId: s.kind === 'run' ? s.nameId : null,
  line: sessionLine(text, s, unit),
  status: statusOf(plan, s),
});

function overview({ data, text }: CoachContext): ToolResult {
  const { format } = text;
  const { today } = data;
  const todayLine = `Today is ${format.date(today, 'long')}.`;
  const plan = planOf(data);
  const unit = unitOf(data);
  if (!plan) return { text: `${todayLine}\n${NO_PLAN}`, data: { today } };
  const goal = goalText(text, plan, unit);
  const week = currentWeek(plan, today);
  const weekNumber = week?.index;
  const lines = [todayLine, `Goal: ${goal.text}`];
  if (week) {
    lines.push(
      `Now: ${text.phaseName[week.phase]} phase, week ${week.index} of ${lastWeek(plan)}${week.isCutback ? ` (${text.plan.week.cutback})` : ''}`,
    );
  } else {
    const first = plan.weeks[0];
    lines.push(
      first && today < first.startDate
        ? `Now: the plan starts on ${format.date(first.startDate, 'weekdayShort')}`
        : 'Now: the plan has ended',
    );
  }
  const { vdot, paces } = plan.profile;
  if (vdot !== undefined && paces) {
    const pace = (sPerKm: number) => format.paceWithUnit(sPerKm, unit);
    lines.push(
      `VDOT ${format.vdot(vdot)}${plan.profile.vdotEstimated ? ' (estimated)' : ''}. Paces: easy ${format.paceCeiling(paces.easyCeiling, unit)}, marathon ${pace(paces.marathon)}, threshold ${pace(paces.threshold)}, interval ${pace(paces.interval)}, repetition ${pace(paces.repetition)}`,
    );
  }
  const days = runDaysOn(plan, week?.startDate ?? today);
  lines.push(
    `Run days: ${days.availableDays.join(', ')} (long run ${days.longRunDay}, ${days.runsPerWeek} runs a week)`,
  );
  if (week) {
    lines.push('This week:', ...week.sessions.map((s) => sessionLine(text, s, unit)));
  }
  const next = data.doc.chain?.next?.plan.request ?? plan.nextPlan;
  if (next) {
    lines.push(
      `Next plan lined up: ${next.kind === 'race' ? 'race plan' : text.shared.planName(next, unit)}, starting ${format.date(next.startDate, 'weekdayShort')}`,
    );
  }
  return {
    text: lines.join('\n'),
    data: {
      today,
      goal: goal.data,
      phase: week?.phase ?? null,
      weekNumber: weekNumber ?? null,
      totalWeeks: plan.weeks.length,
      isCutback: week?.isCutback ?? false,
      vdot: vdot ?? null,
      paces: paces
        ? {
            easyCeilingSPerKm: paces.easyCeiling,
            marathonSPerKm: paces.marathon,
            thresholdSPerKm: paces.threshold,
            intervalSPerKm: paces.interval,
            repetitionSPerKm: paces.repetition,
          }
        : null,
      runDays: days.availableDays,
      longRunDay: days.longRunDay,
      runsPerWeek: days.runsPerWeek,
      thisWeek: (week?.sessions ?? []).map((s) => sessionData(text, plan, s, unit)),
      next: next ? { kind: next.kind, startDate: next.startDate } : null,
    },
  };
}

// The change behind a record that reaches into the week
function changeInWeek(week: Week, record: PlanRecord): PlanChangeBody | undefined {
  switch (record.kind) {
    case 'heat': {
      const { date, celsius } = record;
      return inWeek(week, date) ? { op: 'hotDay', args: { day: { date, celsius } } } : undefined;
    }
    case 'altitude': {
      const { window, metres } = record;
      return overlapsWeek(week, window.start, windowEnd(window))
        ? { op: 'atAltitude', args: { stay: { window, metres } } }
        : undefined;
    }
    case 'away': {
      const { trip } = record;
      return overlapsWeek(week, trip.start, trip.end)
        ? { op: 'goAway', args: { trip } }
        : undefined;
    }
    case 'easing': {
      const { window } = record;
      return overlapsWeek(week, window.start, windowEnd(window))
        ? { op: 'easeOff', args: { window } }
        : undefined;
    }
    default:
      return undefined;
  }
}

// In the words the app puts on the week and on each change
function adjustmentNotes({ data, text }: CoachContext, plan: Plan, week: Week): string[] {
  const context = contextOf(data);
  return [
    ...(week.adjustment ? [text.plan.week.adjustment[week.adjustment]] : []),
    ...(plan.adjustments ?? []).flatMap((record) => {
      const body = changeInWeek(week, record);
      return body ? [text.change(changeNote(body, plan, context.unit), context)] : [];
    }),
  ];
}

function weekDetail(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const { data, text } = ctx;
  const { format } = text;
  const { today } = data;
  const plan = planOf(data);
  const unit = unitOf(data);
  if (!plan) return noPlan();
  const { week: number, date } = args as { week?: number; date?: string };
  if (number !== undefined && date !== undefined) {
    throw new InvalidRequestError('date', 'give week or date, not both');
  }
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
    const day = date ?? today;
    week = currentWeek(plan, day);
    if (!week) {
      throw new InvalidRequestError(
        date === undefined ? 'week' : 'date',
        date === undefined
          ? 'today is outside the plan; give a week number or a date'
          : `${date} is outside the plan`,
      );
    }
  }
  const { index } = week;
  const notes = adjustmentNotes(ctx, plan, week);
  const size = [
    ...(week.plannedDistanceM !== undefined ? [format.distance(week.plannedDistanceM, unit)] : []),
    format.duration(week.plannedDurationS),
  ].join(', ');
  const lines = [
    `Week ${index} of ${lastWeek(plan)}: ${format.dateRange(week.startDate, weekEnd(week))}, ${text.phaseName[week.phase]} phase${week.isCutback ? `, ${text.plan.week.cutback}` : ''}`,
    `Planned: ${size}`,
    ...notes.map((n) => `Note: ${n}`),
    ...week.sessions.map(
      (s) => `${sessionLine(text, s, unit)} [${statusText(logFor(plan, s.id))}] (${s.id})`,
    ),
  ];
  return {
    text: lines.join('\n'),
    data: {
      week: index,
      startDate: week.startDate,
      endDate: weekEnd(week),
      phase: week.phase,
      isCutback: week.isCutback,
      adjustment: week.adjustment ?? null,
      plannedDistanceM: week.plannedDistanceM ?? null,
      plannedDurationS: week.plannedDurationS,
      notes,
      sessions: week.sessions.map((s) => sessionData(text, plan, s, unit)),
    },
  };
}

function stepData({ coach, format }: Text, step: Step, unit: DistanceUnit, limits?: ZoneLimits) {
  const { pace, paceCeiling, hrZone, effort } = step.target;
  return {
    text: coach.step(step, unit, limits),
    data: {
      kind: step.kind,
      goal: step.goal,
      goalText: format.stepGoal(step.goal, unit),
      effort,
      target: coach.target(step.target, unit, limits),
      paceFastSPerKm: pace?.fast ?? null,
      paceSlowSPerKm: pace?.slow ?? null,
      paceCeilingSPerKm: paceCeiling ?? null,
      treadmillKph: pace ? plannedKph(pace, unit) : null,
      hrZone: hrZone ?? null,
    },
  };
}

function sectionsOf(text: Text, steps: RunSteps, unit: DistanceUnit, limits?: ZoneLimits) {
  const single = (step: Step): Block => ({ repeat: 1, steps: [step] });
  const raw: { group: StepGroup; blocks: readonly Block[] }[] = [
    ...(steps.warmup ? [{ group: 'warmup' as const, blocks: [single(steps.warmup)] }] : []),
    ...(steps.blocks.length > 0 ? [{ group: 'main' as const, blocks: steps.blocks }] : []),
    ...(steps.cooldown ? [{ group: 'cooldown' as const, blocks: [single(steps.cooldown)] }] : []),
  ];
  return raw.map(({ group, blocks }) => ({
    group,
    title: text.shared.stepGroup[group],
    blocks: blocks.map((b) => ({
      repeat: b.repeat,
      steps: b.steps.map((step) => stepData(text, step, unit, limits)),
    })),
  }));
}

function sectionLines(sections: ReturnType<typeof sectionsOf>): string[] {
  return sections.flatMap((section) => [
    `${section.title}:`,
    ...section.blocks.flatMap((b) =>
      b.repeat === 1
        ? b.steps.map((s) => `  ${s.text}`)
        : [`  ${b.repeat} ×:`, ...b.steps.map((s) => `    ${s.text}`)],
    ),
  ]);
}

// A step whose text names an HR zone: a pace comes first
const hasZoneStep = (steps: RunSteps): boolean =>
  [steps.warmup, ...steps.blocks.flatMap((b) => b.steps), steps.cooldown].some(
    (step) =>
      step !== undefined &&
      !step.target.pace &&
      step.target.paceCeiling === undefined &&
      step.target.hrZone !== undefined,
  );

function detailOf({ data, text }: CoachContext, plan: Plan, s: Session) {
  const { format } = text;
  const unit = unitOf(data);
  const limits = resolveZones(data.doc.hr, data.healthBirthDate, data.today)?.limits;
  const log = logFor(plan, s.id);
  const why = s.why.map((r) => text.reason(r, unit));
  const lines = [`${sessionLine(text, s, unit)} [${statusText(log)}] (${s.id})`];
  const extra: Record<string, unknown> = {};
  switch (s.kind) {
    case 'run': {
      const sections = sectionsOf(text, s, unit, limits);
      lines.push(...sectionLines(sections));
      extra.sections = sections;
      if (s.baseSteps) {
        const base = sectionsOf(text, s.baseSteps, unit, limits);
        lines.push(
          'Slowed from the sea-level session. Without the slowdown it would be:',
          ...sectionLines(base),
        );
        extra.baseSections = base;
      }
      break;
    }
    case 'race':
      lines.push(`Target time ${format.raceTime(s.targetTimeS)}`);
      if (s.forecast) {
        lines.push(`Forecast ${format.raceRange(s.forecast.fastS, s.forecast.slowS)}`);
      }
      extra.targetTimeS = s.targetTimeS;
      break;
    case 'tuneUp':
      lines.push(`${s.goal ? 'Goal' : 'Predicted'} time ${format.raceTime(s.targetTimeS)}`);
      extra.targetTimeS = s.targetTimeS;
      break;
    case 'strength': {
      const exercises = strengthChecklist(plan, s.id);
      const items = exercises.map((item) => text.plan.session.strengthItem(item));
      lines.push('Checklist:', ...items.map((i) => `  ${i}`));
      extra.checklist = items;
      extra.exercises = exercises;
      break;
    }
    case 'activity':
      break;
  }
  if (why.length > 0) lines.push('Why:', ...why.map((w) => `  ${w}`));
  return {
    text: lines.join('\n'),
    data: {
      ...sessionData(text, plan, s, unit),
      why,
      whyCodes: s.why.map((r) => r.code),
      ...extra,
    },
  };
}

function sessionDetail(ctx: CoachContext, args: Record<string, unknown>): ToolResult {
  const { data } = ctx;
  const plan = planOf(data);
  if (!plan) return noPlan();
  const { sessionId, date } = args as { sessionId?: string; date?: string };
  if ((sessionId === undefined) === (date === undefined)) {
    throw new InvalidRequestError('sessionId', 'give exactly one of sessionId or date');
  }
  const all = plan.weeks.flatMap((w) => w.sessions);
  const found =
    sessionId !== undefined
      ? all.filter((s) => s.id === sessionId)
      : all.filter((s) => s.date === date);
  if (found.length === 0) {
    throw new InvalidRequestError(
      sessionId !== undefined ? 'sessionId' : 'date',
      sessionId !== undefined
        ? `${sessionId} is not a session of the plan`
        : `no session on ${date}`,
    );
  }
  const details = found.map((s) => detailOf(ctx, plan, s));
  const unresolved =
    !resolveZones(data.doc.hr, data.healthBirthDate, data.today) &&
    found.some(
      (s) =>
        s.kind === 'run' &&
        (hasZoneStep(s) || (s.baseSteps !== undefined && hasZoneStep(s.baseSteps))),
    );
  return {
    text: [...details.map((d) => d.text), ...(unresolved ? [NO_MAX_HR] : [])].join('\n\n'),
    data: { sessions: details.map((d) => d.data) },
  };
}

function recentChanges({ data, grants, text }: CoachContext): ToolResult {
  if (!planOf(data)) return noPlan();
  const context = contextOf(data);
  const items = historyOf(data).map((h) => {
    const note = sharedNote(h.note, grants);
    return { id: h.id, label: text.change(note, context), note, appliedAt: h.appliedAt };
  });
  if (items.length === 0) return { text: 'No changes to undo.', data: { changes: [] } };
  const dayOf = (iso: string) => iso.slice(0, 10);
  return {
    text: [
      ...items.map(
        (i) =>
          `${i.id}: ${runnerText(i.label)} (applied ${text.format.date(dayOf(i.appliedAt), 'short')})`,
      ),
      'These can be undone with undo_change.',
    ].join('\n'),
    data: { changes: items },
  };
}

export const PLAN_TOOLS: readonly Tool[] = [
  {
    name: 'plan_overview',
    title: 'Plan overview',
    description:
      "Start here: call it first, it also gives today's date, which is the date to use instead of your own clock. Gives the runner's goal, the current phase and week number, VDOT and the five training paces, the run days, this week's sessions and any next plan lined up. Use it before advising on training.",
    category: 'plan',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: overview,
  },
  {
    name: 'plan_week',
    title: 'Plan week',
    description:
      "Shows one week of the plan: phase, cutback flag, planned distance and time, each session with its id and whether it is done or skipped, and the week's adjustments (heat, altitude, away, eased). A trip not said to have easy runs means no running. Give a week number or a date; with neither it shows this week.",
    category: 'plan',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: {
      type: 'object',
      properties: {
        week: {
          type: 'integer',
          minimum: 0,
          description: 'Week number as the plan shows it',
        },
        date: { type: 'string', description: 'Any date (YYYY-MM-DD) in the week wanted' },
      },
      additionalProperties: false,
    },
    run: weekDetail,
  },
  {
    name: 'session_detail',
    title: 'Session detail',
    description:
      'Shows one planned session step by step: warm-up, main blocks with repeats, cool-down, each with its goal and target (pace range, treadmill speed or heart-rate zone in bpm), and why the session is there. Give a session id or a date. Every pace, speed and zone it gives comes from the plan; never compute your own.',
    category: 'plan',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Session id from plan_week or plan_overview' },
        date: {
          type: 'string',
          description: 'Date (YYYY-MM-DD); gives every session planned that day',
        },
      },
      additionalProperties: false,
    },
    run: sessionDetail,
  },
  {
    name: 'recent_changes',
    title: 'Recent changes',
    description:
      'Lists the changes made to the plan that can still be undone, with their ids and when they were applied. Use it to see what changed lately or to find the id to pass to undo_change.',
    category: 'plan',
    access: 'see',
    annotations: READ_ONLY,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: recentChanges,
  },
];
