import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { getTemplate } from './library.js';
import { buildProfile } from './profile.js';
import { buildRunSession, sessionId, stepDurationS } from './steps.js';
import { MILE_M } from './units.js';
import type { DistanceUnit, Profile, Reason, RunSession, Step, TemplateId } from './types.js';
import { predictRaceTimeS } from './vdot.js';

const { profile } = buildProfile(benchmarkRequest());
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

const paces = must(profile.paces);
const conversionPace = must(profile.conversionPace);
const timeProfile: Profile = { ...profile, planBy: 'time' };
const runWalkProfile: Profile = { vdotEstimated: false, planBy: 'time' };

function build(
  id: TemplateId,
  over: {
    progress?: number;
    isCutback?: boolean;
    targetS?: number;
    profile?: Profile;
    unit?: DistanceUnit;
  } = {},
): RunSession {
  return buildRunSession({
    template: getTemplate(id),
    date: '2026-12-01',
    slot: 0,
    targetS: over.targetS ?? 2400,
    progress: over.progress ?? 1,
    isCutback: over.isCutback ?? false,
    profile: over.profile ?? profile,
    why: [],
    unit: over.unit ?? 'km',
  });
}

function baseInput() {
  return {
    template: getTemplate('easy'),
    date: '2026-12-01',
    slot: 0,
    targetS: 2400,
    progress: 1,
    isCutback: false,
    profile,
    why: [],
    unit: 'km' as const,
  };
}

function allSteps(s: RunSession): Step[] {
  return [
    ...(s.warmup ? [s.warmup] : []),
    ...s.blocks.flatMap((b) => b.steps),
    ...(s.cooldown ? [s.cooldown] : []),
  ];
}

describe('sessionId', () => {
  it('joins date, kind and slot', () => {
    expect(sessionId('2026-12-01', 'run', 1)).toBe('2026-12-01-run-1');
  });
});

describe('buildRunSession: reps', () => {
  it('builds kilometre intervals with warm-up, pace window, walk recovery and cool-down', () => {
    const s = build('intervals-1000');
    expect(s.warmup?.goal.type).toBe('distance');
    const warm = s.warmup?.goal.type === 'distance' ? s.warmup.goal.metres : 0;
    expect(warm).toBeGreaterThanOrEqual(2000);
    expect(warm).toBeLessThanOrEqual(3000);
    const [block] = s.blocks;
    expect(block?.repeat).toBeGreaterThanOrEqual(4);
    const [rep, rest] = must(block).steps;
    expect(rep?.goal).toEqual({ type: 'distance', metres: 1000 });
    expect(rep?.target.pace?.fast).toBeCloseTo(paces.interval - 10, 5);
    expect(rep?.target.pace?.slow).toBeCloseTo(paces.interval + 10, 5);
    expect(rest?.kind).toBe('walk');
    expect(rest?.goal).toEqual({ type: 'time', seconds: 120 });
    expect(rest?.target.effort).toBe(1);
    expect(s.cooldown?.goal).toEqual({ type: 'distance', metres: 2000 });
    expect(s.effort).toBe(5);
    expect(s.quality).toBe(true);
  });

  it('interpolates the rep count with progress and uses the minimum in cutback weeks', () => {
    expect(build('intervals-1000', { progress: 0 }).blocks[0]?.repeat).toBe(3);
    expect(build('intervals-1000', { progress: 1 }).blocks[0]?.repeat).toBe(6);
    expect(build('intervals-1000', { progress: 1, isCutback: true }).blocks[0]?.repeat).toBe(3);
  });

  it('uses a jog recovery when the template does not walk', () => {
    const rest = build('fartlek-structured', { profile: timeProfile }).blocks[0]?.steps[1];
    expect(rest?.kind).toBe('recover');
    expect(rest?.target.effort).toBe(1);
    expect(rest?.target.pace).toBeUndefined();
  });

  it('uses time goals for time-defined reps', () => {
    const rep = build('intervals-3min').blocks[0]?.steps[0];
    expect(rep?.goal).toEqual({ type: 'time', seconds: 180 });
  });

  it('rejects distance-only reps for a time planner', () => {
    expect(() => build('intervals-1000', { profile: timeProfile })).toThrow(InvalidRequestError);
  });

  it('uses time-based warm-up and cool-down for a time planner', () => {
    const s = build('intervals-3min', { profile: timeProfile });
    expect(s.warmup?.goal.type).toBe('time');
    expect(s.cooldown?.goal).toEqual({ type: 'time', seconds: 600 });
    const warmS = s.warmup?.goal.type === 'time' ? s.warmup.goal.seconds : 0;
    expect(warmS).toBeGreaterThanOrEqual(600);
    expect(warmS).toBeLessThanOrEqual(1200);
  });
});

