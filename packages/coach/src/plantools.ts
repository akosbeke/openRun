import {
  FEET_PER_METRE,
  InvalidRequestError,
  distanceMetres,
  logFor,
  plannedKph,
  resolveZones,
  runDaysOn,
  strengthChecklist,
} from '@openrun/engine';
import type {
  Block,
  DistanceUnit,
  Effort,
  HrZone,
  Plan,
  PhaseName,
  PlanRequest,
  ResolvedZones,
  RunSteps,
  Session,
  SessionLog,
  Step,
  Week,
} from '@openrun/engine';
import { historyOf, planOf, unitOf } from './data.js';
import type { CoachData } from './data.js';
import { sharedNote } from './operation.js';
import { READ_ONLY } from './tool.js';
import type { CoachContext, Tool, ToolResult } from './tool.js';
import {
  NO_MAX_HR,
  dateRangeText,
  dateText,
  distanceText,
  durationText,
  paceRangeText,
  paceText,
  raceDistanceLabel,
  runnerText,
  sessionLine,
  speedText,
  text,
  timeText,
  todayText,
  vdotText,
} from './text.js';

const NO_PLAN = 'No plan in openRun yet.';

const PHASE_NAMES: Record<PhaseName, string> = {
  leadIn: 'Lead-in',
  runWalk: 'Run/walk',
  base: 'Base',
  build: 'Build',
  peak: 'Peak',
  taper: 'Taper',
  recovery: 'Recovery',
};

const EFFORT_NAMES: Record<Effort, string> = {
  1: 'Recovery',
  2: 'Easy',
  3: 'Steady',
  4: 'Threshold',
  5: 'Hard',
};

const KIND_NAMES: Record<Exclude<PlanRequest['kind'], 'race'>, string> = {
  runWalk: 'Run/walk plan',
  base: 'Base plan',
  recovery: 'Recovery plan',
};

const ADJUSTMENT_NAMES: Record<NonNullable<Week['adjustment']>, string> = {
  shortened: 'shortened',
  away: 'away',
  easing: 'eased',
  tuneUp: 'tune-up',
  return: 'easing back in',
};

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

