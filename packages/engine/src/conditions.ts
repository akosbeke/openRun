import { unchanged, withoutPaceTargets } from './adjust.js';
import { windowEnd } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate } from './library.js';
import { logFor } from './log.js';
import { checkedInput, checkedProposal, deepEqual, isoDate, lastDay } from './operations.js';
import {
  ALTITUDE_MAX_DAYS,
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  ALTITUDE_PACE_CUTOFF_M,
  ALTITUDE_PCT_PER_1000_M,
  ALTITUDE_START_M,
  EFFORT_BY_ZONE,
  HEAT_MAX_C,
  HEAT_MIN_C,
  HEAT_PACE_CUTOFF_C,
  HEAT_SLOWDOWN,
} from './tables.js';
import type { ProblemDate } from './problem.js';
import type {
  AltitudeStay,
  HotDay,
  IsoDate,
  Plan,
  PlanRecord,
  Proposal,
  Reason,
  RunSession,
  RunSteps,
  Session,
  Step,
  TemplateId,
} from './types.js';
import { int, object } from './validate.js';

export interface Slowdown {
  readonly pct: number;
  readonly paces: boolean;
}

const tenths = (v: number): number => Math.round(v * 10) / 10;

export function heatSlowdown(celsius: number): Slowdown {
  const paces = celsius < HEAT_PACE_CUTOFF_C;
  const [first] = HEAT_SLOWDOWN;
  const last = HEAT_SLOWDOWN.at(-1);
  if (!first || !last) throw new Error('HEAT_SLOWDOWN is empty');
  if (celsius <= first[0]) return { pct: first[1], paces };
  if (celsius >= last[0]) return { pct: last[1], paces };
  const upper = HEAT_SLOWDOWN.findIndex(([c]) => c >= celsius);
  const [c0, p0] = HEAT_SLOWDOWN[upper - 1] as readonly [number, number];
  const [c1, p1] = HEAT_SLOWDOWN[upper] as readonly [number, number];
  return { pct: tenths(p0 + ((celsius - c0) / (c1 - c0)) * (p1 - p0)), paces };
}

export function altitudeSlowdown(metres: number): Slowdown {
  const above = Math.max(0, metres - ALTITUDE_START_M);
  return {
    pct: tenths((ALTITUDE_PCT_PER_1000_M * above) / 1000),
    paces: metres <= ALTITUDE_PACE_CUTOFF_M,
  };
}

const inStay = (stay: AltitudeStay, date: IsoDate): boolean =>
  stay.window.start <= date && date <= windowEnd(stay.window);

export function conditionsOn(
  plan: Plan,
  date: IsoDate,
): { readonly heat?: HotDay; readonly altitude?: AltitudeStay } {
  let heat: HotDay | undefined;
  let altitude: AltitudeStay | undefined;
  for (const r of plan.adjustments ?? []) {
    if (r.kind === 'heat' && r.date === date) heat = r;
    if (r.kind === 'altitude' && inStay(r, date)) altitude = r;
  }
  return { ...(heat && { heat }), ...(altitude && { altitude }) };
}

const isCondition = (r: Reason): boolean => r.code === 'HOT_DAY' || r.code === 'ALTITUDE';

const stepsOf = (s: RunSteps): Step[] =>
  [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown].filter(
    (step): step is Step => step !== undefined,
  );

const hasPaceTarget = (s: RunSteps): boolean =>
  stepsOf(s).some(
    (step) => step.target.pace !== undefined || step.target.paceCeiling !== undefined,
  );

// Whether the run has pace targets at sea level, the ones heat or altitude could ease
export const paceTargetsAtSeaLevel = (run: RunSession): boolean =>
  hasPaceTarget(run.baseSteps ?? run);

const slower = (v: number, factor: number): number => (factor === 1 ? v : Math.round(v * factor));

// The run with `steps`, without `baseSteps`
function withSteps(s: RunSession, steps: RunSteps, why: readonly Reason[]): RunSession {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { warmup, cooldown, baseSteps, ...rest } = s;
  return {
    ...rest,
    why,
    ...(steps.warmup && { warmup: steps.warmup }),
    blocks: steps.blocks,
    ...(steps.cooldown && { cooldown: steps.cooldown }),
  };
}

// The run with its sea-level steps, as an operation that rebuilds it starts from
export const seaLevel = (s: RunSession): RunSession =>
  s.baseSteps
    ? withSteps(
        s,
        s.baseSteps,
        s.why.filter((r) => !isCondition(r)),
      )
    : s;

