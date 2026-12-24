import { easeOff, rebuiltWeek } from './adjust.js';
import { checkPlan } from './checks.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { moveSession } from './operations.js';
import { unitOn } from './records.js';
import { runWalkDurationS } from './runwalk.js';
import { addTuneUp } from './tuneup.js';
import { easeSession, shortenLimits, shortenSession } from './shorten.js';
import { easyPaceS, easyStepS } from './steps.js';
import { GOAL_ROUNDING, MIN_EASY_RUN_S } from './tables.js';
import type { IsoDate, Plan, PlanRequest, RunSession, ShortenTarget, Step, Week } from './types.js';
import { MILE_M } from './units.js';

const distancePlan = generatePlan(benchmarkRequest());
const timePlan = generatePlan(RUNNERS.firstMarathonInjury as PlanRequest);
const marathonPlan = generatePlan(RUNNERS.marathon315 as PlanRequest);
const today = '2026-11-23';
const runWalkPlan = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
const runWalkDay = runWalkPlan.request.startDate;
const milePlan = generatePlan({ ...benchmarkRequest(), unit: 'mi' });
// 3500 m at easy pace: the shortest km easy run of at least 20 minutes, level 4's minimum
const distanceMinS = Math.round(3.5 * easyPaceS(distancePlan.profile));
const benchmark = benchmarkRequest();
// Level 2 plans by time and still has quality sessions
const timeQualityPlan = generatePlan({ ...benchmark, runner: { ...benchmark.runner, level: 2 } });

const runsOf = (plan: Plan): RunSession[] =>
  plan.weeks.flatMap((w) => w.sessions.filter((s): s is RunSession => s.kind === 'run'));
const weekOf = (plan: Plan, id: string): Week => {
  const week = plan.weeks.find((w) => w.sessions.some((s) => s.id === id));
  if (!week) throw new Error(`no week holds ${id}`);
  return week;
};
const runOf = (plan: Plan, id: string): RunSession => {
  const run = runsOf(plan).find((s) => s.id === id);
  if (!run) throw new Error(`no run ${id}`);
  return run;
};
const first = (plan: Plan, templateId: string, from: IsoDate = plan.request.startDate) => {
  const run = runsOf(plan).find((s) => s.templateId === templateId && s.date >= from);
  if (!run) throw new Error(`no ${templateId} from ${from}`);
  return run;
};
// The plan with one run's distance left out, as a plan without paces has none
const withoutDistance = (plan: Plan, id: string): Plan => {
  const week = weekOf(plan, id);
  const sessions = week.sessions.map((s) => {
    if (s.id !== id || s.kind !== 'run') return s;
    const run = { ...s };
    delete (run as { estimatedDistanceM?: number }).estimatedDistanceM;
    return run;
  });
  return {
    ...plan,
    weeks: plan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, undefined) : w)),
  };
};

const shortened = (plan: Plan, id: string, target: ShortenTarget, day: IsoDate): RunSession =>
  runOf(shortenSession(plan, id, target, day).proposed, id);
const metres = (step: Step | undefined): number =>
  step?.goal.type === 'distance' ? step.goal.metres : Number.NaN;
const seconds = (step: Step | undefined): number =>
  step?.goal.type === 'time' ? step.goal.seconds : Number.NaN;
// The length of a km-planned quality run with its warm-up and cool-down cut to 1500 m and 500 m
const atFloorsS = (plan: Plan, run: RunSession): number => {
  const cutM = metres(run.warmup) + metres(run.cooldown) - (1500 + 500);
  return Math.floor(run.estimatedDurationS - (cutM / 1000) * easyPaceS(plan.profile));
};
// Targets from the shortest allowed up to just below the session, a few seconds apart
const targetsBelow = (plan: Plan, run: RunSession): number[] => {
  const minS = shortenLimits(plan, run.id, run.date)?.minS ?? Number.NaN;
  const span = run.estimatedDurationS - minS;
  return Array.from({ length: 12 }, (_, i) => Math.round(minS + (span * i) / 12) + (i % 7));
};

const rejects = (field: string, call: () => unknown) => {
  expect(call).toThrow(InvalidRequestError);
  try {
    call();
  } catch (e) {
    expect((e as InvalidRequestError).field).toBe(field);
  }
};

