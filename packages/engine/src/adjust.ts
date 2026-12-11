import { InvalidRequestError } from './errors.js';
import { sortSessions, weekTotals } from './generate.js';
import { getTemplate } from './library.js';
import { weekOfReason } from './reasons.js';
import { buildRunSession } from './steps.js';
import { strengthSession } from './strength.js';
import { MIN_EASY_RUN_S } from './tables.js';
import type {
  Adjustment,
  Plan,
  Reason,
  RunSession,
  Session,
  Step,
  StrengthSession,
  Week,
} from './types.js';

export const isHard = (s: RunSession): boolean => s.quality;
export const isLongRun = (s: RunSession): boolean => getTemplate(s.templateId).role === 'long';
export const isRunWalk = (s: RunSession): boolean => s.templateId === 'run-walk';

const STRENGTH_ORDER: readonly Adjustment[] = ['return', 'easing', 'away'];

function slotOf(id: string): number {
  const slot = Number(id.slice(id.lastIndexOf('-') + 1));
  if (!Number.isInteger(slot)) throw new InvalidRequestError('id', `Bad session id "${id}"`);
  return slot;
}

const ADJUSTMENT_CODES: ReadonlySet<Reason['code']> = new Set(['AWAY_EASY', 'EASING', 'RETURN']);

const sameReason = (a: Reason, b: Reason): boolean =>
  a.code === b.code && weekOfReason(a) === weekOfReason(b);

export function toEasy(plan: Plan, s: RunSession, targetS: number, reason: Reason): RunSession {
  const week = plan.weeks.find((w) => w.sessions.some((x) => x.id === s.id));
  if (!week) throw new InvalidRequestError('id', `No session ${s.id} in the plan`);
  const template = getTemplate(
    isLongRun(s) ? 'long-easy' : plan.request.kind === 'recovery' ? 'recovery-run' : 'easy',
  );
  const purpose: Reason = {
    code: 'SESSION_PURPOSE',
    params: { templateId: template.id, purpose: template.purpose },
  };
  const earlier = s.why.filter((r) => ADJUSTMENT_CODES.has(r.code));
  const eased = buildRunSession({
    template,
    date: s.date,
    slot: slotOf(s.id),
    targetS: Math.max(targetS, MIN_EASY_RUN_S[plan.request.runner.level]),
    progress: 0,
    isCutback: week.isCutback,
    profile: plan.profile,
    why: [purpose, ...earlier, ...(earlier.some((r) => sameReason(r, reason)) ? [] : [reason])],
  });
  return s.movedFrom === undefined ? eased : { ...eased, movedFrom: s.movedFrom };
}

const withoutPace = ({ target, ...step }: Step): Step => ({
  ...step,
  target: { effort: target.effort, ...(target.hrZone && { hrZone: target.hrZone }) },
});

export function withoutPaceTargets(s: RunSession): RunSession {
  const { warmup, cooldown } = s;
  return {
    ...s,
    ...(warmup && { warmup: withoutPace(warmup) }),
    ...(cooldown && { cooldown: withoutPace(cooldown) }),
    blocks: s.blocks.map((b) => ({ ...b, steps: b.steps.map(withoutPace) })),
  };
}

export function easedStrength(s: StrengthSession, reason: Reason): StrengthSession {
  const eased =
    s.type === 'lower' || s.type === 'full'
      ? strengthSession(s.date, 'core', 'light', [reason])
      : strengthSession(s.date, s.type, 'light', [reason]);
  return s.movedFrom === undefined ? eased : { ...eased, movedFrom: s.movedFrom };
}

export function rebuiltWeek(
  w: Week,
  sessions: Session[],
  adjustment: Adjustment | undefined,
): Week {
  const strongest = [w.adjustment, adjustment]
    .filter((a): a is Adjustment => a !== undefined)
    .sort((a, b) => STRENGTH_ORDER.indexOf(b) - STRENGTH_ORDER.indexOf(a))[0];
  const sorted = sortSessions(sessions);
  return {
    index: w.index,
    startDate: w.startDate,
    phase: w.phase,
    isCutback: w.isCutback,
    ...(strongest && { adjustment: strongest }),
    ...weekTotals(sorted),
    sessions: sorted,
  };
}