describe('buildRunSession: other shapes', () => {
  it('lays out a ladder as one block of rungs with recoveries between', () => {
    const [block] = build('pyramid').blocks;
    expect(block?.repeat).toBe(1);
    const goals = must(block).steps.map((st) => st.goal);
    expect(goals).toHaveLength(9);
    expect(goals[0]).toEqual({ type: 'distance', metres: 400 });
    expect(goals[2]).toEqual({ type: 'distance', metres: 800 });
    expect(goals[4]).toEqual({ type: 'distance', metres: 1200 });
    expect(goals[8]).toEqual({ type: 'distance', metres: 400 });
    expect(block?.steps[1]?.kind).toBe('walk');
  });

  it('rejects a ladder for a time planner', () => {
    expect(() => build('pyramid', { profile: timeProfile })).toThrow(InvalidRequestError);
  });

  it('puts a threshold block before interval reps with jog recoveries', () => {
    const s = build('threshold-speed');
    const [tempo, reps] = s.blocks;
    expect(tempo?.repeat).toBe(1);
    expect(tempo?.steps[0]?.goal).toEqual({ type: 'time', seconds: 1200 });
    expect(tempo?.steps[0]?.target.pace?.fast).toBeCloseTo(paces.threshold - 10, 5);
    expect(reps?.repeat).toBe(6);
    expect(reps?.steps[0]?.goal).toEqual({ type: 'time', seconds: 60 });
    expect(reps?.steps[0]?.target.pace?.fast).toBeCloseTo(paces.interval - 10, 5);
    expect(reps?.steps[1]?.kind).toBe('recover');
  });

  it('builds a continuous main step sized by progress', () => {
    const lo = build('tempo-continuous', { progress: 0 }).blocks[0]?.steps[0];
    const hi = build('tempo-continuous', { progress: 1 }).blocks[0]?.steps[0];
    expect(lo?.goal).toEqual({ type: 'time', seconds: 1200 });
    expect(hi?.goal).toEqual({ type: 'time', seconds: 2400 });
    expect(hi?.target.effort).toBe(4);
  });

  it('splits a mixed session by share, in metres for a distance planner', () => {
    const s = build('progression', { targetS: 3000 });
    expect(s.warmup?.target.effort).toBe(2);
    const steps = s.blocks.flatMap((b) => b.steps);
    expect(steps.map((st) => st.target.effort)).toEqual([2, 3, 4]);
    for (const st of steps) {
      expect(st.goal.type).toBe('distance');
      if (st.goal.type === 'distance') expect(st.goal.metres % 500).toBe(0);
    }
    expect(steps[0]?.target.paceCeiling).toBe(paces.easyCeiling);
  });

  it('splits a mixed session in 5 minute steps for a time planner', () => {
    const steps = build('long-progressive', { targetS: 5400, profile: timeProfile }).blocks.flatMap(
      (b) => b.steps,
    );
    expect(steps.map((st) => st.goal)).toEqual([
      { type: 'time', seconds: 4200 },
      { type: 'time', seconds: 1500 },
    ]);
  });

  it('puts strides after an easy step that fills the remaining time', () => {
    const s = build('easy-strides', { targetS: 2400, profile: timeProfile });
    expect(s.warmup).toBeUndefined();
    const [easy, strides] = s.blocks;
    expect(easy?.steps[0]?.goal).toEqual({ type: 'time', seconds: 1760 });
    expect(strides?.repeat).toBe(8);
    expect(strides?.steps[0]?.goal).toEqual({ type: 'time', seconds: 20 });
    expect(strides?.steps[0]?.target.pace?.fast).toBeCloseTo(paces.repetition - 10, 5);
    expect(strides?.steps[1]?.kind).toBe('recover');
  });

  it('fills strides and hill sprints exactly to the session time', () => {
    for (const id of ['easy-strides', 'hill-sprints'] as const) {
      for (const progress of [0, 0.5, 1]) {
        expect(
          build(id, { targetS: 3000, progress, profile: timeProfile }).estimatedDurationS,
        ).toBe(3000);
        expect(
          Math.abs(build(id, { targetS: 3000, progress }).estimatedDurationS - 3000),
        ).toBeLessThanOrEqual(2);
      }
    }
  });

  it('rejects strides that do not fit the session time', () => {
    expect(() => build('easy-strides', { targetS: 600, profile: timeProfile })).toThrow(
      InvalidRequestError,
    );
  });

  it('gives hill efforts no pace window but keeps easy ceilings', () => {
    for (const id of ['hill-repeats', 'hill-sprints'] as const) {
      const s = build(id, { targetS: 2400 });
      for (const st of allSteps(s)) {
        expect(st.target.pace).toBeUndefined();
        if (st.target.effort === 2) expect(st.target.paceCeiling).toBe(paces.easyCeiling);
        else expect(st.target.paceCeiling).toBeUndefined();
      }
    }
    expect(must(build('hill-repeats').warmup).target.paceCeiling).toBe(paces.easyCeiling);
    expect(build('hill-repeats').effort).toBe(5);
  });

  it('gives effort-zone templates effort-based targets without pace', () => {
    const s = build('fartlek-light', { profile: timeProfile });
    for (const st of allSteps(s)) expect(st.target.pace).toBeUndefined();
    expect(s.blocks[1]?.steps[0]?.target.effort).toBe(3);
  });

  it('fills an easy run around light fartlek pickups, so it can stand in for an easy day', () => {
    const s = build('fartlek-light', { targetS: 2400, progress: 0, profile: timeProfile });
    const [easy, pickups] = s.blocks;
    expect(easy?.steps[0]?.goal).toEqual({ type: 'time', seconds: 1800 });
    expect(pickups?.repeat).toBe(4);
    expect(pickups?.steps[0]?.goal).toEqual({ type: 'time', seconds: 60 });
    expect(s.estimatedDurationS).toBe(2400);
  });

  it('builds a 5K time trial at the predicted race pace', () => {
    const s = build('time-trial-5k');
    const [main] = must(s.blocks[0]).steps;
    const racePace = predictRaceTimeS(must(profile.vdot), 5000) / 5;
    expect(main?.goal).toEqual({ type: 'distance', metres: 5000 });
    expect(main?.target.pace?.fast).toBeCloseTo(racePace - 10, 5);
    expect(main?.target.pace?.slow).toBeCloseTo(racePace + 10, 5);
    expect(main?.target.effort).toBe(5);
    expect(s.warmup).toBeDefined();
    expect(s.cooldown).toBeDefined();
  });

  it('rejects a 5K time trial without a VDOT', () => {
    expect(() => build('time-trial-5k', { profile: runWalkProfile })).toThrow(InvalidRequestError);
  });

  it('rejects reps that define neither a distance nor a time', () => {
    const template = {
      ...getTemplate('intervals-1000'),
      params: {
        kind: 'reps' as const,
        count: [3, 6] as [number, number],
        recoverS: 60,
        recoverWalk: true,
      },
    };
    expect(() => buildRunSession({ ...baseInput(), template })).toThrow(InvalidRequestError);
  });

  it('uses the minimum threshold block, tempo and rep count in cutback weeks', () => {
    const tb = build('threshold-speed', { isCutback: true }).blocks;
    expect(tb[0]?.steps[0]?.goal).toEqual({ type: 'time', seconds: 600 });
    expect(tb[1]?.repeat).toBe(3);
    const tempo = build('tempo-continuous', { isCutback: true }).blocks[0]?.steps[0];
    expect(tempo?.goal).toEqual({ type: 'time', seconds: 1200 });
  });

  it('sizes a mixed session from the target time, not the cutback flag', () => {
    const goals = (isCutback: boolean) =>
      build('progression', { targetS: 3000, isCutback }).blocks.flatMap((b) =>
        b.steps.map((st) => st.goal),
      );
    expect(goals(true)).toEqual(goals(false));
  });

  it('rejects a non-positive or non-finite target time where it sizes the session', () => {
    for (const targetS of [0, -60, Number.NaN, Number.POSITIVE_INFINITY]) {
      for (const id of ['easy', 'progression', 'easy-strides'] as const) {
        expect(() => build(id, { targetS })).toThrow(InvalidRequestError);
      }
    }
  });
});

