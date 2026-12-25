import { activityDone, logFor } from '@plansays/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  IsoDate,
  Plan,
  RaceResult,
  Session,
} from '@plansays/engine';
import { addDays, nearDay, planRange, sessionsOn } from './dates';
import type { SessionState, Text } from '@plansays/text';
import { startTimeOf } from '@plansays/training';
import type { StartTimes } from '@plansays/training';
import { sized, startTime } from './format';
import { dayEffort } from './session';

// end: the plan's last day, when the plan that follows takes over within its last week;
// activities: the stored ones, which make a planned activity done; startTimes: of the
// current plan only
export interface DayContext {
  plan: Plan;
  end?: IsoDate | undefined;
  today: IsoDate;
  pendingIds: readonly string[];
  goalResult?: RaceResult | undefined;
  activities?: readonly ActivityRecord[] | undefined;
  startTimes?: StartTimes | undefined;
}

const MIN_SCALE_S = 3600;
const MAX_BAR = 56;
const MIN_BAR = 10;

// Races, tune-ups, strength and planned activities cannot be logged, so they are never missed
export function sessionState(s: Session, ctx: DayContext): SessionState {
  if (s.kind === 'race' && ctx.goalResult !== undefined) return 'done';
  if (s.kind === 'activity' && activityDone(s, ctx.activities ?? [])) return 'done';
  if (s.kind === 'run') {
    const log = logFor(ctx.plan, s.id);
    if (log) return log.status;
    if (ctx.pendingIds.includes(s.id)) return 'waiting';
    if (s.date < ctx.today) return 'missed';
  } else if (s.date < ctx.today) {
    return 'past';
  }
  return s.date === ctx.today ? 'today' : 'upcoming';
}

// The start time to show with a session; none once it is done, recorded or skipped, where a
// planned time would read as the time it happened
export function startTimeText(session: Session, ctx: DayContext, text: Text): string | undefined {
  const time = startTimeOf(ctx, session);
  if (time === undefined) return undefined;
  switch (sessionState(session, ctx)) {
    case 'done':
    case 'skipped':
    case 'waiting':
      return undefined;
    default:
      return startTime(time, text);
  }
}

// What the plan says for today; nothing on another day, once the session is done, recorded or
// skipped, or for an activity, which the runner planned
export function planSays(session: Session, ctx: DayContext, text: Text): string | undefined {
  if (sessionState(session, ctx) !== 'today') return undefined;
  const words = text.plan.session.planSays;
  switch (session.kind) {
    case 'run':
      return words.effort[dayEffort(session, ctx.plan.profile)];
    case 'activity':
      return undefined;
    default:
      return words[session.kind];
  }
}

export function shownRange({ plan, end }: DayContext): { start: IsoDate; end: IsoDate } {
  const range = planRange(plan);
  return { start: range.start, end: end ?? range.end };
}

export function isOutside(date: IsoDate, ctx: DayContext): boolean {
  const { start, end } = shownRange(ctx);
  return date < start || date > end;
}

export function barLook(state: SessionState): 'full' | 'dim' | 'outline' {
  switch (state) {
    case 'upcoming':
      return 'dim';
    case 'skipped':
    case 'missed':
      return 'outline';
    default:
      return 'full';
  }
}

export function sessionSeconds(s: Session): number {
  switch (s.kind) {
    case 'run':
      return s.estimatedDurationS;
    case 'strength':
    case 'activity':
      return s.minutes * 60;
    default:
      return s.targetTimeS;
  }
}

// What the day is about: its race, else its run, else its strength, else a planned activity. A
// week lists a day's run first and its activities last
export const mainSession = (sessions: readonly Session[]): Session | undefined =>
  sessions.find((s) => s.kind === 'race' || s.kind === 'tuneUp') ?? sessions[0];

// The scale is the longest session of the week, but at least an hour
export function barHeight(seconds: number, longest: number): number {
  return Math.max(MIN_BAR, Math.round((seconds / Math.max(longest, MIN_SCALE_S)) * MAX_BAR));
}

export function dayTitle(date: IsoDate, today: IsoDate, text: Text): string {
  const near = nearDay(date, today);
  return near ? text.shared.nearDayTitle[near] : text.shared.weekdayTitle(date);
}

export function dayLabel(
  date: IsoDate,
  sessions: readonly Session[],
  ctx: DayContext,
  unit: DistanceUnit,
  text: Text,
  logged: readonly ActivityRecord[] = [],
): string {
  const day =
    sessions.length > 0
      ? sessions.map((session) => ({
          session,
          state: sessionState(session, ctx),
          startTime: startTimeText(session, ctx, text),
        }))
      : isOutside(date, ctx)
        ? 'outsidePlan'
        : 'rest';
  return text.plan.session.dayLabel(
    date,
    day,
    logged.map((a) => sized(a, unit)),
    unit,
  );
}

export function restLine(date: IsoDate, ctx: DayContext, { plan: { rest } }: Text): string {
  if (date !== ctx.today) return rest.otherDay;
  const hard = sessionsOn(ctx.plan, addDays(date, -1)).some(
    (s) =>
      s.kind === 'race' ||
      s.kind === 'tuneUp' ||
      (s.kind === 'run' && dayEffort(s, ctx.plan.profile) >= 4 && sessionState(s, ctx) === 'done'),
  );
  return hard ? rest.afterHardDay : rest.today;
}