// The zones a template's steps are built at
function zonesOf(templateId: TemplateId): ReadonlySet<string> {
  const { zone, params } = getTemplate(templateId);
  return new Set([
    zone,
    ...(params.kind === 'easyWithReps' ? [params.zone] : []),
    ...(params.kind === 'mixed' ? params.segments.map((seg) => seg.zone) : []),
  ]);
}

const centre = ({ target: { pace } }: Step): number | undefined =>
  pace && (pace.fast + pace.slow) / 2;

// Whether a step of the run is a rep at repetition pace, read from the run and not today's
// profile, so a run kept from before a recalibration still finds its reps
function repTest(templateId: TemplateId, base: RunSteps): (step: Step) => boolean {
  const zones = zonesOf(templateId);
  if (!zones.has('R')) return () => false;
  const hardest = (step: Step) =>
    step.target.pace !== undefined && step.target.effort === EFFORT_BY_ZONE.R;
  if (!zones.has('I')) return hardest;
  // Interval steps share the effort: the reps are the fastest
  const fastest = Math.min(
    ...stepsOf(base)
      .filter(hardest)
      .map((step) => centre(step) as number),
  );
  return (step) => hardest(step) && centre(step) === fastest;
}

interface Easing {
  readonly reasons: readonly Reason[];
  readonly paces: boolean;
  readonly heatFactor: number;
  readonly altitudeFactor: number;
  readonly isRep: (step: Step) => boolean;
}

// A slowdown that rounds to nothing leaves the paces as they are
const counts = (slowdown: Slowdown | undefined): slowdown is Slowdown =>
  slowdown !== undefined && (slowdown.pct > 0 || !slowdown.paces);

// How heat and altitude ease a run with these sea-level steps on its day
function easing(plan: Plan, s: RunSession, base: RunSteps): Easing | undefined {
  // A run without pace targets has nothing to ease and gets no note about paces
  if (!hasPaceTarget(base)) return undefined;
  const { heat, altitude } = conditionsOn(plan, s.date);
  const hot = heat && heatSlowdown(heat.celsius);
  const high = altitude && altitudeSlowdown(altitude.metres);
  if (!counts(hot) && !counts(high)) return undefined;
  const paces = hot?.paces !== false && high?.paces !== false;
  const isRep = repTest(s.templateId, base);
  // Without pace targets only a condition past its own cut-off has something to say
  const reasons: Reason[] = [];
  if (heat && counts(hot) && (paces || !hot.paces)) {
    reasons.push({ code: 'HOT_DAY', params: { celsius: heat.celsius, ...hot } });
  }
  if (altitude && counts(high) && (paces || !high.paces)) {
    const reps = paces && stepsOf(base).some(isRep);
    reasons.push({ code: 'ALTITUDE', params: { metres: altitude.metres, ...high, reps } });
  }
  return {
    reasons,
    paces,
    heatFactor: counts(hot) ? 1 + hot.pct / 100 : 1,
    altitudeFactor: counts(high) ? 1 + high.pct / 100 : 1,
    isRep,
  };
}

// The heat and altitude reasons an unlogged run gets from the records of its day
export const conditionReasons = (plan: Plan, s: RunSession): readonly Reason[] =>
  easing(plan, s, s.baseSteps ?? s)?.reasons ?? [];

function conditioned(plan: Plan, s: RunSession): RunSession {
  const base: RunSteps = s.baseSteps ?? {
    ...(s.warmup && { warmup: s.warmup }),
    blocks: s.blocks,
    ...(s.cooldown && { cooldown: s.cooldown }),
  };
  const why = s.why.filter((r) => !isCondition(r));
  const ease = easing(plan, s, base);
  if (!ease) {
    return s.baseSteps === undefined && why.length === s.why.length ? s : withSteps(s, base, why);
  }

  // Reps keep their sea-level speed at altitude; heat slows them like every other step
  const eased = (step: Step): Step => {
    const { pace, paceCeiling } = step.target;
    const factor = ease.heatFactor * (ease.isRep(step) ? 1 : ease.altitudeFactor);
    return {
      ...step,
      target: {
        ...step.target,
        ...(pace && { pace: { fast: slower(pace.fast, factor), slow: slower(pace.slow, factor) } }),
        ...(paceCeiling !== undefined && { paceCeiling: slower(paceCeiling, factor) }),
      },
    };
  };

  const steps = withSteps(s, base, [...why, ...ease.reasons]);
  const run: RunSession = ease.paces
    ? {
        ...steps,
        ...(base.warmup && { warmup: eased(base.warmup) }),
        blocks: base.blocks.map((b) => ({ ...b, steps: b.steps.map(eased) })),
        ...(base.cooldown && { cooldown: eased(base.cooldown) }),
      }
    : withoutPaceTargets(steps);
  const next = { ...run, baseSteps: base };
  return deepEqual(next, s) ? s : next;
}