describe('buildRunSession: easy and long runs', () => {
  it('builds a single easy step in metres for a distance planner', () => {
    const s = build('easy', { targetS: 8 * conversionPace });
    expect(s.warmup).toBeUndefined();
    expect(s.cooldown).toBeUndefined();
    expect(s.blocks).toHaveLength(1);
    const [step] = must(s.blocks[0]).steps;
    expect(step?.goal).toEqual({ type: 'distance', metres: 8000 });
    expect(step?.target.paceCeiling).toBeCloseTo(364, -1);
    expect(step?.target.paceCeiling).toBe(paces.easyCeiling);
    expect(step?.target.pace).toBeUndefined();
    expect(step?.target.effort).toBe(2);
    expect(s.quality).toBe(false);
  });

  it('rounds time to 5 minutes for a time planner', () => {
    const s = build('easy', { targetS: 37 * 60, profile: timeProfile });
    expect(s.blocks[0]?.steps[0]?.goal).toEqual({ type: 'time', seconds: 2100 });
  });
});

describe('buildRunSession: targets and metadata', () => {
  it('gives every step a heart-rate zone when zones exist', () => {
    expect(profile.hrZones).toBeDefined();
    const s = build('intervals-1000');
    for (const st of allSteps(s)) expect(st.target.hrZone).toBe(st.target.effort);
  });

  it('leaves out heart-rate zones when none exist', () => {
    const noHr: Profile = { ...profile };
    delete (noHr as { hrZones?: unknown }).hrZones;
    for (const st of allSteps(build('intervals-1000', { profile: noHr }))) {
      expect(st.target.hrZone).toBeUndefined();
    }
  });

  it('writes no pace fields for a profile without paces', () => {
    for (const id of ['easy', 'easy-strides', 'tempo-continuous', 'progression'] as const) {
      expect(JSON.stringify(build(id, { profile: runWalkProfile }))).not.toContain('"pace');
    }
  });

  it('copies template fields and passes why through', () => {
    const why: Reason[] = [{ code: 'CUTBACK_WEEK' }];
    const s = buildRunSession({
      template: getTemplate('cruise-1k'),
      date: '2026-12-01',
      slot: 2,
      targetS: 2400,
      progress: 0.5,
      isCutback: false,
      profile,
      why,
      unit: 'km',
    });
    expect(s).toMatchObject({
      kind: 'run',
      id: '2026-12-01-run-2',
      date: '2026-12-01',
      templateId: 'cruise-1k',
      name: 'Cruise kilometres',
      purpose: 'threshold',
      quality: true,
      effort: 4,
      why,
    });
  });

  it('is deterministic', () => {
    expect(build('intervals-800')).toEqual(build('intervals-800'));
  });

  it('rejects progress outside 0..1', () => {
    expect(() => build('easy', { progress: 1.5 })).toThrow(InvalidRequestError);
  });
});