describe('shortenSession', () => {
  it('is tested on a time-planned plan', () => {
    expect(timePlan.profile.planBy).toBe('time');
    expect(distancePlan.profile.planBy).toBe('distance');
  });

  it.each([
    ['distance', distancePlan, today],
    ['time', timePlan, timePlan.request.startDate],
  ])('shortens an easy run to about the target length (%s plan)', (_, plan, day) => {
    const easy = first(plan, 'easy');
    const target = easy.estimatedDurationS - 600;
    const { proposed } = shortenSession(plan, easy.id, { seconds: target }, day);
    const before = weekOf(plan, easy.id);
    const after = weekOf(proposed, easy.id);
    const short = runOf(proposed, easy.id);
    const step = easyStepS(plan.profile, unitOn(plan, before.startDate));

    expect(short.templateId).toBe(easy.templateId);
    expect(short.estimatedDurationS).toBeLessThanOrEqual(target);
    expect(target - short.estimatedDurationS).toBeLessThanOrEqual(step);
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: before.index, easy: false },
    });
    expect(after.adjustment).toBe('shortened');
    expect(before.plannedDurationS - after.plannedDurationS).toBeGreaterThanOrEqual(600);
    expect(before.plannedDurationS - after.plannedDurationS - 600).toBeLessThanOrEqual(step);
    expect(() => checkPlan(proposed)).not.toThrow();
    proposed.weeks.forEach((w, i) => {
      if (w.index !== before.index) expect(w).toEqual(plan.weeks[i]);
    });
  });

  it("keeps a long run's template", () => {
    const long = first(distancePlan, 'long-fast-finish');
    const { proposed } = shortenSession(
      distancePlan,
      long.id,
      { seconds: long.estimatedDurationS - 900 },
      today,
    );
    expect(runOf(proposed, long.id).templateId).toBe('long-fast-finish');
  });

  it('takes a target in metres on a distance-planned plan', () => {
    const easy = first(distancePlan, 'easy');
    const targetM = (easy.estimatedDistanceM ?? 0) - 2000;
    const { proposed } = shortenSession(distancePlan, easy.id, { metres: targetM }, today);
    const short = runOf(proposed, easy.id);
    expect(short.estimatedDistanceM).toBeLessThanOrEqual(targetM);
    expect(targetM - (short.estimatedDistanceM ?? 0)).toBeLessThan(GOAL_ROUNDING.distanceM.km);
  });

  it("relaxes next week's growth check", () => {
    const loaded = distancePlan.weeks.find(
      (w) => w.phase === 'build' && !w.isCutback && w.index > 4,
    );
    if (!loaded) throw new Error('no loaded build week');
    const long = loaded.sessions.find(
      (s): s is RunSession => s.kind === 'run' && s.templateId.startsWith('long'),
    );
    if (!long) throw new Error('no long run');
    const { proposed } = shortenSession(
      distancePlan,
      long.id,
      { seconds: Math.round(long.estimatedDurationS / 2) },
      today,
    );
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('turns a hard run too short for its main set into an easy run', () => {
    const hard = first(distancePlan, 'tempo-continuous');
    const { proposed } = shortenSession(distancePlan, hard.id, { seconds: distanceMinS }, today);
    const short = runOf(proposed, hard.id);
    expect(short.templateId).toBe('easy');
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: weekOf(distancePlan, hard.id).index, easy: true },
    });
  });

  it('explains a second shortening that drops the main set', () => {
    const hard = first(distancePlan, 'tempo-continuous');
    const week = weekOf(distancePlan, hard.id).index;
    const once = shortenSession(
      distancePlan,
      hard.id,
      { seconds: hard.estimatedDurationS - 300 },
      today,
    ).proposed;
    expect(runOf(once, hard.id).templateId).toBe('tempo-continuous');
    const twice = shortenSession(once, hard.id, { seconds: distanceMinS }, today).proposed;
    const short = runOf(twice, hard.id);
    expect(short.templateId).toBe('easy');
    expect(short.why.filter((r) => r.code === 'SHORTENED')).toEqual([
      { code: 'SHORTENED', params: { week, easy: true } },
    ]);
  });

  it('turns a progression run too short for its main set into an easy run', () => {
    const run = first(marathonPlan, 'progression');
    const shortened = (minutes: number) =>
      runOf(
        shortenSession(marathonPlan, run.id, { seconds: minutes * 60 }, today).proposed,
        run.id,
      );
    expect(shortened(50).templateId).toBe('progression');
    expect(shortened(25)).toMatchObject({ templateId: 'easy', quality: false });
  });

  it('still explains an easy run that was too short for its main set when shortened again', () => {
    const hard = first(distancePlan, 'tempo-continuous');
    const week = weekOf(distancePlan, hard.id).index;
    const once = shortenSession(
      distancePlan,
      hard.id,
      { seconds: MIN_EASY_RUN_S[4] + 600 },
      today,
    ).proposed;
    const eased = runOf(once, hard.id);
    expect(eased.templateId).toBe('easy');
    const twice = shortenSession(
      once,
      hard.id,
      { seconds: eased.estimatedDurationS - 300 },
      today,
    ).proposed;
    expect(runOf(twice, hard.id).why.filter((r) => r.code === 'SHORTENED')).toEqual([
      { code: 'SHORTENED', params: { week, easy: true } },
    ]);
  });

  it('keeps an eased run free of pace targets', () => {
    const long = first(distancePlan, 'long-easy', '2026-12-07');
    const eased = easeOff(distancePlan, { start: long.date, days: 3 }, today).proposed;
    const easedRun = runOf(eased, long.id);
    const { proposed } = shortenSession(
      eased,
      long.id,
      { seconds: easedRun.estimatedDurationS - 600 },
      today,
    );
    const short = runOf(proposed, long.id);
    const steps = [
      ...(short.warmup ? [short.warmup] : []),
      ...short.blocks.flatMap((b) => b.steps),
      ...(short.cooldown ? [short.cooldown] : []),
    ];
    expect(steps.some((s) => s.target.pace || s.target.paceCeiling)).toBe(false);
    const week = weekOf(eased, long.id).index;
    expect(short.why).toContainEqual({ code: 'EASING', params: { week } });
    expect(short.why).toContainEqual({ code: 'SHORTENED', params: { week, easy: false } });
  });

  it('keeps movedFrom', () => {
    const easy = first(distancePlan, 'easy');
    const moved = moveSession(distancePlan, easy.id, '2026-11-25').proposed;
    const run = runsOf(moved).find((s) => s.movedFrom === easy.date);
    if (!run) throw new Error('no moved run');
    const { proposed } = shortenSession(
      moved,
      run.id,
      { seconds: easy.estimatedDurationS - 600 },
      today,
    );
    expect(runOf(proposed, run.id).movedFrom).toBe(easy.date);
  });

  it('shortens intervals by dropping reps once the warm-up and cool-down are at their floors', () => {
    const hard = first(distancePlan, 'intervals-800');
    const target = atFloorsS(distancePlan, hard) - 1;
    const short = shortened(distancePlan, hard.id, { seconds: target }, today);
    expect(short.templateId).toBe('intervals-800');
    expect(short.estimatedDurationS).toBeLessThanOrEqual(target);
    expect(short.blocks[0]?.repeat).toBeLessThan(hard.blocks[0]?.repeat ?? 0);
    expect(short.warmup).toBeDefined();
    expect(short.cooldown).toBeDefined();
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: weekOf(distancePlan, hard.id).index, easy: false },
    });
  });

  it('shortens a continuous tempo', () => {
    const hard = first(distancePlan, 'tempo-continuous');
    const mainSeconds = (run: RunSession): number => {
      const goal = run.blocks[0]?.steps[0]?.goal;
      return goal?.type === 'time' ? goal.seconds : 0;
    };
    const { proposed } = shortenSession(
      distancePlan,
      hard.id,
      { seconds: hard.estimatedDurationS - 300 },
      today,
    );
    const short = runOf(proposed, hard.id);
    expect(short.templateId).toBe('tempo-continuous');
    expect(short.estimatedDurationS).toBeLessThanOrEqual(hard.estimatedDurationS - 300);
    expect(mainSeconds(short)).toBeLessThanOrEqual(mainSeconds(hard));
  });

  it('turns a quality session easy below its smallest form', () => {
    const hard = first(distancePlan, 'intervals-800');
    const { proposed } = shortenSession(distancePlan, hard.id, { seconds: distanceMinS }, today);
    const short = runOf(proposed, hard.id);
    expect(short.templateId).toBe('easy');
    expect(short.quality).toBe(false);
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: weekOf(distancePlan, hard.id).index, easy: true },
    });
  });

  it('turns a pyramid easy below its warm-up and cool-down floors', () => {
    const pyramid = first(marathonPlan, 'pyramid');
    const smallestS = atFloorsS(marathonPlan, pyramid);
    const short = shortened(
      marathonPlan,
      pyramid.id,
      { seconds: smallestS - 1 },
      marathonPlan.request.startDate,
    );
    expect(short.templateId).toBe('easy');
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: weekOf(marathonPlan, pyramid.id).index, easy: true },
    });
  });

  describe('a quality session', () => {
    // The benchmark tempo: warm-up 2200 m, 26 min at threshold, cool-down 1000 m
    const tempo = first(distancePlan, 'tempo-continuous');
    const easyPace = easyPaceS(distancePlan.profile);
    // 20 minutes at threshold, the smallest tempo, with a 1500 m warm-up and a 500 m cool-down
    const smallestS = Math.round(1200 + ((1500 + 500) / 1000) * easyPace);

    it('is the benchmark tempo', () => {
      expect(metres(tempo.warmup)).toBe(2200);
      expect(seconds(tempo.blocks[0]?.steps[0])).toBe(1560);
      expect(metres(tempo.cooldown)).toBe(1000);
    });

    it('cuts the warm-up before the main set', () => {
      const target = tempo.estimatedDurationS - 100;
      const short = shortened(distancePlan, tempo.id, { seconds: target }, today);
      expect(short.templateId).toBe('tempo-continuous');
      expect(seconds(short.blocks[0]?.steps[0])).toBe(1560);
      expect(metres(short.warmup)).toBeLessThan(2200);
      expect(metres(short.cooldown)).toBe(1000);
      expect(short.estimatedDurationS).toBeLessThanOrEqual(target);
    });

    it('keeps a tempo with a cut warm-up well below its length', () => {
      const short = shortened(distancePlan, tempo.id, { seconds: 2237 }, today);
      expect(short.templateId).toBe('tempo-continuous');
      expect(metres(short.warmup)).toBeLessThan(2200);
      expect(short.estimatedDurationS).toBeLessThanOrEqual(2237);
    });

    it('turns easy only below the floors and the smallest main set', () => {
      const smallest = shortened(distancePlan, tempo.id, { seconds: smallestS }, today);
      expect(smallest.templateId).toBe('tempo-continuous');
      expect(metres(smallest.warmup)).toBe(1500);
      expect(seconds(smallest.blocks[0]?.steps[0])).toBe(1200);
      expect(metres(smallest.cooldown)).toBe(500);
      expect(smallest.estimatedDurationS).toBeLessThanOrEqual(smallestS);
      const eased = shortened(distancePlan, tempo.id, { seconds: smallestS - 1 }, today);
      expect(eased.templateId).toBe('easy');
    });

    it.each([
      ['km', distancePlan, today, 'tempo-continuous', 1500, 500],
      ['km', distancePlan, today, 'intervals-800', 1500, 500],
      ['mi', milePlan, today, 'tempo-continuous', MILE_M, MILE_M / 2],
      ['time', timeQualityPlan, today, 'tempo-continuous', 600, 300],
    ] as const)(
      'never cuts the warm-up or cool-down below its floor (%s, %s)',
      (_, plan, day, templateId, warmFloor, coolFloor) => {
        const run = first(plan, templateId, day);
        const amount = plan.profile.planBy === 'time' ? seconds : metres;
        for (const target of targetsBelow(plan, run)) {
          const short = shortened(plan, run.id, { seconds: target }, day);
          if (short.templateId !== templateId) continue;
          expect(amount(short.warmup)).toBeGreaterThanOrEqual(warmFloor - 1e-6);
          expect(amount(short.cooldown)).toBeGreaterThanOrEqual(coolFloor - 1e-6);
          expect(amount(short.warmup)).toBeLessThanOrEqual(amount(run.warmup) + 1e-6);
        }
      },
    );

    it('takes a metre target and keeps its template', () => {
      const hard = first(distancePlan, 'intervals-800');
      const targetM = (hard.estimatedDistanceM ?? 0) - 500;
      const short = shortened(distancePlan, hard.id, { metres: targetM }, today);
      expect(short.templateId).toBe('intervals-800');
      expect(short.estimatedDistanceM).toBeLessThanOrEqual(targetM);
      expect(short.estimatedDistanceM).toBeGreaterThan(targetM - GOAL_ROUNDING.distanceM.km);
    });

    it('takes a metre target and turns easy near the typed distance', () => {
      const hard = first(distancePlan, 'intervals-800');
      const short = shortened(distancePlan, hard.id, { metres: 5267 }, today);
      expect(short.templateId).toBe('easy');
      expect(short.estimatedDistanceM).toBeLessThanOrEqual(5267);
      expect(short.estimatedDistanceM).toBeGreaterThan(5267 - GOAL_ROUNDING.distanceM.km);
    });
  });

  it.each([
    ['easy', distancePlan, today],
    ['easy', timePlan, timePlan.request.startDate],
    ['easy-strides', marathonPlan, marathonPlan.request.startDate],
    ['long-easy', distancePlan, today],
    ['long-fast-finish', distancePlan, today],
    ['tempo-continuous', distancePlan, today],
    ['tempo-continuous', timeQualityPlan, today],
    ['hill-repeats', timeQualityPlan, today],
    ['intervals-800', distancePlan, today],
    ['pyramid', marathonPlan, marathonPlan.request.startDate],
    ['run-walk', runWalkPlan, runWalkDay],
  ] as const)('is never longer than the target (%s)', (templateId, plan, day) => {
    const run = first(plan, templateId, day);
    for (const target of targetsBelow(plan, run)) {
      const short = shortened(plan, run.id, { seconds: target }, day);
      expect(short.estimatedDurationS).toBeLessThanOrEqual(target);
    }
    if (run.estimatedDistanceM === undefined) return;
    const minM = shortenLimits(plan, run.id, day)?.minM ?? Number.NaN;
    for (const target of [minM, Math.round((minM + run.estimatedDistanceM) / 2)]) {
      const short = shortened(plan, run.id, { metres: target }, day);
      expect(short.estimatedDistanceM).toBeLessThanOrEqual(target);
    }
  });

  describe('a run/walk session', () => {
    const twoRepeats = runsOf(runWalkPlan).filter(
      (s) => s.templateId === 'run-walk' && (s.blocks[0]?.repeat ?? 0) >= 2,
    );
    const session = twoRepeats[0];
    if (!session) throw new Error('no run/walk session with two repeats');
    const withRepeats = (run: RunSession, repeat: number): RunSession => {
      const cut = {
        ...run,
        blocks: [
          { ...(run.blocks[0] as RunSession['blocks'][number]), repeat },
          ...run.blocks.slice(1),
        ],
      };
      return { ...cut, estimatedDurationS: runWalkDurationS(cut) };
    };
    const oneRepeatOf = (run: RunSession): RunSession => withRepeats(run, 1);
    // The run/walk plan with one session replaced
    const planWith = (run: RunSession): Plan => {
      const week = weekOf(runWalkPlan, run.id);
      const sessions = week.sessions.map((s) => (s.id === run.id ? run : s));
      return {
        ...runWalkPlan,
        weeks: runWalkPlan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, undefined) : w)),
      };
    };
    const oneRepeatS = oneRepeatOf(session).estimatedDurationS;

    it('shortens by repeats', () => {
      const target = session.estimatedDurationS - 100;
      const { proposed } = shortenSession(runWalkPlan, session.id, { seconds: target }, runWalkDay);
      const short = runOf(proposed, session.id);
      expect(short.templateId).toBe('run-walk');
      expect(short.blocks[0]?.repeat).toBeLessThan(session.blocks[0]?.repeat ?? 0);
      expect(short.warmup).toEqual(session.warmup);
      expect(short.cooldown).toEqual(session.cooldown);
      expect(short.estimatedDurationS).toBe(runWalkDurationS(short));
      expect(short.estimatedDurationS).toBeLessThanOrEqual(target);
      expect(short.why).toContainEqual({
        code: 'SHORTENED',
        params: { week: weekOf(runWalkPlan, session.id).index, easy: false },
      });
      expect(() => checkPlan(proposed)).not.toThrow();
    });

    it('keeps the final run of a row with one', () => {
      // A row with a final run has one repeat; with two it can be cut back to one
      const tail = runsOf(runWalkPlan).find(
        (s) => s.templateId === 'run-walk' && s.blocks.length > 1,
      );
      if (!tail) throw new Error('no run/walk session with a final run');
      const twice = withRepeats(tail, 2);
      const short = shortened(
        planWith(twice),
        tail.id,
        { seconds: twice.estimatedDurationS - 1 },
        runWalkDay,
      );
      expect(short.blocks[0]?.repeat).toBe(1);
      expect(short.blocks.slice(1)).toEqual(tail.blocks.slice(1));
      expect(short.estimatedDurationS).toBe(tail.estimatedDurationS);
    });

    it('rejects a target below one repeat', () => {
      rejects('target', () =>
        shortenSession(runWalkPlan, session.id, { seconds: oneRepeatS - 1 }, runWalkDay),
      );
    });

    it('gives the length of one repeat as the shortest', () => {
      expect(shortenLimits(runWalkPlan, session.id, runWalkDay)).toEqual({
        minS: oneRepeatS,
        currentS: session.estimatedDurationS,
      });
    });

    it('has no limits at one repeat', () => {
      expect(shortenLimits(planWith(oneRepeatOf(session)), session.id, runWalkDay)).toBeUndefined();
    });
  });

  describe('rejects', () => {
    const easy = first(distancePlan, 'easy');
    const shorten = (target: ShortenTarget, plan: Plan = distancePlan, id = easy.id, day = today) =>
      shortenSession(plan, id, target, day);

    it('a target that is not shorter than the session', () => {
      rejects('target', () => shorten({ seconds: easy.estimatedDurationS }));
    });

    it('a target below the shortest easy run', () => {
      rejects('target', () => shorten({ seconds: MIN_EASY_RUN_S[4] - 60 }));
    });

    it('a target that is not a positive number', () => {
      rejects('target', () => shorten({ seconds: Number.NaN }));
      rejects('target', () => shorten({ seconds: -600 }));
      rejects('target', () => shorten({ metres: Number.NaN }));
      rejects('target', () => shorten({ metres: -1000 }));
    });

    it('a target with both seconds and metres', () => {
      rejects('target', () => shorten({ seconds: 1800, metres: 5000 } as ShortenTarget));
    });

    it('metres for a session without a distance', () => {
      rejects('target', () => shorten({ metres: 3000 }, withoutDistance(distancePlan, easy.id)));
    });

    it('a race, a strength session and an unknown id', () => {
      const sessions = distancePlan.weeks.flatMap((w) => w.sessions);
      const race = sessions.find((s) => s.kind === 'race');
      const strength = sessions.find((s) => s.kind === 'strength');
      if (!race || !strength) throw new Error('fixture plan has no race or strength');
      rejects('sessionId', () => shorten({ seconds: 600 }, distancePlan, race.id));
      rejects('sessionId', () => shorten({ seconds: 600 }, distancePlan, strength.id));
      rejects('sessionId', () => shorten({ seconds: 600 }, distancePlan, 'no-such-session'));
    });

    it('a tune-up race', () => {
      const tuned = addTuneUp(
        distancePlan,
        { date: '2026-12-26', distanceM: 5000, name: 'Parkrun' },
        today,
      ).proposed;
      const race = tuned.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'tuneUp');
      if (!race) throw new Error('no tune-up');
      rejects('sessionId', () => shorten({ seconds: 600 }, tuned, race.id));
    });

    it('a time trial', () => {
      const trial = first(distancePlan, 'time-trial-5k');
      rejects('sessionId', () => shorten({ seconds: 1200 }, distancePlan, trial.id));
    });

    it('a logged session', () => {
      const logged = logSession(
        distancePlan,
        { sessionId: easy.id, date: easy.date, status: 'done' },
        easy.date,
      );
      rejects('sessionId', () =>
        shorten({ seconds: easy.estimatedDurationS - 600 }, logged, easy.id, easy.date),
      );
    });

    it('a session in the past', () => {
      rejects('sessionId', () =>
        shorten({ seconds: easy.estimatedDurationS - 600 }, distancePlan, easy.id, '2026-11-25'),
      );
    });
  });
});