// Every unlogged run with its paces for the heat and altitude records of its day; idempotent
export function withConditions(plan: Plan): Plan {
  let changed = false;
  const weeks = plan.weeks.map((w) => {
    const sessions = w.sessions.map((s): Session =>
      s.kind === 'run' && !logFor(plan, s.id) ? conditioned(plan, s) : s,
    );
    if (unchanged(w, sessions)) return w;
    changed = true;
    return { ...w, sessions };
  });
  return changed ? { ...plan, weeks } : plan;
}

// The plan with these records; no records at all leaves the field out
function withRecords(plan: Plan, adjustments: readonly PlanRecord[]): Plan {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { adjustments: _, ...rest } = plan;
  return adjustments.length > 0 ? { ...rest, adjustments } : rest;
}

function inPlan(
  plan: Plan,
  value: unknown,
  field: string,
  today: IsoDate,
  date: ProblemDate = 'date',
): IsoDate {
  const day = isoDate(value, field, date);
  if (day < today)
    throw new InvalidRequestError(field, 'must be today or later', {
      code: 'date-past',
      params: { date },
    });
  if (day < (plan.weeks[0]?.startDate ?? day) || day > lastDay(plan)) {
    throw new InvalidRequestError(field, 'must fall within the plan', {
      code: 'date-outside-plan',
      params: { date },
    });
  }
  return day;
}

// A run done on a treadmill keeps the paces it was run at while its speeds are still to be typed.
// Unlike a log, nothing in the plan says so, so the day itself is refused
function checkNotWaiting(
  plan: Plan,
  date: IsoDate,
  field: string,
  waiting: readonly string[],
): void {
  const runs = plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  if (runs.some((s) => waiting.includes(s.id))) {
    throw new InvalidRequestError(field, 'a logged session cannot be eased', {
      code: 'session-logged',
      params: { action: 'ease' },
    });
  }
}

export function hotDay(
  plan: Plan,
  day: HotDay,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const checked = object(day, 'day', ['date', 'celsius']);
  const date = inPlan(plan, checked.date, 'day.date', today);
  checkNotWaiting(plan, date, 'day.date', waiting);
  const celsius = int(checked.celsius, 'day.celsius', HEAT_MIN_C, HEAT_MAX_C, {
    code: 'heat-range',
    params: { minC: HEAT_MIN_C, maxC: HEAT_MAX_C },
  });
  const records = (plan.adjustments ?? []).filter((r) => !(r.kind === 'heat' && r.date === date));
  return checkedProposal(plan, withRecords(plan, [...records, { kind: 'heat', date, celsius }]));
}

export function clearHotDay(
  plan: Plan,
  date: IsoDate,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const day = inPlan(plan, date, 'date', today);
  checkNotWaiting(plan, day, 'date', waiting);
  const records = plan.adjustments ?? [];
  const kept = records.filter((r) => !(r.kind === 'heat' && r.date === day));
  if (kept.length === records.length)
    throw new InvalidRequestError('date', 'has no hot day', { code: 'no-hot-day' });
  return checkedProposal(plan, withRecords(plan, kept));
}

export function atAltitude(plan: Plan, stay: AltitudeStay, today: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const checked = object(stay, 'stay', ['window', 'metres']);
  const window = object(checked.window, 'stay.window', ['start', 'days']);
  const start = inPlan(plan, window.start, 'stay.window.start', today, 'start');
  const days = int(window.days, 'stay.window.days', 1, ALTITUDE_MAX_DAYS, {
    code: 'stay-too-long',
    params: { days: ALTITUDE_MAX_DAYS },
  });
  const metres = int(checked.metres, 'stay.metres', ALTITUDE_MIN_M, ALTITUDE_MAX_M, {
    code: 'altitude-range',
    params: { minM: ALTITUDE_MIN_M, maxM: ALTITUDE_MAX_M },
  });
  const record: PlanRecord = { kind: 'altitude', window: { start, days }, metres };
  const end = windowEnd(record.window);
  const records = (plan.adjustments ?? []).filter(
    (r) => !(r.kind === 'altitude' && r.window.start <= end && start <= windowEnd(r.window)),
  );
  return checkedProposal(plan, withRecords(plan, [...records, record]));
}
