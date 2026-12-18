import { unchanged, withoutPaceTargets } from './adjust.js';
import { windowEnd } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { logFor } from './log.js';
import { checkedInput, checkedProposal, deepEqual, isoDate, lastDay } from './operations.js';
import {
  ALTITUDE_MAX_DAYS,
  ALTITUDE_MAX_M,
  ALTITUDE_MIN_M,
  ALTITUDE_PACE_CUTOFF_M,
  ALTITUDE_PCT_PER_1000_M,
  ALTITUDE_START_M,
  HEAT_MAX_C,
  HEAT_MIN_C,
  HEAT_PACE_CUTOFF_C,
  HEAT_SLOWDOWN,
} from './tables.js';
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

function conditioned(plan: Plan, s: RunSession): RunSession {
  const base: RunSteps = s.baseSteps ?? {
    ...(s.warmup && { warmup: s.warmup }),
    blocks: s.blocks,
    ...(s.cooldown && { cooldown: s.cooldown }),
  };
  const why = s.why.filter((r) => !isCondition(r));
  const { heat, altitude } = conditionsOn(plan, s.date);
  // A run without pace targets has nothing to ease and gets no note about paces
  if ((!heat && !altitude) || !hasPaceTarget(base)) {
    return s.baseSteps === undefined && why.length === s.why.length ? s : withSteps(s, base, why);
  }

  const hot = heat && heatSlowdown(heat.celsius);
  const high = altitude && altitudeSlowdown(altitude.metres);
  const repetition = plan.profile.paces?.repetition;
  const isRep = ({ target: { pace } }: Step): boolean =>
    pace !== undefined &&
    repetition !== undefined &&
    Math.abs((pace.fast + pace.slow) / 2 - repetition) < 0.5;
  const reps = stepsOf(base).some(isRep);
  const reasons: Reason[] = [];
  if (heat && hot) reasons.push({ code: 'HOT_DAY', params: { celsius: heat.celsius, ...hot } });
  if (altitude && high) {
    // Without pace targets no rep keeps its speed
    const params = { metres: altitude.metres, ...high, reps: high.paces && reps };
    reasons.push({ code: 'ALTITUDE', params });
  }
  const heatFactor = 1 + (hot?.pct ?? 0) / 100;
  const altitudeFactor = 1 + (high?.pct ?? 0) / 100;

  // Reps keep their sea-level speed at altitude; heat slows them like every other step
  const eased = (step: Step): Step => {
    const { pace, paceCeiling } = step.target;
    const factor = heatFactor * (isRep(step) ? 1 : altitudeFactor);
    return {
      ...step,
      target: {
        ...step.target,
        ...(pace && { pace: { fast: slower(pace.fast, factor), slow: slower(pace.slow, factor) } }),
        ...(paceCeiling !== undefined && { paceCeiling: slower(paceCeiling, factor) }),
      },
    };
  };

  const steps = withSteps(s, base, [...why, ...reasons]);
  const run: RunSession =
    hot?.paces === false || high?.paces === false
      ? withoutPaceTargets(steps)
      : {
          ...steps,
          ...(base.warmup && { warmup: eased(base.warmup) }),
          blocks: base.blocks.map((b) => ({ ...b, steps: b.steps.map(eased) })),
          ...(base.cooldown && { cooldown: eased(base.cooldown) }),
        };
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

function inPlan(plan: Plan, value: unknown, field: string, today: IsoDate): IsoDate {
  const day = isoDate(value, field);
  if (day < today) throw new InvalidRequestError(field, 'must be today or later');
  if (day < (plan.weeks[0]?.startDate ?? day) || day > lastDay(plan)) {
    throw new InvalidRequestError(field, 'must fall within the plan');
  }
  return day;
}

export function hotDay(plan: Plan, day: HotDay, today: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const checked = object(day, 'day', ['date', 'celsius']);
  const date = inPlan(plan, checked.date, 'day.date', today);
  const celsius = int(checked.celsius, 'day.celsius', HEAT_MIN_C, HEAT_MAX_C);
  const records = (plan.adjustments ?? []).filter((r) => !(r.kind === 'heat' && r.date === date));
  return checkedProposal(plan, withRecords(plan, [...records, { kind: 'heat', date, celsius }]));
}

export function clearHotDay(plan: Plan, date: IsoDate, today: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  isoDate(date, 'date');
  const records = plan.adjustments ?? [];
  const kept = records.filter((r) => !(r.kind === 'heat' && r.date === date));
  if (kept.length === records.length) throw new InvalidRequestError('date', 'has no hot day');
  return checkedProposal(plan, withRecords(plan, kept));
}

export function atAltitude(plan: Plan, stay: AltitudeStay, today: IsoDate): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const checked = object(stay, 'stay', ['window', 'metres']);
  const window = object(checked.window, 'stay.window', ['start', 'days']);
  const start = inPlan(plan, window.start, 'stay.window.start', today);
  const days = int(window.days, 'stay.window.days', 1, ALTITUDE_MAX_DAYS);
  const metres = int(checked.metres, 'stay.metres', ALTITUDE_MIN_M, ALTITUDE_MAX_M);
  const record: PlanRecord = { kind: 'altitude', window: { start, days }, metres };
  const end = windowEnd(record.window);
  const records = (plan.adjustments ?? []).filter(
    (r) => !(r.kind === 'altitude' && r.window.start <= end && start <= windowEnd(r.window)),
  );
  return checkedProposal(plan, withRecords(plan, [...records, record]));
}
