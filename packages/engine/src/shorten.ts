import { markHomeWeeks } from './acrossweeks.js';
import {
  adjustmentReasons,
  easyTemplateFor,
  isRunWalk,
  rebuiltWeek,
  slotOf,
  toEasy,
  withoutPaceTargets,
} from './adjust.js';
import { seaLevel } from './conditions.js';
import { InvalidRequestError } from './errors.js';
import { getTemplate, sessionPurpose } from './library.js';
import type { Template } from './library.js';
import { isDone } from './log.js';
import { checkedInput, checkedProposal, isoDate } from './operations.js';
import type { Problem } from './problem.js';
import { unitOn } from './records.js';
import { runWalkDurationS } from './runwalk.js';
import { buildRunSession, easyPaceS, easyStepS, mainSetS, sizedByTarget } from './steps.js';
import type { SessionInput } from './steps.js';
import { GOAL_ROUNDING, MIN_EASY_RUN_S, MIN_SIZED_QUALITY_S } from './tables.js';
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

type Action = 'shorten' | 'ease';

const DONE: Record<Action, string> = { shorten: 'shortened', ease: 'eased' };

type Refusal = { readonly message: string; readonly problem: Problem };

// The run and its week, or why the session can't be shortened or eased
function shortenable(
  plan: Plan,
  sessionId: string,
  today: IsoDate,
  waiting: readonly string[],
  action: Action = 'shorten',
): { readonly week: Week; readonly run: RunSession } | Refusal {
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === sessionId));
  const session = week?.sessions.find((s) => s.id === sessionId);
  const refused = (message: string, problem: Problem): Refusal => ({ message, problem });
  const params = { action };
  if (!week || !session) {
    return refused('is not a session of the plan', { code: 'session-not-in-plan' });
  }
  if (session.kind !== 'run') {
    return refused(`only a run can be ${DONE[action]}`, { code: 'only-run', params });
  }
  if (session.templateId === 'time-trial-5k') {
    return refused(`a time trial cannot be ${DONE[action]}`, { code: 'time-trial', params });
  }
  if (session.date < today) return refused('is in the past', { code: 'session-past' });
  if (isDone(plan, sessionId, waiting)) {
    return refused(`a logged session cannot be ${DONE[action]}`, {
      code: 'session-logged',
      params,
    });
  }
  return { week, run: session };
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// The shortest run a shortening may give: the level's minimum, and on a plan by distance the
// shortest easy run of whole goal steps that is at least that long
function minimum(plan: Plan, week: Week): { readonly s: number; readonly m?: number } {
  const minS = MIN_EASY_RUN_S[plan.request.runner.level];
  const { profile } = plan;
  if (!profile.paces) return { s: minS };
  const pace = easyPaceS(profile);
  const metres = (minS / pace) * 1000;
  if (profile.planBy === 'time') return { s: minS, m: Math.round(metres) };
  const step = GOAL_ROUNDING.distanceM[unitOn(plan, week.startDate)];
  const m = Math.ceil(metres / step) * step;
  return { s: Math.round((m / 1000) * pace), m };
}

// The target in its own measure, and as seconds of easy running to size a run by
interface Goal {
  readonly limit: number;
  readonly current: number;
  readonly min: number;
  readonly least: Refusal;
  readonly sizeS: number;
  readonly measure: (run: RunSession) => number;
}

const distanceOf = (run: RunSession): number => {
  if (run.estimatedDistanceM === undefined) throw new Error(`run ${run.id} has no distance`);
  return run.estimatedDistanceM;
};