describe('buildRunSession: estimates', () => {
  it('sums time steps and repeats', () => {
    const s = build('tempo-continuous', { profile: timeProfile });
    const main = 2400;
    const warm = s.warmup?.goal.type === 'time' ? s.warmup.goal.seconds : 0;
    expect(s.estimatedDurationS).toBe(warm + main + 600);
  });

  it('estimates distance steps at zone pace and sets distance when paces exist', () => {
    const s = build('easy', { targetS: 8 * conversionPace });
    expect(s.estimatedDurationS).toBe(Math.round(8 * conversionPace));
    expect(s.estimatedDistanceM).toBe(8000);
  });

  it('counts repeats and hard-pace durations', () => {
    const s = build('intervals-1000', { progress: 0 });
    const warm = s.warmup?.goal.type === 'distance' ? s.warmup.goal.metres : 0;
    const expected = (warm / 1000) * conversionPace + 3 * (paces.interval + 120) + conversionPace;
    expect(s.estimatedDurationS).toBeCloseTo(expected, 0);
    expect(s.estimatedDistanceM).toBeGreaterThan(warm + 3000 + 1000);
  });

  it('omits the distance estimate without paces', () => {
    const s = build('tempo-continuous', { profile: runWalkProfile });
    expect(s.estimatedDistanceM).toBeUndefined();
    expect(s.estimatedDurationS).toBeGreaterThan(0);
  });
});

