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
import { shortenLimits, shortenSession } from './shorten.js';
import { easyStepS } from './steps.js';
import { GOAL_ROUNDING, MIN_EASY_RUN_S } from './tables.js';
import type { IsoDate, Plan, PlanRequest, RunSession, ShortenTarget, Week } from './types.js';

const distancePlan = generatePlan(benchmarkRequest());
const timePlan = generatePlan(RUNNERS.firstMarathonInjury as PlanRequest);
const marathonPlan = generatePlan(RUNNERS.marathon315 as PlanRequest);
const today = '2026-11-23';
const runWalkPlan = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
const runWalkDay = runWalkPlan.request.startDate;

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
    expect(Math.abs(short.estimatedDurationS - target)).toBeLessThanOrEqual(step / 2);
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: before.index, easy: false },
    });
    expect(after.adjustment).toBe('shortened');
    expect(Math.abs(before.plannedDurationS - after.plannedDurationS - 600)).toBeLessThanOrEqual(
      step / 2,
    );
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
    expect(Math.abs((short.estimatedDistanceM ?? 0) - targetM)).toBeLessThanOrEqual(
      GOAL_ROUNDING.distanceM.km,
    );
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
    const { proposed } = shortenSession(
      distancePlan,
      hard.id,
      { seconds: MIN_EASY_RUN_S[4] },
      today,
    );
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
    const twice = shortenSession(once, hard.id, { seconds: MIN_EASY_RUN_S[4] }, today).proposed;
    const short = runOf(twice, hard.id);
    expect(short.templateId).toBe('easy');
    expect(short.why.filter((r) => r.code === 'SHORTENED')).toEqual([
      { code: 'SHORTENED', params: { week, easy: true } },
    ]);
  });

  it('still explains an easy run that was too short for its main set when shortened again', () => {
    const hard = first(distancePlan, 'tempo-continuous');
    const week = weekOf(distancePlan, hard.id).index;
    const once = shortenSession(distancePlan, hard.id, { seconds: 1800 }, today).proposed;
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

  it('shortens intervals by dropping reps', () => {
    const hard = first(distancePlan, 'intervals-800');
    const { proposed } = shortenSession(
      distancePlan,
      hard.id,
      { seconds: Math.round(hard.estimatedDurationS * 0.9) },
      today,
    );
    const short = runOf(proposed, hard.id);
    expect(short.templateId).toBe('intervals-800');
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
    expect(mainSeconds(short)).toBeLessThan(mainSeconds(hard));
  });

  it('turns a quality session easy below its smallest form', () => {
    const hard = first(distancePlan, 'intervals-800');
    const { proposed } = shortenSession(distancePlan, hard.id, { seconds: 1800 }, today);
    const short = runOf(proposed, hard.id);
    expect(short.templateId).toBe('easy');
    expect(short.quality).toBe(false);
    expect(short.why).toContainEqual({
      code: 'SHORTENED',
      params: { week: weekOf(distancePlan, hard.id).index, easy: true },
    });
  });

  it('turns a pyramid easy', () => {
    const pyramid = first(marathonPlan, 'pyramid');
    const { proposed } = shortenSession(
      marathonPlan,
      pyramid.id,
      { seconds: pyramid.estimatedDurationS - 300 },
      marathonPlan.request.startDate,
    );
    expect(runOf(proposed, pyramid.id).templateId).toBe('easy');
  });

  describe('a run/walk session', () => {
    const twoRepeats = runsOf(runWalkPlan).filter(
      (s) => s.templateId === 'run-walk' && (s.blocks[0]?.repeat ?? 0) >= 2,
    );
    const session = twoRepeats.find((s) => s.blocks.length > 1) ?? twoRepeats[0];
    if (!session) throw new Error('no run/walk session with two repeats');
    const oneRepeatOf = (run: RunSession): RunSession => {
      const cut = {
        ...run,
        blocks: [
          { ...(run.blocks[0] as RunSession['blocks'][number]), repeat: 1 },
          ...run.blocks.slice(1),
        ],
      };
      return { ...cut, estimatedDurationS: runWalkDurationS(cut) };
    };
    const oneRepeatS = oneRepeatOf(session).estimatedDurationS;

    it('shortens by repeats and keeps the tail', () => {
      const target = session.estimatedDurationS - 100;
      const { proposed } = shortenSession(runWalkPlan, session.id, { seconds: target }, runWalkDay);
      const short = runOf(proposed, session.id);
      expect(short.templateId).toBe('run-walk');
      expect(short.blocks[0]?.repeat).toBeLessThan(session.blocks[0]?.repeat ?? 0);
      expect(short.blocks.slice(1)).toEqual(session.blocks.slice(1));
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
      const week = weekOf(runWalkPlan, session.id);
      const sessions = week.sessions.map((s) =>
        s.id === session.id && s.kind === 'run' ? oneRepeatOf(s) : s,
      );
      const oneRepeat: Plan = {
        ...runWalkPlan,
        weeks: runWalkPlan.weeks.map((w) => (w === week ? rebuiltWeek(w, sessions, undefined) : w)),
      };
      expect(shortenLimits(oneRepeat, session.id, runWalkDay)).toBeUndefined();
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
    const minS = MIN_EASY_RUN_S[4];
    const ratio = (easy.estimatedDistanceM ?? 0) / easy.estimatedDurationS;
    expect(shortenLimits(distancePlan, easy.id, today)).toEqual({
      minS,
      currentS: easy.estimatedDurationS,
      minM: Math.round(minS * ratio),
      currentM: easy.estimatedDistanceM,
    });
  });

  it('gives no metres for a session without a distance', () => {
    const easy = first(timePlan, 'easy');
    expect(shortenLimits(withoutDistance(timePlan, easy.id), easy.id, easy.date)).toEqual({
      minS: MIN_EASY_RUN_S[2],
      currentS: easy.estimatedDurationS,
    });
  });
});