function goalOf(plan: Plan, week: Week, run: RunSession, target: ShortenTarget): Goal {
  const t = object(target, 'target');
  const least = minimum(plan, week);
  if ('seconds' in t && !('metres' in t)) {
    if (!positive(t.seconds))
      throw new InvalidRequestError('target', 'must be a positive number', {
        code: 'shorten-not-positive',
      });
    const min = least.s;
    const minutes = Math.ceil(min / 60);
    return {
      limit: t.seconds,
      current: run.estimatedDurationS,
      min,
      least: {
        message: `must be at least ${minutes} minutes`,
        problem: { code: 'shorten-min-time', params: { minutes } },
      },
      sizeS: t.seconds,
      measure: (r) => r.estimatedDurationS,
    };
  }
  if ('metres' in t && !('seconds' in t)) {
    if (!positive(t.metres))
      throw new InvalidRequestError('target', 'must be a positive number', {
        code: 'shorten-not-positive',
      });
    if (run.estimatedDistanceM === undefined) {
      throw new InvalidRequestError('target', 'this session has no distance', {
        code: 'shorten-no-distance',
      });
    }
    const min = least.m;
    if (min === undefined) throw new Error(`run ${run.id} has a distance but the plan no paces`);
    // Estimates are whole metres, while a distance in miles is not
    const metres = Math.round(min);
    return {
      limit: Math.round(t.metres),
      current: run.estimatedDistanceM,
      min: metres,
      least: {
        message: `must be at least ${metres} metres`,
        problem: { code: 'shorten-min-distance', params: { metres } },
      },
      sizeS: (t.metres / 1000) * easyPaceS(plan.profile),
      measure: distanceOf,
    };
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

const hasPace = (run: RunSession): boolean =>
  [run.warmup, ...run.blocks.flatMap((b) => b.steps), run.cooldown].some(
    (step) => step?.target.pace !== undefined || step?.target.paceCeiling !== undefined,
  );

// The run with more and more cut from its warm-up and cool-down, while that shortens it
function* edgesCut(input: SessionInput): Generator<RunSession> {
  let lastS = Infinity;
  for (let cut = 0; ; cut++) {
    const candidate = buildRunSession({ ...input, edgeCutSteps: cut });
    if (candidate.estimatedDurationS >= lastS) return;
    lastS = candidate.estimatedDurationS;
    yield candidate;
  }
}

// The first version of the template that fits the goal, or undefined when none does: the main set
// at the highest progress and size, with the warm-up and then the cool-down cut only as needed
function fitted(
  plan: Plan,
  week: Week,
  run: RunSession,
  template: Template,
  goal: Goal,
  reason: Reason,
  keeps: (candidate: RunSession) => boolean = () => true,
): RunSession | undefined {
  const unit = unitOn(plan, week.startDate);
  const halfStepS = easyStepS(plan.profile, unit) / 2;
  // A quality session keeps its shortest main set; below it the run becomes an easy one
  const leastS = template.quality ? MIN_SIZED_QUALITY_S - halfStepS : 0;
  const sizes = sizedByTarget(template) ? Math.ceil((goal.sizeS - leastS) / halfStepS) : 1;
  for (let step = Math.round(1 / PROGRESS_STEP); step >= 0; step--) {
    for (let size = 0; size < sizes; size++) {
      const input: SessionInput = {
        template,
        date: run.date,
        slot: slotOf(run.id),
        targetS: goal.sizeS - size * halfStepS,
        progress: step * PROGRESS_STEP,
        isCutback: week.isCutback,
        profile: plan.profile,
        why: [sessionPurpose(template, unit), ...adjustmentReasons(run.why, reason)],
        unit,
      };
      try {
        for (const candidate of edgesCut(input)) {
          if (!keeps(candidate)) break;
          if (goal.measure(candidate) <= goal.limit) return candidate;
        }
      } catch (e) {
        // The template can't take this length at this progress, e.g. strides that no longer fit
        if (e instanceof InvalidRequestError) break;
        throw e;
      }
    }
  }
  return undefined;
}

// The plan with the session replaced by the changed run
function withRun(plan: Plan, week: Week, sessionId: string, run: RunSession): Proposal {
  const sessions = week.sessions.map((s) => (s.id === sessionId ? run : s));
  const proposed: Plan = {
    ...plan,
    weeks: plan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, 'shortened') : w)),
  };
  return checkedProposal(plan, markHomeWeeks(plan, proposed, 'shortened'));
}