describe('buildRunSession: miles', () => {
  const halfMiles = (m: number) => m / (MILE_M / 2);
  const distanceGoals = (s: RunSession): number[] =>
    allSteps(s).flatMap((st) => (st.goal.type === 'distance' ? [st.goal.metres] : []));
  const wholeHalfMiles = (m: number) =>
    expect(halfMiles(m)).toBeCloseTo(Math.round(halfMiles(m)), 6);
  const repGoal = (s: RunSession) => must(s.blocks[0]?.steps[0]).goal;
  const metresOf = (goal: Step['goal']): number =>
    must(goal.type === 'distance' ? goal.metres : undefined);

  it.each(['easy', 'long-progressive'] as const)('rounds every %s goal to half miles', (id) => {
    const goals = distanceGoals(build(id, { unit: 'mi' }));
    expect(goals.length).toBeGreaterThan(0);
    goals.forEach(wholeHalfMiles);
  });

  it('keeps the strides easy part to half miles in miles and exact in km', () => {
    const mi = build('easy-strides', { unit: 'mi' });
    wholeHalfMiles(metresOf(repGoal(mi)));
    const km = build('easy-strides', { unit: 'km' });
    expect(km).toEqual(build('easy-strides'));
    const easyKm = km.blocks[0]?.steps[0]?.goal;
    expect(easyKm?.type === 'distance' && easyKm.metres % 500 !== 0).toBe(true);
  });

  it('builds cruise miles from 1 mi reps, 2 at the start and 4 at the end', () => {
    const lo = build('cruise-1k', { unit: 'mi', progress: 0 });
    const hi = build('cruise-1k', { unit: 'mi' });
    expect(hi.name).toBe('Cruise miles');
    expect(hi.templateId).toBe('cruise-1k');
    expect(repGoal(hi)).toEqual({ type: 'distance', metres: MILE_M });
    expect(lo.blocks[0]?.repeat).toBe(2);
    expect(hi.blocks[0]?.repeat).toBe(4);
    expect(hi.blocks[0]?.steps[1]?.goal).toEqual({ type: 'time', seconds: 60 });
  });

  it('builds cruise 1.5 miles from 1.5 mi reps, 2 then 3', () => {
    const lo = build('cruise-2k', { unit: 'mi', progress: 0 });
    const hi = build('cruise-2k', { unit: 'mi' });
    expect(hi.name).toBe('Cruise 1.5 miles');
    expect(repGoal(hi)).toEqual({ type: 'distance', metres: 2414.016 });
    expect(lo.blocks[0]?.repeat).toBe(2);
    expect(hi.blocks[0]?.repeat).toBe(3);
    expect(hi.blocks[0]?.steps[1]?.goal).toEqual({ type: 'time', seconds: 90 });
  });

  it('keeps 1000 m interval reps and renames them', () => {
    const s = build('intervals-1000', { unit: 'mi' });
    expect(s.name).toBe('1000 m intervals');
    expect(repGoal(s)).toEqual({ type: 'distance', metres: 1000 });
  });

  it('sizes warm-up and cool-down in half miles', () => {
    const s = build('intervals-1000', { unit: 'mi' });
    const warm = s.warmup?.goal;
    const cool = s.cooldown?.goal;
    expect(warm?.type === 'distance' && warm.metres >= MILE_M && warm.metres <= 2 * MILE_M).toBe(
      true,
    );
    wholeHalfMiles(metresOf(must(warm)));
    expect(cool?.type === 'distance' && [MILE_M / 2, MILE_M].includes(cool.metres)).toBe(true);
  });

  it.each([
    ['5 min', 300, 1, 0.5],
    ['20 min', 1200, 1.5, 0.5],
    ['31 min', 1860, 2, 1],
    ['80 min', 4800, 2, 1],
  ])('sizes the warm-up and cool-down of a %s main set', (_n, mainS, warmMi, coolMi) => {
    const template = {
      ...getTemplate('tempo-continuous'),
      params: { kind: 'continuous' as const, mainS: [mainS, mainS] as [number, number] },
    };
    const s = buildRunSession({ ...baseInput(), template, unit: 'mi' });
    expect(metresOf(must(s.warmup).goal)).toBeCloseTo(warmMi * 1609.344, 6);
    expect(metresOf(must(s.cooldown).goal)).toBeCloseTo(coolMi * 1609.344, 6);
  });

  it('never sizes a run under half a mile', () => {
    expect(distanceGoals(build('easy', { unit: 'mi', targetS: 60 }))).toEqual([804.672]);
  });

  it('keeps the 5 km time trial at 5000 m with a half-mile warm-up', () => {
    const s = build('time-trial-5k', { unit: 'mi' });
    expect(repGoal(s)).toEqual({ type: 'distance', metres: 5000 });
    wholeHalfMiles(metresOf(must(s.warmup).goal));
  });

  it('builds the same session in miles and km when planned by time', () => {
    for (const id of ['easy', 'easy-strides', 'intervals-3min', 'tempo-continuous'] as const) {
      expect(build(id, { profile: timeProfile, unit: 'mi' })).toEqual(
        build(id, { profile: timeProfile }),
      );
    }
  });
});