describe('shortenLimits', () => {
  it.each([
    ['km', distancePlan, 3500],
    ['mi', milePlan, 2 * MILE_M],
  ] as const)(
    'gives a shortest length that keeps a run at or above the minimum (%s)',
    (_, plan, minM) => {
      for (const templateId of ['easy', 'tempo-continuous', 'intervals-800']) {
        const run = first(plan, templateId, today);
        const limits = shortenLimits(plan, run.id, today);
        expect(limits?.minM).toBeCloseTo(minM, 6);
        for (const target of [{ seconds: limits?.minS ?? 0 }, { metres: limits?.minM ?? 0 }]) {
          const short = shortened(plan, run.id, target, today);
          expect(short.estimatedDurationS).toBeGreaterThanOrEqual(MIN_EASY_RUN_S[4]);
        }
      }
    },
  );

  // The plan at the easy pace that makes this many half miles the shortest run
  const withLeastHalfMiles = (halves: number): Plan => {
    // A little less than the half miles, as the least length is rounded up to one
    const km = ((halves - 0.5) * MILE_M) / 2 / 1000;
    const conversionPace = MIN_EASY_RUN_S[4] / km;
    return { ...milePlan, profile: { ...milePlan.profile, conversionPace } };
  };

  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
    'gives a shortest distance that is taken, exact or in whole metres: %i half miles',
    (halves) => {
      const plan = withLeastHalfMiles(halves);
      const run = first(plan, 'long-easy', today);
      const minM = shortenLimits(plan, run.id, today)?.minM ?? Number.NaN;
      expect(minM).toBeCloseTo((halves * MILE_M) / 2, 6);
      for (const target of [minM, Math.round(minM)]) {
        expect(() => shortenSession(plan, run.id, { metres: target }, today)).not.toThrow();
      }
      expect(() => shortenSession(plan, run.id, { metres: Math.round(minM) - 1 }, today)).toThrow(
        `must be at least ${Math.round(minM)} metres`,
      );
    },
  );

  it('is undefined for a session that cannot be shortened', () => {
    const sessions = distancePlan.weeks.flatMap((w) => w.sessions);
    const race = sessions.find((s) => s.kind === 'race');
    if (!race) throw new Error('fixture plan has no race');
    const trial = first(distancePlan, 'time-trial-5k');
    const easy = first(distancePlan, 'easy');
    const logged = logSession(
      distancePlan,
      { sessionId: easy.id, date: easy.date, status: 'done' },
      easy.date,
    );
    expect(shortenLimits(distancePlan, race.id, today)).toBeUndefined();
    expect(shortenLimits(distancePlan, trial.id, today)).toBeUndefined();
    expect(shortenLimits(logged, easy.id, easy.date)).toBeUndefined();
    expect(shortenLimits(distancePlan, easy.id, '2026-11-25')).toBeUndefined();
  });

  it('gives the shortest easy run and the current length of an easy run', () => {
    const easy = first(distancePlan, 'easy');
    expect(shortenLimits(distancePlan, easy.id, today)).toEqual({
      minS: distanceMinS,
      currentS: easy.estimatedDurationS,
      minM: 3500,
      currentM: easy.estimatedDistanceM,
    });
  });

  it('gives the shortest distance of a quality session as an easy run', () => {
    const hard = first(distancePlan, 'intervals-800');
    const limits = shortenLimits(distancePlan, hard.id, today);
    const minM = 3500;
    expect(limits?.minM).toBe(minM);
    expect(shortened(distancePlan, hard.id, { metres: minM }, today).templateId).toBe('easy');
    rejects('target', () => shortenSession(distancePlan, hard.id, { metres: minM - 1 }, today));
  });

  it('gives no metres for a session without a distance', () => {
    const easy = first(timePlan, 'easy');
    expect(shortenLimits(withoutDistance(timePlan, easy.id), easy.id, easy.date)).toEqual({
      minS: MIN_EASY_RUN_S[2],
      currentS: easy.estimatedDurationS,
    });
  });
});