// waiting: ids of sessions done on a treadmill whose speeds are still to be typed; they stay as they
// are, as a logged session does
export function shortenSession(
  plan: Plan,
  sessionId: string,
  target: ShortenTarget,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today, waiting);
  if ('problem' in found) {
    throw new InvalidRequestError('sessionId', found.message, found.problem);
  }
  const { week } = found;
  // Shortened from its sea-level steps; heat or altitude eases it again
  const run = seaLevel(found.run);
  const goal = goalOf(plan, week, run, target);
  if (goal.limit >= goal.current) {
    throw new InvalidRequestError('target', 'must be shorter than the session', {
      code: 'shorten-not-shorter',
    });
  }
  const runWalk = isRunWalk(run);
  if (!runWalk && goal.limit < goal.min) {
    throw new InvalidRequestError('target', goal.least.message, goal.least.problem);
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
    const cut = runWalkShortened(unshortened, goal.limit, shortened(false));
    if (!cut) {
      throw new InvalidRequestError(
        'target',
        'is shorter than the shortest version of this run/walk',
        { code: 'shorten-min-run-walk' },
      );
    }
    short = cut;
  } else {
    // The main set never grows, within the rounding of the estimates
    const mainS = mainSetS(run, plan.profile) + 1;
    const built =
      fitted(
        plan,
        week,
        unshortened,
        getTemplate(run.templateId),
        goal,
        shortened(false),
        (c) => mainSetS(c, plan.profile) <= mainS,
      ) ?? fitted(plan, week, unshortened, easyTemplateFor(plan, run), goal, shortened(true));
    if (!built) throw new Error(`no easy run fits the target of ${run.id}`);
    const moved = run.movedFrom === undefined ? built : { ...built, movedFrom: run.movedFrom };
    short = hasPace(run) ? moved : withoutPaceTargets(moved);
  }

  return withRun(plan, week, sessionId, short);
}

export function shortenLimits(
  plan: Plan,
  sessionId: string,
  today: IsoDate,
  waiting: readonly string[] = [],
): ShortenLimits | undefined {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today, waiting);
  if ('problem' in found) return undefined;
  const { week, run } = found;
  const currentS = run.estimatedDurationS;
  const least = minimum(plan, week);
  const minS = isRunWalk(run) ? runWalkMinS(run) : least.s;
  if (minS >= currentS) return undefined;
  const currentM = run.estimatedDistanceM;
  return currentM === undefined || least.m === undefined
    ? { minS, currentS }
    : { minS, currentS, minM: least.m, currentM };
}

// Whether easeSession would take the run: a run that is not logged, not past, not a time trial
export const isEasable = (plan: Plan, sessionId: string, today: IsoDate): boolean =>
  'run' in shortenable(plan, sessionId, today, []);

// The run as an easy run of the same length, without pace targets when it had none
function eased(plan: Plan, week: Week, run: RunSession): RunSession {
  const reason: Reason = { code: 'EASED_FOR_ACTIVITY', params: { week: week.index } };
  const easy = toEasy(plan, run, run.estimatedDurationS, reason);
  return hasPace(run) ? easy : withoutPaceTargets(easy);
}

const efforts = (run: RunSession): number[] =>
  [run.warmup, ...run.blocks.flatMap((b) => b.steps), run.cooldown].flatMap((step) =>
    step ? [step.target.effort] : [],
  );

// Whether easing the run would change it: not when it already is that easy run
export function canEase(plan: Plan, sessionId: string, today: IsoDate): boolean {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today, [], 'ease');
  if ('problem' in found) return false;
  const run = seaLevel(found.run);
  const easy = eased(plan, found.week, run);
  return easy.templateId !== run.templateId || efforts(easy).join() !== efforts(run).join();
}

// The run keeps its length and becomes an easy run. waiting: as in shortenSession
export function easeSession(
  plan: Plan,
  sessionId: string,
  today: IsoDate,
  waiting: readonly string[] = [],
): Proposal {
  checkedInput(plan);
  isoDate(today, 'today');
  const found = shortenable(plan, sessionId, today, waiting, 'ease');
  if ('problem' in found) {
    throw new InvalidRequestError('sessionId', found.message, found.problem);
  }
  const { week } = found;
  return withRun(plan, week, sessionId, eased(plan, week, seaLevel(found.run)));
}