export function goalText(plan: Plan, unit: DistanceUnit): { text: string; data: object } {
  const { request } = plan;
  if (request.kind !== 'race') {
    return { text: KIND_NAMES[request.kind], data: { kind: request.kind } };
  }
  const { race } = request;
  const metres = distanceMetres(race.distance);
  const parts = [
    ...(race.name ? [`Runner's text: ${runnerText(race.name)}`] : []),
    raceDistanceLabel(metres, unit),
    dateText(race.date, 'day'),
    ...(race.goalTimeS !== undefined ? [`goal time ${timeText(race.goalTimeS)}`] : []),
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

const sessionData = (plan: Plan, s: Session, unit: DistanceUnit) => ({
  id: s.id,
  date: s.date,
  kind: s.kind,
  line: sessionLine(s, unit),
  status: statusOf(plan, s),
});

function overview(data: CoachData): ToolResult {
  const { today } = data;
  const plan = planOf(data);
  const unit = unitOf(data);
  if (!plan) return { text: `${todayText(today)}\n${NO_PLAN}`, data: { today } };
  const goal = goalText(plan, unit);
  const week = currentWeek(plan, today);
  const weekNumber = week?.index;
  const lines = [todayText(today), `Goal: ${goal.text}`];
  if (week) {
    lines.push(
      `Now: ${PHASE_NAMES[week.phase]} phase, week ${week.index} of ${lastWeek(plan)}${week.isCutback ? ' (cutback week)' : ''}`,
    );
  } else {
    const first = plan.weeks[0];
    lines.push(
      first && today < first.startDate
        ? `Now: the plan starts on ${dateText(first.startDate, 'day')}`
        : 'Now: the plan has ended',
    );
  }
  const { vdot, paces } = plan.profile;
  if (vdot !== undefined && paces) {
    lines.push(
      `VDOT ${vdotText(vdot)}${plan.profile.vdotEstimated ? ' (estimated)' : ''}. Paces: easy up to ${paceText(paces.easyCeiling, unit)}, marathon ${paceText(paces.marathon, unit)}, threshold ${paceText(paces.threshold, unit)}, interval ${paceText(paces.interval, unit)}, repetition ${paceText(paces.repetition, unit)}`,
    );
  }
  const days = runDaysOn(plan, week?.startDate ?? today);
  lines.push(
    `Run days: ${days.availableDays.join(', ')} (long run ${days.longRunDay}, ${days.runsPerWeek} runs a week)`,
  );
  if (week) {
    lines.push('This week:', ...week.sessions.map((s) => sessionLine(s, unit)));
  }
  const next = data.doc.chain?.next?.plan.request ?? plan.nextPlan;
  if (next) {
    lines.push(
      `Next plan lined up: ${next.kind === 'race' ? 'race plan' : KIND_NAMES[next.kind]}, starting ${dateText(next.startDate, 'day')}`,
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
      thisWeek: (week?.sessions ?? []).map((s) => sessionData(plan, s, unit)),
      next: next ? { kind: next.kind, startDate: next.startDate } : null,
    },
  };
}

// As the app's sheets: °F and ft for a runner in miles
const temperatureText = (celsius: number, unit: DistanceUnit): string =>
  unit === 'mi' ? `${Math.round((celsius * 9) / 5 + 32)} °F` : `${celsius} °C`;
const elevationText = (metres: number, unit: DistanceUnit): string =>
  unit === 'mi' ? `${Math.round(metres * FEET_PER_METRE)} ft` : `${metres} m`;

function adjustmentNotes(plan: Plan, week: Week, unit: DistanceUnit): string[] {
  const notes = week.adjustment ? [`Week is ${ADJUSTMENT_NAMES[week.adjustment]}`] : [];
  for (const record of plan.adjustments ?? []) {
    switch (record.kind) {
      case 'heat':
        if (inWeek(week, record.date)) {
          notes.push(
            `Hot day ${dateText(record.date, 'day')}: ${temperatureText(record.celsius, unit)}`,
          );
        }
        break;
      case 'altitude': {
        const end = addDays(record.window.start, record.window.days - 1);
        if (overlapsWeek(week, record.window.start, end)) {
          notes.push(
            `At altitude ${elevationText(record.metres, unit)}, ${dateRangeText(record.window.start, end)}`,
          );
        }
        break;
      }
      case 'away':
        if (overlapsWeek(week, record.trip.start, record.trip.end)) {
          notes.push(
            `Away ${dateRangeText(record.trip.start, record.trip.end)}, ${record.trip.running === 'none' ? 'no running' : 'easy running'}`,
          );
        }
        break;
      case 'easing': {
        const end = addDays(record.window.start, record.window.days - 1);
        if (overlapsWeek(week, record.window.start, end)) {
          notes.push(`Eased ${dateRangeText(record.window.start, end)}`);
        }
        break;
      }
      default:
        break;
    }
  }
  return notes;
}

function weekDetail(data: CoachData, args: Record<string, unknown>): ToolResult {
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
  const notes = adjustmentNotes(plan, week, unit);
  const size = [
    ...(week.plannedDistanceM !== undefined ? [distanceText(week.plannedDistanceM, unit)] : []),
    durationText(week.plannedDurationS),
  ].join(', ');
  const lines = [
    `Week ${index} of ${lastWeek(plan)}: ${dateRangeText(week.startDate, weekEnd(week))}, ${PHASE_NAMES[week.phase]} phase${week.isCutback ? ', cutback week' : ''}`,
    `Planned: ${size}`,
    ...notes.map((n) => `Note: ${n}`),
    ...week.sessions.map(
      (s) => `${sessionLine(s, unit)} [${statusText(logFor(plan, s.id))}] (${s.id})`,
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
      sessions: week.sessions.map((s) => sessionData(plan, s, unit)),
    },
  };
}

function zoneText(zone: HrZone, zones: ResolvedZones | undefined): string {
  if (!zones) return `HR zone ${zone}`;
  const { limits } = zones;
  if (zone === 1) return `HR zone 1: up to ${limits[0]} bpm`;
  if (zone === 5) return `HR zone 5: above ${limits[3]} bpm`;
  return `HR zone ${zone}: ${(limits[zone - 2] as number) + 1}–${limits[zone - 1]} bpm`;
}

function stepGoalText(step: Step, unit: DistanceUnit): string {
  const { goal } = step;
  switch (goal.type) {
    case 'distance': {
      const m = Math.round(goal.metres);
      return m < 1000 && (unit === 'km' || m % 100 === 0) ? `${m} m` : distanceText(m, unit);
    }
    case 'time':
      return goal.seconds < 120 ? `${Math.round(goal.seconds)} s` : durationText(goal.seconds);
    case 'open':
      return 'open';
  }
}

const STEP_NAMES: Record<Step['kind'], string> = { run: 'Run', walk: 'Walk', recover: 'Recover' };

// A step's target without the treadmill speed: pace range, pace ceiling, HR zone or effort
export function targetText(
  { pace, paceCeiling, hrZone, effort }: Step['target'],
  unit: DistanceUnit,
  zones?: ResolvedZones,
): string {
  if (pace) return paceRangeText(pace, unit);
  if (paceCeiling !== undefined) return `up to ${paceText(paceCeiling, unit)}`;
  if (hrZone !== undefined) return zoneText(hrZone, zones);
  return EFFORT_NAMES[effort];
}

function stepData(step: Step, unit: DistanceUnit, zones: ResolvedZones | undefined) {
  const { pace, paceCeiling, hrZone, effort } = step.target;
  const target = pace
    ? `${targetText(step.target, unit)}, treadmill ${speedText(plannedKph(pace, unit), unit)}`
    : targetText(step.target, unit, zones);
  const goal = stepGoalText(step, unit);
  return {
    text: `${STEP_NAMES[step.kind]} ${goal}, ${target}`,
    data: {
      kind: step.kind,
      goal: step.goal,
      goalText: goal,
      effort,
      target,
      paceFastSPerKm: pace?.fast ?? null,
      paceSlowSPerKm: pace?.slow ?? null,
      paceCeilingSPerKm: paceCeiling ?? null,
      treadmillKph: pace ? plannedKph(pace, unit) : null,
      hrZone: hrZone ?? null,
    },
  };
}

function sectionsOf(steps: RunSteps, unit: DistanceUnit, zones: ResolvedZones | undefined) {
  const single = (step: Step): Block => ({ repeat: 1, steps: [step] });
  const raw = [
    ...(steps.warmup ? [{ title: 'Warm-up', blocks: [single(steps.warmup)] }] : []),
    ...(steps.blocks.length > 0 ? [{ title: 'Main', blocks: steps.blocks }] : []),
    ...(steps.cooldown ? [{ title: 'Cool-down', blocks: [single(steps.cooldown)] }] : []),
  ];
  return raw.map((section) => ({
    title: section.title,
    blocks: section.blocks.map((b) => ({
      repeat: b.repeat,
      steps: b.steps.map((step) => stepData(step, unit, zones)),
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

// A step whose text names an HR zone: targetText shows a pace first
const hasZoneStep = (steps: RunSteps): boolean =>
  [steps.warmup, ...steps.blocks.flatMap((b) => b.steps), steps.cooldown].some(
    (step) =>
      step !== undefined &&
      !step.target.pace &&
      step.target.paceCeiling === undefined &&
      step.target.hrZone !== undefined,
  );

function detailOf(data: CoachData, plan: Plan, s: Session) {
  const unit = unitOf(data);
  const zones = resolveZones(data.doc.hr, data.healthBirthDate, data.today);
  const log = logFor(plan, s.id);
  const why = s.why.map((r) => text.reason(r, unit));
  const lines = [`${sessionLine(s, unit)} [${statusText(log)}] (${s.id})`];
  const extra: Record<string, unknown> = {};
  switch (s.kind) {
    case 'run': {
      const sections = sectionsOf(s, unit, zones);
      lines.push(...sectionLines(sections));
      extra.sections = sections;
      if (s.baseSteps) {
        const base = sectionsOf(s.baseSteps, unit, zones);
        lines.push(
          'Slowed from the sea-level session. Without the slowdown it would be:',
          ...sectionLines(base),
        );
        extra.baseSections = base;
      }
      break;
    }
    case 'race':
      lines.push(`Target time ${timeText(s.targetTimeS)}`);
      if (s.forecast) {
        lines.push(`Forecast ${timeText(s.forecast.fastS)}–${timeText(s.forecast.slowS)}`);
      }
      extra.targetTimeS = s.targetTimeS;
      break;
    case 'tuneUp':
      lines.push(`${s.goal ? 'Goal' : 'Predicted'} time ${timeText(s.targetTimeS)}`);
      extra.targetTimeS = s.targetTimeS;
      break;
    case 'strength': {
      const items = strengthChecklist(plan, s.id).map(
        (item) =>
          `${text.exercise(item.exerciseId)} ${item.sets} × ${'reps' in item ? item.reps : `${item.seconds} s`}${item.perSide ? ' each side' : ''}`,
      );
      lines.push('Checklist:', ...items.map((i) => `  ${i}`));
      extra.checklist = items;
      break;
    }
    case 'activity':
      break;
  }
  if (why.length > 0) lines.push('Why:', ...why.map((w) => `  ${w}`));
  return {
    text: lines.join('\n'),
    data: { ...sessionData(plan, s, unit), why, ...extra },
  };
}

function sessionDetail(data: CoachData, args: Record<string, unknown>): ToolResult {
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
  const details = found.map((s) => detailOf(data, plan, s));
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

function recentChanges({ data, grants }: CoachContext): ToolResult {
  if (!planOf(data)) return noPlan();
  const context = { unit: unitOf(data), today: data.today };
  const items = historyOf(data).map((h) => {
    const note = sharedNote(h.note, grants);
    return { id: h.id, label: text.change(note, context), note, appliedAt: h.appliedAt };
  });
  if (items.length === 0) return { text: 'No changes to undo.', data: { changes: [] } };
  const dayOf = (iso: string) => iso.slice(0, 10);
  return {
    text: [
      ...items.map(
        (i) => `${i.id}: ${runnerText(i.label)} (applied ${dateText(dayOf(i.appliedAt), 'short')})`,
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
    run: ({ data }) => overview(data),
  },
  {
    name: 'plan_week',
    title: 'Plan week',
    description:
      "Shows one week of the plan: phase, cutback flag, planned distance and time, each session with its id and whether it is done or skipped, and the week's adjustments (heat, altitude, away, eased). Give a week number or a date; with neither it shows this week.",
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
    run: ({ data }, args) => weekDetail(data, args),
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
    run: ({ data }, args) => sessionDetail(data, args),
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