describe('a run that crossed a week', () => {
  // Week 3's long run on the Sunday of week 2, and week 2's reps on the Friday of week 3
  const crossed = (from: IsoDate, to: IsoDate): { plan: Plan; run: RunSession } => {
    const run = runsOf(distancePlan).find((s) => s.date === from);
    if (!run) throw new Error(`no run on ${from}`);
    const plan = moveSession(distancePlan, run.id, to).proposed;
    return { plan, run: runsOf(plan).find((s) => s.movedFrom === from) as RunSession };
  };
  const marks = (p: Plan) =>
    Object.fromEntries(p.weeks.flatMap((w) => (w.adjustment ? [[w.index, w.adjustment]] : [])));
  const both = { 2: 'shortened', 3: 'shortened' };

  it('marks both weeks when it is shortened', () => {
    const { plan, run } = crossed('2026-12-07', '2026-12-06');
    const target = { seconds: Math.round(run.estimatedDurationS * 0.6) };
    const { proposed } = shortenSession(plan, run.id, target, today);
    expect(marks(proposed)).toEqual(both);
  });

  it('marks both weeks when it is eased', () => {
    const { plan, run } = crossed('2026-12-03', '2026-12-11');
    expect(marks(easeSession(plan, run.id, today).proposed)).toEqual(both);
  });
});
