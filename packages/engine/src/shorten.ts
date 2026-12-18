import {
  adjustmentReasons,
  isRunWalk,
  rebuiltWeek,
  slotOf,
  toEasy,
  withoutPaceTargets,
} from './adjust.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate, sessionPurpose } from './library.js';
import { logFor } from './log.js';
import { checkedInput, checkedProposal, isoDate } from './operations.js';
import { unitOn } from './records.js';
import { runWalkDurationS } from './runwalk.js';
import { buildRunSession, easyStepS } from './steps.js';
import { MIN_EASY_RUN_S } from './tables.js';
import type {
  IsoDate,
  Plan,
  Proposal,
  Reason,
  RunSession,
  ShortenLimits,
  ShortenTarget,
  Week,
} from './types.js';
import { object } from './validate.js';

const PROGRESS_STEP = 0.05;

// The run and its week, or why the session can't be shortened
function shortenable(
  plan: Plan,
  sessionId: string,
  today: IsoDate,
): { readonly week: Week; readonly run: RunSession } | string {
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === sessionId));
  const session = week?.sessions.find((s) => s.id === sessionId);
  if (!week || !session) return 'is not a session of the plan';
  if (session.kind !== 'run') return 'only a run can be shortened';
  if (session.templateId === 'time-trial-5k') return 'a time trial cannot be shortened';
  if (session.date < today) return 'is in the past';
  if (logFor(plan, sessionId)) return 'a logged session cannot be shortened';
  return { week, run: session };
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function targetSeconds(run: RunSession, target: ShortenTarget): number {
  const t = object(target, 'target');
  if ('seconds' in t && !('metres' in t)) {
    if (!positive(t.seconds)) throw new InvalidRequestError('target', 'must be a positive number');
    return t.seconds;
  }
  if ('metres' in t && !('seconds' in t)) {
    if (!positive(t.metres)) throw new InvalidRequestError('target', 'must be a positive number');
    if (run.estimatedDistanceM === undefined) {
      throw new InvalidRequestError('target', 'this session has no distance');
    }
    return Math.round((t.metres * run.estimatedDurationS) / run.estimatedDistanceM);
  }
  throw new InvalidRequestError('target', 'must give either seconds or metres');
}

// The run/walk session with the main block cut to `repeat` repeats
const withRepeats = (run: RunSession, repeat: number): RunSession => {
  const [main, ...rest] = run.blocks;
  if (!main) throw new Error(`run/walk session ${run.id} has no blocks`);
  const cut = { ...run, blocks: [{ ...main, repeat }, ...rest] };
  return { ...cut, estimatedDurationS: runWalkDurationS(cut) };
};

const runWalkMinS = (run: RunSession): number => withRepeats(run, 1).estimatedDurationS;

// The most repeats that fit the target, or undefined when even one doesn't
function runWalkShortened(
  run: RunSession,
  targetS: number,
  reason: Reason,
): RunSession | undefined {
  for (let repeat = (run.blocks[0]?.repeat ?? 1) - 1; repeat >= 1; repeat--) {
    const candidate = withRepeats(run, repeat);
    if (candidate.estimatedDurationS <= targetS) {
      return { ...candidate, why: [...run.why, reason] };
    }
  }
  return undefined;
}

const minSeconds = (plan: Plan): number => MIN_EASY_RUN_S[plan.request.runner.level];

const hasPace = (run: RunSession): boolean =>
  [run.warmup, ...run.blocks.flatMap((b) => b.steps), run.cooldown].some(
    (step) => step?.target.pace !== undefined || step?.target.paceCeiling !== undefined,
  );

// The same template at the highest progress that fits the target, or undefined when none fits
function sameKind(
  plan: Plan,
  week: Week,
  run: RunSession,
  targetS: number,
  reason: Reason,
): RunSession | undefined {
  const template = getTemplate(run.templateId);
  const unit = unitOn(plan, week.startDate);
  const why = [sessionPurpose(template, unit), ...adjustmentReasons(run.why, reason)];
  const limitS = targetS + easyStepS(plan.profile, unit) / 2;
  for (let step = Math.round(1 / PROGRESS_STEP); step >= 0; step--) {
    let candidate: RunSession;
    try {
      candidate = buildRunSession({
        template,
        date: run.date,
        slot: slotOf(run.id),
        targetS,
        progress: step * PROGRESS_STEP,
        isCutback: week.isCutback,
        profile: plan.profile,
        why,
        unit,
      });
    } catch (e) {
      // The template can't take this length at this progress, e.g. strides that no longer fit
      if (e instanceof InvalidRequestError) continue;
      throw e;
    }
    if (
      candidate.estimatedDurationS <= limitS &&
      candidate.estimatedDurationS < run.estimatedDurationS
    ) {
      return candidate;
    }
  }
  return undefined;
}

export function shortenSession(
  plan: Plan,
  sessionId: string,
  target: ShortenTarget,
  today: IsoDate,
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today);
  if (typeof found === 'string') throw new InvalidRequestError('sessionId', found);
  const { week, run } = found;
  const targetS = targetSeconds(run, target);
  if (targetS >= run.estimatedDurationS) {
    throw new InvalidRequestError('target', 'must be shorter than the session');
  }
  const runWalk = isRunWalk(run);
  const minS = minSeconds(plan);
  if (!runWalk && targetS < minS) {
    throw new InvalidRequestError('target', `must be at least ${minS / 60} minutes`);
  }

  // One SHORTENED reason per run; a run that lost its main set keeps saying so
  const earlier = run.why.find((r) => r.code === 'SHORTENED');
  const unshortened = { ...run, why: run.why.filter((r) => r.code !== 'SHORTENED') };
  const shortened = (easy: boolean): Reason => ({
    code: 'SHORTENED',
    params: { week: week.index, easy: easy || earlier?.params.easy === true },
  });
  let short: RunSession;
  if (runWalk) {
    const cut = runWalkShortened(unshortened, targetS, shortened(false));
    if (!cut) {
      throw new InvalidRequestError(
        'target',
        'is shorter than the shortest version of this run/walk',
      );
    }
    short = cut;
  } else {
    const built =
      sameKind(plan, week, unshortened, targetS, shortened(false)) ??
      toEasy(plan, unshortened, targetS, shortened(true));
    const moved = run.movedFrom === undefined ? built : { ...built, movedFrom: run.movedFrom };
    short = hasPace(run) ? moved : withoutPaceTargets(moved);
  }

  const sessions = week.sessions.map((s) => (s.id === sessionId ? short : s));
  const proposed: Plan = {
    ...plan,
    weeks: plan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, 'shortened') : w)),
  };
  return checkedProposal(plan, proposed);
}

export function shortenLimits(
  plan: Plan,
  sessionId: string,
  today: IsoDate,
): ShortenLimits | undefined {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today);
  if (typeof found === 'string') return undefined;
  const { run } = found;
  const currentS = run.estimatedDurationS;
  const minS = isRunWalk(run) ? runWalkMinS(run) : minSeconds(plan);
  if (minS >= currentS) return undefined;
  const currentM = run.estimatedDistanceM;
  return currentM === undefined
    ? { minS, currentS }
    : { minS, currentS, minM: Math.round((minS * currentM) / currentS), currentM };
}
