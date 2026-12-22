import { activityDone, logFor } from '@openrun/engine';
import type {
  ActivityRecord,
  DistanceUnit,
  IsoDate,
  Plan,
  RaceResult,
  Session,
} from '@openrun/engine';
import { addDays, planRange, sessionsOn } from './dates';
import type { Text } from '@openrun/text';
import { dayEffort, sessionRowText } from './session';

export type SessionState =
  'done' | 'skipped' | 'waiting' | 'missed' | 'past' | 'today' | 'upcoming';

// end: the plan's last day, when the plan that follows takes over within its last week;
// activities: the stored ones, which make a planned activity done
export interface DayContext {
  plan: Plan;
  end?: IsoDate | undefined;
  today: IsoDate;
  pendingIds: readonly string[];
  goalResult?: RaceResult | undefined;
  activities?: readonly ActivityRecord[] | undefined;
}

export const STATE_WORDS: Record<SessionState, string | undefined> = {
  done: 'done',
  skipped: 'skipped',
  waiting: 'recorded',
  missed: 'missed',
  past: undefined,
  today: 'planned',
  upcoming: 'planned',
};

// A word as a line of its own
export const STATE_TITLES: Record<SessionState, string | undefined> = {
  done: 'Done',
  skipped: 'Skipped',
  waiting: 'Recorded',
  missed: 'Missed',
  past: undefined,
  today: 'Planned',
  upcoming: 'Planned',
};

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
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return text.format.date(date, 'dayName');
}

export function dayLabel(
  date: IsoDate,
  sessions: readonly Session[],
  ctx: DayContext,
  unit: DistanceUnit,
  text: Text,
): string {
  const parts =
    sessions.length === 0
      ? [isOutside(date, ctx) ? 'outside this plan' : 'rest']
      : sessions.map((s) => {
          const { name, size } = sessionRowText(s, unit, text);
          const word = STATE_WORDS[sessionState(s, ctx)];
          return [`${name} ${size}`, word].filter(Boolean).join(', ');
        });
  return [text.format.date(date, 'full'), ...parts].join(', ');
}

export function restLine(date: IsoDate, ctx: DayContext): string {
  if (date !== ctx.today) return 'Nothing planned.';
  const hard = sessionsOn(ctx.plan, addDays(date, -1)).some(
    (s) =>
      s.kind === 'race' ||
      s.kind === 'tuneUp' ||
      (s.kind === 'run' && dayEffort(s, ctx.plan.profile) >= 4 && sessionState(s, ctx) === 'done'),
  );
  return hard ? 'Yesterday was hard. Today is when it pays off.' : 'Nothing planned today.';
}