describe('stepDurationS', () => {
  const target = { effort: 2 } as const;
  const step = (goal: Step['goal'], t: Step['target'] = target): Step => ({
    kind: 'run',
    goal,
    target: t,
  });

  it('is the goal time for a time step', () => {
    expect(stepDurationS(step({ type: 'time', seconds: 90 }), profile)).toBe(90);
  });

  it('is five minutes for an open step', () => {
    expect(stepDurationS(step({ type: 'open' }), profile)).toBe(300);
  });

  it('uses the middle of the pace band for a distance step', () => {
    const t = { effort: 4, pace: { fast: 280, slow: 300 } } as const;
    expect(stepDurationS(step({ type: 'distance', metres: 2000 }, t), profile)).toBe(580);
  });

  it('uses the pace ceiling when there is no band', () => {
    const t = { effort: 2, paceCeiling: 360 } as const;
    expect(stepDurationS(step({ type: 'distance', metres: 1000 }, t), profile)).toBe(360);
  });

  it('falls back to the conversion pace, then the easy ceiling, then 7:00 per km', () => {
    const goal = { type: 'distance', metres: 1000 } as const;
    expect(stepDurationS(step(goal), { ...profile, conversionPace: 333 })).toBe(333);
    const noConversion: Profile = { ...profile };
    delete (noConversion as { conversionPace?: number }).conversionPace;
    expect(stepDurationS(step(goal), noConversion)).toBe(must(profile.paces).easyCeiling);
    expect(stepDurationS(step(goal), runWalkProfile)).toBe(420);
  });
});
