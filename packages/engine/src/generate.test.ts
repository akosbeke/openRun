import { addDays, weekdayOf } from './dates.js';
import { InvalidRequestError, PlanInvariantError, PlanTooLongError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import {
  fitQuality,
  fitToBudget,
  generatePlan,
  generateWithHorizon,
  layoutFrame,
  raceDayRoles,
  raceSession,
  timeTrialWeek,
  weekTotals,
  withSessions,
} from './generate.js';
import type { WeekFrame } from './generate.js';
import { getTemplate } from './library.js';
import type { Template } from './library.js';
import { buildProfile } from './profile.js';
import { buildRunSession, mainSetS } from './steps.js';
import {
  MIN_SIZED_QUALITY_S,
  BASE_EASY_VARIANTS,
  LEVEL_LIMITS,
  LOADED_PHASES,
  MAX_CUSTOM_DISTANCE_M,
  MAX_EASY_RUN_S,
  MIN_EASY_RUN_S,
  RECOVERY_FACTOR,
  RECOVERY_LAST_WEEK_STRIDES,
  RECOVERY_MAX_EFFORT,
  TAPER_FACTORS,
  VDOT_RANGE,
} from './tables.js';
import { validateRequest } from './validate.js';
import type {
  IsoDate,
  Level,
  PhaseName,
  Plan,
  PlanRequest,
  RunSession,
  Session,
  Step,
  TuneUpSession,
  Week,
  Weekday,
} from './types.js';
import type { WeekVolume } from './volumes.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const bench = benchmarkRequest() as RaceRequest;

function errorOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('expected a throw');
}

function weekOf(plan: ReturnType<typeof generatePlan>, index: number): Week {
  const w = plan.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
}

describe('weekTotals', () => {
  it('counts a tune-up like a race', () => {
    const run = generatePlan(benchmarkRequest()).weeks[2]?.sessions.find(
      (s) => s.kind === 'run',
    ) as RunSession;
    const tuneUp: TuneUpSession = {
      kind: 'tuneUp',
      id: '2026-12-05-tuneUp-1',
      date: '2026-12-05',
      name: 'Parkrun',
      distanceM: 5000,
      targetTimeS: 1500,
      goal: false,
      effort: 5,
      why: [],
    };
    const base = weekTotals([run]);
    const both = weekTotals([run, tuneUp]);
    expect(both.plannedDurationS).toBe(base.plannedDurationS + 1500);
    expect(both.plannedDistanceM).toBe((base.plannedDistanceM as number) + 5000);
  });
});

describe('withSessions', () => {
  it('sorts the sessions and makes the totals again, without a distance when a run has none', () => {
    const w = generatePlan(benchmarkRequest()).weeks[2] as Week;
    expect(withSessions(w, [...w.sessions].reverse())).toEqual(w);
    const timed = w.sessions.map((s) => {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { estimatedDistanceM, ...rest } = s as RunSession;
      return rest;
    });
    expect(withSessions(w, timed)).not.toHaveProperty('plannedDistanceM');
  });

  it('keeps the adjustment of the week', () => {
    const w = generatePlan(benchmarkRequest()).weeks[2] as Week;
    expect(withSessions({ ...w, adjustment: 'away' }, []).adjustment).toBe('away');
  });
});

describe('generatePlan', () => {
  it('is deterministic', () => {
    expect(generatePlan(benchmarkRequest())).toEqual(generatePlan(benchmarkRequest()));
  });

  it.each(['race', 'base'] as const)(
    'caps the first long run of a %s plan at the longest run the runner gave',
    (kind) => {
      const request = (longestRunKm: number): PlanRequest => {
        const fitness = { ...bench.fitness, longestRunKm };
        if (kind === 'race') return { ...bench, fitness };
        const { startDate, runner, style, strength } = bench;
        return {
          kind: 'base',
          startDate,
          runner,
          fitness,
          style,
          strength,
          base: { ceilingKm: 60 },
        };
      };
      const firstLongS = (p: ReturnType<typeof generatePlan>): number => {
        const long = weekOf(p, 1).sessions.find(
          (s) => s.kind === 'run' && getTemplate(s.templateId).role === 'long',
        );
        return long?.kind === 'run' ? long.estimatedDurationS : NaN;
      };
      const capped = generatePlan(request(6));
      const capS = 6 * (capped.profile.conversionPace ?? NaN);
      expect(firstLongS(capped)).toBeLessThanOrEqual(capS + 150);
      expect(firstLongS(generatePlan(request(30)))).toBeGreaterThan(capS + 150);
    },
  );

  it('validates the request first', () => {
    expect(() => generatePlan({ ...bench, runner: { ...bench.runner, level: 9 } })).toThrow(
      InvalidRequestError,
    );
  });

  it('places a Sunday race outside the available days and rests the two days before', () => {
    const plan = generatePlan(benchmarkRequest());
    const raceWeek = weekOf(plan, 9);
    const race = raceWeek.sessions.find((s) => s.kind === 'race');
    expect(race?.date).toBe('2027-01-24');
    expect(weekdayOf('2027-01-24')).toBe('sun');
    const runDays = raceWeek.sessions.filter((s) => s.kind === 'run').map((s) => weekdayOf(s.date));
    expect(runDays).not.toContain('fri');
    expect(runDays).not.toContain('sat');
    expect(raceWeek.sessions.find((s) => s.kind === 'run' && s.quality)).toMatchObject({
      templateId: 'sharpener',
    });
  });

  it('counts the race in race-week planned time', () => {
    const raceWeek = weekOf(generatePlan(benchmarkRequest()), 9);
    const race = raceWeek.sessions.find((s) => s.kind === 'race');
    const runs = raceWeek.sessions.reduce(
      (sum, s) => sum + (s.kind === 'run' ? s.estimatedDurationS : 0),
      0,
    );
    expect(race?.kind === 'race' && race.targetTimeS).toBeGreaterThan(0);
    expect(raceWeek.plannedDurationS).toBeCloseTo(
      runs + (race?.kind === 'race' ? race.targetTimeS : NaN),
      0,
    );
  });

  it('refuses to build a race session without a predicted race time', () => {
    const untimed = { vdotEstimated: false, planBy: 'time', conversionPace: 400 } as const;
    expect(errorOf(() => raceSession(bench, untimed))).toBeInstanceOf(PlanInvariantError);
  });

  it('gives a runner with estimated fitness a 5K time trial in week 2 or 3 instead', () => {
    const plan = generatePlan({ ...bench, fitness: { ...bench.fitness, results: [] } });
    expect(plan.profile.vdotEstimated).toBe(true);
    const trials = plan.weeks.flatMap((w) =>
      w.sessions
        .filter((s) => s.kind === 'run' && s.templateId === 'time-trial-5k')
        .map((s) => ({ week: w.index, why: s.why })),
    );
    expect(trials).toHaveLength(1);
    expect([2, 3]).toContain(trials[0]?.week);
    expect(trials[0]?.why).toContainEqual({ code: 'TIME_TRIAL_ESTIMATED_FITNESS' });
  });

  it('explains the cutback time trial as a recalibration', () => {
    const tt = weekOf(generatePlan(benchmarkRequest()), 4).sessions.find(
      (s) => s.kind === 'run' && s.templateId === 'time-trial-5k',
    );
    expect(tt?.why).toContainEqual({ code: 'TIME_TRIAL_RECALIBRATE' });
  });

  it('starts a runner who can run 10 minutes with run/walk weeks', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 1, canRunContinuouslyMinutes: 10 },
      fitness: { results: [] },
      race: { date: '2027-01-31', distance: '5k', elevation: 'flat' },
    });
    expect(plan.weeks[0]?.phase).toBe('runWalk');
    const runWalkWeeks = plan.weeks.filter((w) => w.phase === 'runWalk');
    for (const w of runWalkWeeks) {
      for (const s of w.sessions.filter((x) => x.kind === 'run')) {
        expect(s.templateId).toBe('run-walk');
      }
    }
  });

  it('rejects a race centuries away without building its calendar', () => {
    const t = performance.now();
    expect(() => generatePlan({ ...bench, race: { ...bench.race, date: '9000-12-31' } })).toThrow(
      PlanTooLongError,
    );
    expect(performance.now() - t).toBeLessThan(100);
  });

  it('plans the longest custom race for the slowest runner it accepts', () => {
    const plan = generatePlan({
      ...bench,
      fitness: { results: [{ distanceM: 5000, timeS: 3190, date: bench.startDate }] },
      race: { ...bench.race, distance: { customM: MAX_CUSTOM_DISTANCE_M } },
    });
    expect(plan.profile.vdot).toBeLessThan(VDOT_RANGE.min + 1);
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race');
    expect(race?.kind === 'race' && race.targetTimeS).toBeGreaterThan(0);
  });

  it('names the race distance when no race time can be predicted for it', () => {
    const e = errorOf(() =>
      generatePlan({ ...bench, race: { ...bench.race, distance: { customM: 100 } } }),
    );
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('race.distance');
  });

  it('hands over a valid recovery request for the race', () => {
    const plan = generatePlan(benchmarkRequest());
    expect(plan.nextPlan).toMatchObject({
      kind: 'recovery',
      recoveringFrom: { distance: '10k', date: '2027-01-24' },
    });
    expect(validateRequest(plan.nextPlan)).toEqual(plan.nextPlan);
  });

  it('names the race session after the race when the runner named it', () => {
    const raceOf = (name?: string) =>
      generatePlan({ ...bench, race: { ...bench.race, ...(name !== undefined && { name }) } })
        .weeks.flatMap((w) => w.sessions)
        .find((s) => s.kind === 'race');
    expect(raceOf(' City 10K ')).toMatchObject({ name: 'City 10K' });
    expect(raceOf()).toMatchObject({ distanceM: 10_000 });
    expect(raceOf()).not.toHaveProperty('name');
    expect(raceOf('  ')).not.toHaveProperty('name');
  });

  it('starts the recovery plan the day after the race', () => {
    expect(generatePlan(bench).nextPlan).toMatchObject({ startDate: '2027-01-25' });
  });

  it('warns about reduced growth only for a runner with injury history', () => {
    const injured = generatePlan({ ...bench, runner: { ...bench.runner, injuryHistory: true } });
    expect(injured.warnings).toContainEqual({ code: 'INJURY_GROWTH_REDUCED' });
    expect(generatePlan(bench).warnings).not.toContainEqual({ code: 'INJURY_GROWTH_REDUCED' });
  });

  it('keeps one run day free in a lead-in that spans every run day', () => {
    // A Tuesday start leaves 4 of the 5 run days in the lead-in
    const availableDays: Weekday[] = ['mon', 'tue', 'thu', 'sat', 'sun'];
    const plan = generatePlan({
      ...bench,
      startDate: '2026-11-17',
      runner: { ...bench.runner, availableDays },
    });
    expect(weekOf(plan, 0).sessions.filter((s) => s.kind === 'run')).toHaveLength(3);
  });

  it('runs a mid-week start as an easy lead-in week', () => {
    const plan = generatePlan({ ...bench, startDate: '2026-11-25' });
    const lead = weekOf(plan, 0);
    expect(lead.phase).toBe('leadIn');
    expect(lead.startDate).toBe('2026-11-25');
    const runs = lead.sessions.filter((s) => s.kind === 'run');
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.length).toBeLessThanOrEqual(bench.runner.runsPerWeek - 1);
    for (const s of runs) {
      expect(s.templateId).toBe('easy');
      expect(bench.runner.availableDays).toContain(weekdayOf(s.date));
    }
    expect(lead.sessions.every((s) => s.kind === 'run')).toBe(true);
  });

  it('tags every week-specific warning with the week it describes', () => {
    const plan = generatePlan({
      ...bench,
      runner: {
        ...bench.runner,
        level: 1,
        runsPerWeek: 3,
        availableDays: ['tue', 'thu', 'sat'],
        longRunDay: 'sat',
      },
      race: { ...bench.race, date: '2027-03-14', distance: 'half' },
    });
    const scoped = plan.warnings.filter((r) =>
      [
        'QUALITY_REDUCED',
        'STRENGTH_DOWNGRADED',
        'STRENGTH_DROPPED',
        'RUNS_REDUCED',
        'QUALITY_FIT_TO_WEEK',
      ].includes(r.code),
    );
    expect(new Set(scoped.map((r) => r.code)).size).toBeGreaterThanOrEqual(3);
    for (const r of scoped) {
      const week = 'params' in r && 'week' in r.params ? r.params.week : undefined;
      expect(
        plan.weeks.map((w) => w.index),
        r.code,
      ).toContain(week);
      if (r.code === 'QUALITY_FIT_TO_WEEK') {
        const quality = weekOf(plan, r.params.week).sessions.filter(
          (x) => x.kind === 'run' && x.quality,
        );
        expect(quality).toHaveLength(r.params.to);
      }
    }
  });

  it('shrinks a quality session to fit a tight week', () => {
    const { profile } = buildProfile(bench);
    const input = {
      template: getTemplate('intervals-1000'),
      date: '2026-12-03',
      slot: 1,
      targetS: 1800,
      progress: 1,
      isCutback: false,
      profile,
      why: [],
      unit: 'km' as const,
    };
    const roomy = fitToBudget(input, Infinity);
    const tight = fitToBudget(input, roomy.estimatedDurationS - 600);
    expect(tight.estimatedDurationS).toBeLessThan(roomy.estimatedDurationS);
    expect(tight.estimatedDurationS).toBeLessThanOrEqual(roomy.estimatedDurationS - 600);
    expect(fitToBudget(input, 60).estimatedDurationS).toBe(
      fitToBudget({ ...input, progress: 0 }, Infinity).estimatedDurationS,
    );
  });

  it('sizes a progression run to fit the week with its warm-up and cool-down', () => {
    const { profile } = buildProfile(bench);
    const input = {
      template: getTemplate('progression'),
      date: '2026-12-03',
      slot: 1,
      targetS: 3000,
      progress: 0,
      isCutback: false,
      profile,
      why: [],
      unit: 'km' as const,
    };
    const fitted = fitToBudget(input, 3000);
    expect(fitted.estimatedDurationS).toBeLessThanOrEqual(3000);
    expect(fitted.estimatedDurationS).toBeGreaterThan(2700);
    expect(fitted.blocks.flatMap((b) => b.steps.map((s) => s.target.effort))).toEqual([2, 3, 4]);
    // Not so short that nothing is left of it
    expect(mainSetS(fitToBudget(input, 60), profile)).toBeGreaterThan(MIN_SIZED_QUALITY_S - 300);
  });

  it('puts a progression run in a plan', () => {
    const sessions = Object.values(RUNNERS)
      .flatMap((r) => generatePlan(r).weeks)
      .flatMap((w) => w.sessions);
    expect(sessions.some((s) => s.kind === 'run' && s.templateId === 'progression')).toBe(true);
  });

  describe('after run/walk weeks', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 1, canRunContinuouslyMinutes: 10 },
      fitness: { results: [], weeklyVolumeKm: 60 },
      race: { date: '2027-01-31', distance: '5k', elevation: 'flat' },
    });
    const lastRunWalk = plan.weeks.filter((w) => w.phase === 'runWalk').at(-1);
    const firstRunning = plan.weeks.find((w) => w.index === (lastRunWalk?.index ?? 0) + 1);

    it('starts from the last run/walk week, not the stated weekly volume', () => {
      const ratio = (firstRunning?.plannedDurationS ?? 0) / (lastRunWalk?.plannedDurationS ?? 1);
      expect(ratio).toBeGreaterThan(0.9);
      expect(ratio).toBeLessThan(1.1);
    });

    // Fuzz repro: a stated longest run of 0 km capped the first long run at nothing, and the
    // collapsed volume left the taper weeks below one long run and one easy run
    const twoRunMarathon: RaceRequest = {
      ...bench,
      startDate: '2026-12-14',
      runner: {
        ...bench.runner,
        level: 3,
        runsPerWeek: 2,
        availableDays: ['mon', 'tue', 'fri', 'sun'],
        longRunDay: 'sun',
        injuryHistory: true,
        canRunContinuouslyMinutes: 0,
      },
      fitness: {
        results: [{ distanceM: 10_000, timeS: 3300, date: '2026-11-29' }],
        weeklyVolumeKm: 30,
        longestRunKm: 0,
      },
      style: { volume: 'steady', difficulty: 'comfortable' },
      race: { date: '2027-04-04', distance: 'marathon', elevation: 'flat' },
    };

    it('plans a 2-run marathon whose runner gave a longest run of 0 km', () => {
      expect(() => generatePlan(twoRunMarathon)).not.toThrow();
    });

    it('plans a 2-run marathon for a runner who gave a longest run of 0 km and runs now', () => {
      const runs = {
        ...twoRunMarathon,
        startDate: '2026-12-14',
        runner: { ...twoRunMarathon.runner, level: 4, canRunContinuouslyMinutes: 600 },
        fitness: {
          results: [{ distanceM: 42_195, timeS: 11_700, date: '2026-10-11' }],
          weeklyVolumeKm: 60,
          longestRunKm: 0,
        },
        race: { ...twoRunMarathon.race, date: '2027-04-18' },
      } satisfies RaceRequest;
      expect(() => generatePlan(runs)).not.toThrow();
    });

    it('caps the first long run at the stated longest run, never below an easy run', () => {
      const plan = (longestRunKm: number) =>
        generatePlan({ ...bench, fitness: { ...bench.fitness, longestRunKm } });
      const firstLong = (p: ReturnType<typeof generatePlan>) =>
        weekOf(p, 1).sessions.find(
          (s): s is RunSession => s.kind === 'run' && getTemplate(s.templateId).role === 'long',
        )?.estimatedDurationS;
      const shortestEasy = (p: ReturnType<typeof generatePlan>) =>
        Math.min(
          ...p.weeks
            .flatMap((w) => w.sessions)
            .filter((s): s is RunSession => s.kind === 'run' && s.templateId === 'easy')
            .map((s) => s.estimatedDurationS),
        );
      const zero = plan(0);
      expect(firstLong(zero)).toBeGreaterThanOrEqual(shortestEasy(zero));
      expect(firstLong(zero)).toBeLessThan(MIN_EASY_RUN_S[bench.runner.level] + 150);
      expect(plan(1e-9).weeks).toEqual(zero.weeks);
    });

    it('ignores a short longest run stated before the run/walk weeks of a beginner', () => {
      const beginner = (longestRunKm?: number): RaceRequest => ({
        ...bench,
        startDate: '2027-01-04',
        runner: {
          ...bench.runner,
          level: 1,
          runsPerWeek: 3,
          availableDays: ['thu', 'sat', 'sun'],
          longRunDay: 'sun',
          canRunContinuouslyMinutes: 2,
        },
        fitness: { results: [], ...(longestRunKm === undefined ? {} : { longestRunKm }) },
        race: { date: '2027-05-02', distance: '10k', elevation: 'flat' },
      });
      const stated = generatePlan(beginner(2));
      expect(stated.weeks.some((w) => w.phase === 'runWalk')).toBe(true);
      expect(stated.weeks).toEqual(generatePlan(beginner()).weeks);
    });

    it('ignores a longest run stated before the run/walk weeks', () => {
      const unstated = { ...twoRunMarathon.fitness, longestRunKm: undefined };
      expect(generatePlan(twoRunMarathon).weeks).toEqual(
        generatePlan({ ...twoRunMarathon, fitness: unstated }).weeks,
      );
    });
  });

  it('leaves the week before a Monday race empty when its rest days take every run day', () => {
    const plan = generatePlan({
      kind: 'race',
      startDate: '2027-01-07',
      runner: {
        level: 4,
        runsPerWeek: 2,
        availableDays: ['sat', 'sun'],
        longRunDay: 'sat',
        injuryHistory: false,
      },
      fitness: {
        results: [{ distanceM: 10_000, timeS: 5158, date: '2026-12-28' }],
        weeklyVolumeKm: 38,
      },
      style: { volume: 'steady', difficulty: 'balanced' },
      strength: {
        enabled: false,
        sessionsPerWeek: 2,
        availableDays: ['wed', 'thu'],
        legDay: 'withHardRuns',
        focus: 'overall',
        minutes: 45,
        equipment: 'gym',
      },
      race: { date: '2027-03-15', distance: 'marathon', elevation: 'flat' },
    });
    const preRace = plan.weeks.at(-2) as Week;
    expect(preRace.phase).toBe('taper');
    expect(preRace.sessions).toEqual([]);
    // The same week on Friday to Sunday keeps Friday and holds its taper volume
    const withFriday = generatePlan({
      ...plan.request,
      runner: { ...plan.request.runner, availableDays: ['fri', 'sat', 'sun'] },
    } as PlanRequest);
    expect((withFriday.weeks.at(-2) as Week).plannedDurationS).toBeGreaterThan(0);
  });

  it('lets the week before a Monday race fall short when its rest days take some run days', () => {
    // Friday alone cannot hold the taper volume: one easy run is capped at the level maximum
    const plan = generatePlan({
      kind: 'race',
      startDate: '2027-01-07',
      runner: {
        level: 4,
        runsPerWeek: 3,
        availableDays: ['fri', 'sat', 'sun'],
        longRunDay: 'sun',
        injuryHistory: true,
      },
      fitness: {
        results: [{ distanceM: 5000, timeS: 2070, date: '2026-12-28' }],
        weeklyVolumeKm: 32,
        longestRunKm: 12,
      },
      style: { volume: 'progressive', difficulty: 'challenging' },
      strength: {
        enabled: false,
        sessionsPerWeek: 0,
        availableDays: [],
        legDay: 'separate',
        focus: 'overall',
        minutes: 45,
        equipment: 'gym',
      },
      race: { date: '2027-05-10', distance: 'half', elevation: 'flat' },
    });
    const preRace = plan.weeks.at(-2) as Week;
    expect(preRace.sessions.map((s) => weekdayOf(s.date))).toEqual(['fri']);
    expect(preRace.plannedDurationS).toBe(MAX_EASY_RUN_S[4]);
  });

  it("lets a level-1 runner's easy runs go down to 15 minutes", () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 1 },
      fitness: { results: [] },
      race: { date: '2027-02-14', distance: '10k', elevation: 'flat' },
    });
    const easy = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && s.templateId === 'easy')
      .map((s) => s.estimatedDurationS);
    expect(Math.min(...easy)).toBe(15 * 60);
  });

  it('keeps only a floor-length shakeout when the race leaves less than one easy run under the ceiling', () => {
    const plan = generatePlan({
      ...bench,
      runner: {
        ...bench.runner,
        level: 1,
        runsPerWeek: 3,
        availableDays: ['thu', 'sat', 'sun'],
        longRunDay: 'sun',
      },
      fitness: { results: [] },
      race: { date: addDays(bench.startDate, 7 * 7 + 6), distance: '5k', elevation: 'flat' },
    });
    const raceWeek = plan.weeks.at(-1) as Week;
    const reference = plan.weeks.filter((w) => w.phase === 'peak' && !w.isCutback).at(-1) as Week;
    const ceilingS = (TAPER_FACTORS[1]?.[0] ?? NaN) * reference.plannedDurationS;
    const race = raceWeek.sessions.find((s) => s.kind === 'race');
    const raceS = race?.kind === 'race' ? race.targetTimeS : NaN;
    expect(raceS).toBeLessThan(ceilingS);
    expect(ceilingS).toBeLessThan(raceS + MIN_EASY_RUN_S[1]);
    const runs = raceWeek.sessions.filter((s) => s.kind === 'run');
    expect(runs.map((s) => [s.templateId, s.estimatedDurationS])).toEqual([
      ['easy', MIN_EASY_RUN_S[1]],
    ]);
  });

  it('rotates strides, light fartlek and hill sprints through the base weeks of a race plan', () => {
    const plan = generatePlan({
      ...bench,
      race: { ...bench.race, date: addDays(bench.startDate, 7 * 15 + 6) },
    });
    const variants: readonly string[] = BASE_EASY_VARIANTS;
    const base = plan.weeks.filter((w) => w.phase === 'base');
    expect(base.length).toBeGreaterThanOrEqual(3);
    const picked = base.map((w) =>
      w.sessions.flatMap((s) => (s.kind === 'run' && variants.includes(s.templateId) ? [s] : [])),
    );
    expect(picked.every((ids) => ids.length === 1)).toBe(true);
    expect(new Set(picked.flat().map((s) => s.templateId))).toEqual(new Set(variants));
    expect(picked.flat().every((s) => !s.quality)).toBe(true);
  });

  describe('before an early-week race', () => {
    it('rests the two days before a Monday race, even in the week before', () => {
      expect(raceDayRoles('2027-01-25', ['tue', 'thu', 'fri', 'sun'], '2027-01-18')).toEqual({
        fri: 'easy',
        sat: 'rest',
        sun: 'rest',
      });
    });

    it('rests the Sunday and Monday before a Tuesday race', () => {
      expect(raceDayRoles('2027-01-26', ['mon', 'sat'], '2027-01-18')).toEqual({
        sat: 'easy',
        sun: 'rest',
      });
      expect(raceDayRoles('2027-01-26', ['mon', 'sat'], '2027-01-25')).toMatchObject({
        mon: 'rest',
        tue: 'race',
      });
    });

    it('moves the long run off a Sunday long-run day before a Monday race', () => {
      const req: RaceRequest = {
        ...bench,
        runner: { ...bench.runner, availableDays: ['tue', 'thu', 'sat', 'sun'], longRunDay: 'sun' },
        race: { date: '2027-01-25', distance: '10k', elevation: 'flat' },
      };
      const { frame } = layoutFrame(req, '2027-01-18', 9, 'peak', undefined, false, undefined, {
        difficulty: req.style.difficulty,
      });
      expect(frame.roles.sun).toBe('rest');
      expect(frame.roles.sat).toBe('rest');
      expect(Object.values(frame.roles)).toContain('long');
    });
  });

  describe('quality that cannot fit the week', () => {
    const { profile } = buildProfile(bench);
    const build = (template: Template): RunSession =>
      buildRunSession({
        template,
        date: '2026-12-03',
        slot: 1,
        targetS: 1800,
        progress: 0,
        isCutback: false,
        profile,
        why: [],
        unit: 'km',
      });
    const alternatives = ['cruise-1k', 'reps-200', 'intervals-1200'].map((id) =>
      getTemplate(id as Template['id']),
    );
    const shortest = Math.min(...alternatives.map((t) => build(t).estimatedDurationS));

    it('swaps in the shortest alternative that fits', () => {
      const big = getTemplate('intervals-1200');
      expect(build(big).estimatedDurationS).toBeGreaterThan(shortest);
      const fitted = fitQuality(build, big, alternatives, shortest);
      expect(fitted?.estimatedDurationS).toBe(shortest);
      expect(fitted?.templateId).not.toBe('intervals-1200');
    });

    it('gives up when nothing fits, so the slot becomes an easy run', () => {
      expect(
        fitQuality(build, getTemplate('reps-200'), alternatives, shortest - 1),
      ).toBeUndefined();
    });

    it('turns the slot into an easy run and says so', () => {
      const plan = generatePlan({
        ...bench,
        runner: { ...bench.runner, level: 2 },
        fitness: { results: [] },
        race: { date: '2027-01-31', distance: '5k', elevation: 'flat' },
      });
      const fitted = plan.warnings.filter((w) => w.code === 'QUALITY_FIT_TO_WEEK');
      expect(fitted.length).toBeGreaterThan(0);
      for (const r of fitted) {
        if (r.code === 'QUALITY_FIT_TO_WEEK') expect(r.params.to).toBeLessThan(r.params.from);
      }
      expect(plan.warnings.some((w) => w.code === 'QUALITY_REDUCED')).toBe(false);
      const build = plan.weeks.filter((w) => w.phase === 'build' && !w.isCutback);
      const thursdays = build.flatMap((w) =>
        w.sessions.filter((x) => x.kind === 'run' && weekdayOf(x.date) === 'thu'),
      );
      expect(thursdays.some((x) => x.kind === 'run' && x.templateId === 'easy')).toBe(true);
    });
  });

  it('tapers the full week before a Monday race and leaves the race week to the race', () => {
    const plan = generatePlan({
      ...bench,
      race: { date: '2027-01-25', distance: '10k', elevation: 'flat' },
    });
    const raceWeek = plan.weeks.at(-1) as Week;
    const before = plan.weeks.at(-2) as Week;
    expect(raceWeek.sessions.filter((x) => x.kind !== 'strength').map((x) => x.kind)).toEqual([
      'race',
    ]);
    expect(before.phase).toBe('taper');
    const loaded = plan.weeks.filter(
      (w) => ['build', 'peak'].includes(w.phase) && !w.isCutback && w.index < before.index,
    );
    const reference = loaded.at(-1) as Week;
    expect(before.plannedDurationS / reference.plannedDurationS).toBeCloseTo(0.5, 1);
  });

  it('fills race week up to the taper factor, race included', () => {
    const plan = generatePlan(benchmarkRequest());
    expect(weekOf(plan, 9).plannedDurationS / weekOf(plan, 7).plannedDurationS).toBeCloseTo(0.5, 1);
  });

  it('gives a race week the race outweighs only short easy runs before the race', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 3 },
      fitness: { results: [] },
      race: { date: '2027-03-28', distance: 'marathon', elevation: 'flat' },
    });
    const raceWeek = plan.weeks.at(-1) as Week;
    const runs = raceWeek.sessions.filter((s): s is RunSession => s.kind === 'run');
    expect(runs.length).toBeGreaterThan(0);
    for (const s of runs) {
      expect(s.templateId).toBe('easy');
      expect(s.estimatedDurationS).toBeLessThanOrEqual(MIN_EASY_RUN_S[3] + 150);
    }
  });

  describe('when the run days cannot hold the volume', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 5 },
      fitness: { results: [] },
      race: { date: '2027-01-31', distance: '5k', elevation: 'flat' },
    });
    const runs = plan.weeks.flatMap((w) =>
      w.sessions.filter((s): s is RunSession => s.kind === 'run'),
    );

    it('keeps easy runs within the level maximum', () => {
      const easy = runs.filter((s) => s.templateId === 'easy');
      // Easy goals round to 500 m, up to half a step over the planned length
      for (const s of easy)
        expect(s.estimatedDurationS).toBeLessThanOrEqual(MAX_EASY_RUN_S[5] + 150);
    });

    it('tells the runner that another run day would raise the volume', () => {
      expect(plan.warnings).toContainEqual({
        code: 'VOLUME_LIMITED_BY_RUNS',
        params: { runsPerWeek: 4 },
      });
    });
  });

  describe('in weeks too small for every run', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 1 },
      fitness: { results: [] },
      race: { date: '2027-02-14', distance: '10k', elevation: 'flat' },
    });

    it('drops runs rather than going under the easy floor, and says so', () => {
      const reduced = plan.warnings.filter((w) => w.code === 'RUNS_REDUCED');
      expect(reduced.length).toBeGreaterThan(0);
      for (const r of reduced) {
        if (r.code === 'RUNS_REDUCED') expect(r.params.to).toBeLessThan(r.params.from);
      }
      const easy = plan.weeks
        .flatMap((w) => w.sessions)
        .filter((s): s is RunSession => s.kind === 'run' && s.templateId === 'easy');
      for (const s of easy) expect(s.estimatedDurationS).toBeGreaterThanOrEqual(MIN_EASY_RUN_S[1]);
    });
  });

  it('skips a time trial that fits no week, and says so', () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 1 },
      fitness: { results: [] },
      race: { date: '2027-02-25', distance: 'half', elevation: 'flat' },
    });
    const trials = plan.weeks.flatMap((w) =>
      w.sessions.filter((s) => s.kind === 'run' && s.templateId === 'time-trial-5k'),
    );
    expect(trials).toEqual([]);
    expect(plan.warnings).toContainEqual({ code: 'TIME_TRIAL_SKIPPED', params: { week: 3 } });
  });

  describe('time trial placement', () => {
    const roles = {
      mon: 'long',
      tue: 'easy',
      wed: 'rest',
      thu: 'quality',
      fri: 'rest',
      sat: 'easy',
      sun: 'rest',
    } as const;
    const frame = (index: number, phase: WeekFrame['phase'], isCutback: boolean): WeekFrame => ({
      index,
      startDate: '2026-11-23',
      phase,
      volume: { targetS: 10000, longRunS: 3000, isCutback },
      roles,
      isRaceWeek: false,
    });
    const frames = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => frame(i, 'build', i % 4 === 0));
    const { profile } = buildProfile(bench);

    it('moves to the next eligible cutback week when the first cannot hold it', () => {
      expect(timeTrialWeek(frames, profile, (f) => f.index !== 4)).toEqual({
        index: 8,
        reason: { code: 'TIME_TRIAL_RECALIBRATE' },
      });
    });

    it('needs 3 loaded weeks before the cutback and a build week after it', () => {
      // Week 3 is a cutback after 2 loaded weeks; week 7 one before peak
      const shaped = [1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
        frame(i, i === 8 ? 'peak' : 'build', i === 3 || i === 7),
      );
      expect(timeTrialWeek(shaped, profile, () => true)).toBeUndefined();
    });

    it('is skipped when no eligible week can hold it', () => {
      expect(timeTrialWeek(frames, profile, () => false)).toEqual({
        skipped: { code: 'TIME_TRIAL_SKIPPED', params: { week: 4 } },
      });
    });
  });

  describe('for other runner shapes', () => {
    const shaped = (
      level: Level,
      availableDays: Weekday[],
      longRunDay: Weekday,
      fitness: RaceRequest['fitness'],
      race: RaceRequest['race'],
    ): RaceRequest => ({
      ...bench,
      runner: {
        ...bench.runner,
        level,
        runsPerWeek: availableDays.length,
        availableDays,
        longRunDay,
      },
      fitness,
      race,
    });
    const result5k = (timeS: number) => [{ distanceM: 5000, timeS, date: '2026-11-15' }];
    const runsOf = (w: Week) => w.sessions.filter((s): s is RunSession => s.kind === 'run');

    it("keeps a week's easy runs within one rounding step of each other", () => {
      // Equal easy runs of 31.75 and 33 min all rounded to 30 and 35, so week 2 outgrew week 1
      const plan = generatePlan(
        shaped(
          2,
          ['mon', 'tue', 'thu', 'sat', 'sun'],
          'sun',
          {
            results: result5k(1800),
            weeklyVolumeKm: 40,
          },
          { date: '2027-02-25', distance: '10k', elevation: 'flat' },
        ),
      );
      for (const w of plan.weeks) {
        const easy = runsOf(w)
          .filter((s) => s.templateId === 'easy')
          .map((s) => s.estimatedDurationS);
        if (easy.length > 1) expect(Math.max(...easy) - Math.min(...easy)).toBeLessThanOrEqual(300);
      }
    });

    it('gives the one run left before a race only the easy floor', () => {
      const plan = generatePlan(
        shaped(
          2,
          ['mon', 'tue', 'thu', 'sat', 'sun'],
          'sun',
          {
            results: result5k(1800),
            weeklyVolumeKm: 40,
          },
          { date: '2027-02-25', distance: '10k', elevation: 'flat' },
        ),
      );
      const runs = runsOf(plan.weeks.at(-1) as Week);
      expect(runs).toHaveLength(1);
      expect(runs[0]?.estimatedDurationS).toBeLessThanOrEqual(MIN_EASY_RUN_S[2] + 150);
    });

    it('keeps only a short shakeout when the race and one easy run outweigh the race-week taper', () => {
      const plan = generatePlan(
        shaped(
          1,
          ['mon', 'tue', 'thu', 'sat'],
          'sat',
          {
            results: result5k(1500),
            weeklyVolumeKm: 15,
          },
          { date: '2027-01-31', distance: '10k', elevation: 'flat' },
        ),
      );
      const runs = runsOf(plan.weeks.at(-1) as Week);
      expect(runs.map((s) => s.templateId)).toEqual(['easy']);
      expect(runs[0]?.date).toBe('2027-01-28');
    });

    it('keeps a hard day off the Monday after a Sunday long run, across the week edge', () => {
      const plan = generatePlan(
        shaped(
          1,
          ['mon', 'tue', 'thu', 'sat', 'sun'],
          'sun',
          {
            results: [],
            weeklyVolumeKm: 25,
          },
          { date: '2027-01-15', distance: '5k', elevation: 'flat' },
        ),
      );
      const monday = plan.weeks.flatMap(runsOf).find((s) => s.date === '2027-01-11');
      expect(monday?.templateId).toBe('easy');
    });

    it('keeps a long run whose segments round up within the level cap', () => {
      const plan = generatePlan(
        shaped(
          2,
          ['mon', 'tue', 'thu', 'sat', 'sun'],
          'sun',
          {
            results: result5k(1800),
            weeklyVolumeKm: 50,
          },
          { date: '2027-02-22', distance: 'half', elevation: 'flat' },
        ),
      );
      for (const s of plan.weeks.flatMap(runsOf)) {
        expect(s.estimatedDurationS).toBeLessThanOrEqual(LEVEL_LIMITS[2].longRunCapMin * 60);
      }
    });

    it('keeps a multi-segment long run within half a rounding step of its target', () => {
      // A 20.75 min long-fast-finish rounded each segment up to 25 min, half of a 50 min week
      const plan = generatePlan(
        shaped(
          3,
          ['tue', 'thu', 'sat'],
          'sat',
          { results: result5k(1950), weeklyVolumeKm: 5 },
          {
            date: '2027-01-11',
            distance: '10k',
            elevation: 'flat',
          },
        ),
      );
      expect(plan.weeks).toHaveLength(8);
    });

    it('keeps a run whose floor overshoots the week by less than its rounding', () => {
      // Taper week 10: 4091 s, long 1718 s; two more runs average 1186 s against a 1200 s floor
      const plan = generatePlan(
        shaped(
          3,
          ['tue', 'thu', 'sat'],
          'sat',
          { results: [], weeklyVolumeKm: 10 },
          {
            date: '2027-02-08',
            distance: 'half',
            elevation: 'flat',
          },
        ),
      );
      expect(runsOf(plan.weeks[9] as Week)).toHaveLength(3);
    });

    it('raises a start volume below what the runs need at the easy floor, and says so', () => {
      const plan = generatePlan(
        shaped(
          4,
          ['tue', 'thu', 'sat'],
          'sat',
          { results: [], weeklyVolumeKm: 5 },
          {
            date: '2026-12-28',
            distance: '5k',
            elevation: 'flat',
          },
        ),
      );
      expect(plan.weeks[0]?.plannedDurationS).toBeGreaterThanOrEqual(3 * MIN_EASY_RUN_S[4] - 450);
      const raised = plan.warnings.find((w) => w.code === 'START_VOLUME_RAISED');
      expect(raised).toMatchObject({ params: { fromKm: 5, stated: true } });
      expect(raised?.code === 'START_VOLUME_RAISED' && raised.params.toKm).toBeGreaterThan(5);
    });

    it('quotes the level default, not a stated volume, when the runner gave none', () => {
      const days: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
      const plan = generatePlan(
        shaped(1, days, 'sun', { results: [] }, { ...bench.race, distance: '5k' }),
      );
      const raised = plan.warnings.find((w) => w.code === 'START_VOLUME_RAISED');
      expect(raised).toMatchObject({
        params: { fromKm: LEVEL_LIMITS[1].defaultStartKm, stated: false },
      });
    });

    it('does not report a raise that stays within the volume the runner gave', () => {
      const req = shaped(4, ['tue', 'thu', 'sat'], 'sat', { results: [] }, bench.race);
      const pace = buildProfile(req).profile.conversionPace ?? NaN;
      // The runs need 95% of the stated volume: more than the 90% start, less than stated
      const weeklyVolumeKm = (3 * MIN_EASY_RUN_S[4]) / pace / 0.95;
      const plan = generatePlan({ ...req, fitness: { results: [], weeklyVolumeKm } });
      expect(plan.warnings.map((w) => w.code)).not.toContain('START_VOLUME_RAISED');
    });

    describe('in a small week', () => {
      const roles = (
        level: Level,
        days: Weekday[],
        race: RaceRequest['race'],
        start: IsoDate,
        phase: PhaseName,
        volume: WeekVolume,
      ) => {
        const req = shaped(level, days, days.at(-1) as Weekday, { results: [] }, race);
        const { frame } = layoutFrame(req, start, 5, phase, volume, false, undefined, {
          difficulty: req.style.difficulty,
        });
        return Object.values(frame.roles).filter((r) => r !== 'rest');
      };

      it('drops a run when the floors would overshoot the week by more than half a rounding step', () => {
        // 3616 s with a 1351 s long run; three more 900 s runs would make 4051 s
        const race = { date: '2027-02-22', distance: '5k', elevation: 'flat' } as const;
        const volume = { targetS: 3616, longRunS: 1351, isCutback: false };
        expect(
          roles(1, ['mon', 'tue', 'thu', 'sat'], race, '2026-12-21', 'base', volume),
        ).toHaveLength(3);
      });

      it('keeps an easy run beside the long run when a week shrinks to two runs', () => {
        const race = { date: '2027-02-08', distance: 'half', elevation: 'flat' } as const;
        const volume = { targetS: 3577, longRunS: 1502, isCutback: false };
        expect(roles(4, ['tue', 'thu', 'sat'], race, '2027-01-25', 'taper', volume).sort()).toEqual(
          ['easy', 'long'],
        );
      });

      it('needs no long-run day in a taper week without a long run', () => {
        // 1821 s; a long-run day held as an easy run would force two 1200 s runs
        const race = { date: '2027-01-11', distance: '5k', elevation: 'flat' } as const;
        const volume = { targetS: 1821, longRunS: 0, isCutback: false };
        expect(
          roles(5, ['mon', 'wed', 'fri', 'sun'], race, '2027-01-04', 'taper', volume),
        ).toHaveLength(1);
      });
    });

    it('drops no more runs than the long run and fixed days need before an early-week race', () => {
      const plan = generatePlan(
        shaped(
          3,
          ['tue', 'thu', 'sun'],
          'sun',
          { results: [], weeklyVolumeKm: 10 },
          { date: '2027-01-13', distance: '5k', elevation: 'flat' },
        ),
      );
      expect(runsOf(weekOf(plan, 7))).toHaveLength(2);
      expect(plan.warnings).toContainEqual({
        code: 'RUNS_REDUCED',
        params: { from: 3, to: 2, week: 7 },
      });
      expect(weekOf(plan, 8).sessions.map((s) => s.kind)).toEqual(['race']);
    });
  });
});

describe('generatePlan strength across weeks', () => {
  const withDays = (days: Weekday[], longRunDay: Weekday, strengthDay: Weekday) =>
    generatePlan({
      ...bench,
      runner: { ...bench.runner, availableDays: days, longRunDay, runsPerWeek: days.length },
      strength: {
        enabled: true,
        sessionsPerWeek: 1,
        availableDays: [strengthDay],
        legDay: 'separate',
        focus: 'overall',
        minutes: 45,
        equipment: 'gym',
      },
    });
  const sessionsOn = (plan: ReturnType<typeof generatePlan>, date: IsoDate) =>
    plan.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const isLower = (s: Session) =>
    s.kind === 'strength' && (s.type === 'lower' || s.type === 'full');
  const isHardRun = (s: Session) =>
    s.kind === 'race' || (s.kind === 'run' && getTemplate(s.templateId).role !== 'easy');

  it('keeps lower-body work off the Monday after a Sunday long run', () => {
    const plan = withDays(['tue', 'thu', 'sat', 'sun'], 'sun', 'mon');
    const mondays = plan.weeks.flatMap((w) =>
      w.sessions.filter((s) => s.kind === 'strength' && weekdayOf(s.date) === 'mon'),
    );
    const afterLong = mondays.filter((s) =>
      sessionsOn(plan, addDays(s.date, -1)).some(
        (x) => x.kind === 'run' && getTemplate(x.templateId).role === 'long',
      ),
    );
    // Light weeks would allow lower work on Monday but for the long run the day before
    expect(afterLong.some((s) => s.kind === 'strength' && s.intensity === 'light')).toBe(true);
    expect(afterLong.filter(isLower)).toEqual([]);
  });

  it('keeps moderate or heavy lower-body work off the Sunday before a Monday hard run', () => {
    const plan = withDays(['mon', 'wed', 'fri'], 'wed', 'sun');
    const sundays = plan.weeks.flatMap((w) =>
      w.sessions.filter((s) => s.kind === 'strength' && weekdayOf(s.date) === 'sun'),
    );
    const beforeHard = sundays.filter((s) => sessionsOn(plan, addDays(s.date, 1)).some(isHardRun));
    expect(beforeHard.length).toBeGreaterThan(0);
    for (const s of beforeHard.filter(isLower)) {
      expect(s.kind === 'strength' && s.intensity).toBe('light');
    }
    expect(beforeHard.some((s) => s.kind === 'strength' && s.intensity === 'moderate')).toBe(true);
  });

  it('makes strength one step lighter in a cutback week', () => {
    const plan = generatePlan(bench);
    const intensities = (index: number) =>
      weekOf(plan, index).sessions.flatMap((s) => (s.kind === 'strength' ? [s.intensity] : []));
    expect(weekOf(plan, 4).isCutback).toBe(true);
    expect(intensities(3).length).toBeGreaterThan(0);
    expect(new Set(intensities(3))).toEqual(new Set(['moderate']));
    expect(new Set(intensities(4))).toEqual(new Set(['light']));
  });
});

// Level limits are pinned as literals on purpose, so a table change shows up here
describe('generatePlan by level', () => {
  const DAYS: readonly Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const plan = (level: Level, runs: number, fitness: RaceRequest['fitness'], style = bench.style) =>
    generatePlan({
      ...bench,
      style,
      fitness,
      runner: {
        ...bench.runner,
        level,
        runsPerWeek: runs,
        availableDays: DAYS.slice(0, runs),
        longRunDay: DAYS[runs - 1] as Weekday,
      },
    });
  const firstWeekKm = (p: ReturnType<typeof generatePlan>): number =>
    weekOf(p, 1).plannedDurationS / (p.profile.conversionPace ?? NaN);

  it.each([
    [1, 15],
    [2, 25],
    [3, 40],
    [4, 60],
    [5, 90],
  ] as const)('starts a level-%i runner who runs a lot at %i km', (level, km) => {
    expect(firstWeekKm(plan(level, 7, { results: [], weeklyVolumeKm: 300 }))).toBeCloseTo(km, 0);
  });

  it.each([
    [1, 4, 8],
    [2, 6, 15],
    [3, 6, 25],
    [4, 6, 35],
    [5, 6, 50],
  ] as const)(
    'starts a level-%i runner on %i days who gave no volume at %i km',
    (level, runs, km) => {
      expect(firstWeekKm(plan(level, runs, { results: [] }))).toBeCloseTo(km, 0);
    },
  );

  it.each([
    [1, 28],
    [2, 33],
    [3, 38],
    [4, 45],
    [5, 52],
  ] as const)('estimates a level-%i runner without a result at VDOT %i', (level, vdot) => {
    const p = plan(level, 6, { results: [] });
    expect(p.profile).toMatchObject({ vdot, vdotEstimated: true });
  });

  it.each([
    [2, 1],
    [3, 2],
    [4, 2],
    [5, 2],
  ] as const)(
    'gives a challenging level-%i runner at most %i quality sessions a week',
    (level, most) => {
      const p = plan(
        level,
        6,
        { results: [], weeklyVolumeKm: 60 },
        { volume: 'progressive', difficulty: 'challenging' },
      );
      const counts = p.weeks.map(
        (w) => w.sessions.filter((s) => s.kind === 'run' && s.quality).length,
      );
      expect(Math.max(...counts)).toBe(most);
    },
  );
});

describe('generatePlan for plans without a race', () => {
  const common = {
    startDate: bench.startDate,
    runner: bench.runner,
    fitness: bench.fitness,
    style: bench.style,
    strength: bench.strength,
  };
  const runsOf = (w: Week) => w.sessions.filter((s): s is RunSession => s.kind === 'run');
  const stepsOf = (s: RunSession): Step[] =>
    [s.warmup, ...s.blocks.flatMap((b) => b.steps), s.cooldown].filter(
      (x): x is Step => x !== undefined,
    );
  const hasRunStep = (s: RunSession) => stepsOf(s).some((x) => x.kind === 'run');

  describe('run/walk', () => {
    const request: PlanRequest = {
      ...common,
      kind: 'runWalk',
      runner: { ...bench.runner, level: 1, canRunContinuouslyMinutes: 2 },
    };
    const plan = generatePlan(request);

    it("runs from the runner's first table row to 30 minutes of continuous running", () => {
      expect(plan.weeks.map((w) => w.index)).toEqual([1, 2, 3, 4, 5, 6, 7]);
      expect(plan.weeks.every((w) => w.phase === 'runWalk')).toBe(true);
      const last = runsOf(plan.weeks.at(-1) as Week).filter(hasRunStep);
      expect(last.length).toBeGreaterThan(0);
      for (const s of last) {
        const steps = s.blocks.flatMap((b) => b.steps);
        expect(steps.every((x) => x.kind === 'run')).toBe(true);
        expect(steps[0]?.goal).toMatchObject({ type: 'time' });
        expect(steps[0]?.goal.type === 'time' && steps[0].goal.seconds).toBeGreaterThanOrEqual(
          1800,
        );
      }
    });

    it('runs at most three times a week, the longer session on the long-run day', () => {
      for (const w of plan.weeks) {
        const running = runsOf(w).filter(hasRunStep);
        expect(running.length).toBeLessThanOrEqual(3);
        const longest = running.reduce((a, b) =>
          b.estimatedDurationS > a.estimatedDurationS ? b : a,
        );
        expect(weekdayOf(longest.date)).toBe(bench.runner.longRunDay);
      }
    });

    it('adds a 30-minute easy walk as a fourth session', () => {
      for (const w of plan.weeks) {
        const walks = runsOf(w).filter((s) => !hasRunStep(s));
        expect(walks).toHaveLength(1);
        expect(walks[0]?.effort).toBe(1);
        expect(walks[0]?.estimatedDurationS).toBe(1800);
        expect(bench.runner.availableDays).toContain(weekdayOf(walks[0]?.date ?? ''));
      }
    });

    it('prescribes effort and heart rate only, never a pace', () => {
      expect(plan.profile.paces).toBeUndefined();
      for (const s of plan.weeks.flatMap(runsOf)) {
        for (const x of stepsOf(s)) {
          expect(x.target.pace).toBeUndefined();
          expect(x.target.paceCeiling).toBeUndefined();
        }
      }
      expect(plan.weeks.flatMap(runsOf).some((s) => s.templateId === 'time-trial-5k')).toBe(false);
    });

    it("suggests a 12-week base plan at the level's starting volume next", () => {
      expect(plan.nextPlan).toMatchObject({
        kind: 'base',
        startDate: addDays((plan.weeks.at(-1) as Week).startDate, 7),
        base: { ceilingKm: LEVEL_LIMITS[1].defaultStartKm, weeks: 12 },
      });
      expect(validateRequest(plan.nextPlan)).toEqual(plan.nextPlan);
    });

    it('spreads its running sessions over non-consecutive days', () => {
      for (const w of plan.weeks) {
        const days = runsOf(w)
          .filter(hasRunStep)
          .map((s) => s.date)
          .sort();
        days.slice(1).forEach((d, i) => expect(d).not.toBe(addDays(days[i] ?? '', 1)));
      }
    });
  });

  describe('base', () => {
    const request: PlanRequest = {
      ...common,
      kind: 'base',
      runner: { ...bench.runner, level: 3 },
      base: { ceilingKm: 40 },
    };
    const plan = generatePlan(request);
    const variants = ['easy-strides', 'fartlek-light', 'hill-sprints'];

    it('runs 12 base weeks when open-ended', () => {
      expect(plan.openEnded).toBe(true);
      expect(plan.weeks.map((w) => w.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(plan.phases).toEqual([{ name: 'base', startWeek: 1, endWeek: 12 }]);
    });

    it('has no quality sessions besides a 5K time trial in every cutback week', () => {
      const trials = plan.weeks.filter((w) =>
        runsOf(w).some((s) => s.templateId === 'time-trial-5k'),
      );
      expect(trials.map((w) => w.index)).toEqual([4, 8, 12]);
      expect(trials.every((w) => w.isCutback)).toBe(true);
      const quality = plan.weeks.flatMap(runsOf).filter((s) => s.quality);
      expect(quality.every((s) => s.templateId === 'time-trial-5k')).toBe(true);
    });

    it('grows to the ceiling and holds there', () => {
      const km = plan.weeks.map((w) => (w.plannedDistanceM ?? Infinity) / 1000);
      expect(Math.max(...km)).toBeLessThanOrEqual(40);
      expect(Math.max(...km)).toBeGreaterThan(38);
    });

    it('rotates strides, light fartlek and hill sprints through one easy day a week', () => {
      const picked = plan.weeks.map((w) =>
        runsOf(w)
          .filter((s) => variants.includes(s.templateId))
          .map((s) => s.templateId),
      );
      expect(picked.every((ids) => ids.length === 1)).toBe(true);
      expect(picked.slice(0, 3).flat().sort()).toEqual([...variants].sort());
      expect(picked.flat().every((id) => variants.includes(id))).toBe(true);
    });

    it('gives a level-1 runner only the variant open to that level', () => {
      const level1 = generatePlan({ ...request, runner: { ...bench.runner, level: 1 } });
      const ids = level1.weeks.flatMap(runsOf).map((s) => s.templateId);
      expect(ids).toContain('fartlek-light');
      expect(ids).not.toContain('easy-strides');
      expect(ids).not.toContain('hill-sprints');
    });

    it('places lower-body strength in loaded weeks without a quality day', () => {
      expect(bench.strength.legDay).toBe('withHardRuns');
      for (const w of plan.weeks.filter((x) => !x.isCutback)) {
        expect(w.sessions.some((s) => s.kind === 'strength' && s.type === 'lower')).toBe(true);
      }
      expect(plan.warnings.some((r) => r.code === 'STRENGTH_DOWNGRADED')).toBe(false);
    });

    it('plans a year of base weeks from the last start year it accepts', () => {
      const plan = generatePlan({
        ...request,
        startDate: '9000-12-25',
        base: { ceilingKm: 30, weeks: 52 },
      });
      expect(plan.weeks.at(-1)?.startDate.startsWith('9001-')).toBe(true);
    });

    it('runs the stated number of weeks when given', () => {
      const fixed = generatePlan({ ...request, base: { ceilingKm: 40, weeks: 8 } });
      expect(fixed.openEnded).toBe(false);
      expect(fixed.weeks).toHaveLength(8);
    });

    it('raises a ceiling below what the runs need at the easy floor, and says so', () => {
      // 5 km a week is 42 minutes at level 1: under three 15-minute runs
      const small = generatePlan({
        ...request,
        runner: {
          ...bench.runner,
          level: 1,
          runsPerWeek: 3,
          availableDays: ['tue', 'thu', 'sat'],
          longRunDay: 'sat',
        },
        fitness: { results: [] },
        base: { ceilingKm: 5 },
      });
      expect(small.warnings).toContainEqual({
        code: 'START_VOLUME_RAISED',
        params: { fromKm: 5, toKm: 5.6, stated: true },
      });
      expect(runsOf(small.weeks[0] as Week)).toHaveLength(3);
    });

    it('holds the ceiling only as far as the long run keeps within its share', () => {
      // Week 11: a 20 min long run and a 20 min fartlek made 5.02 km; easing the fartlek to
      // 15 min would leave the long run 0.57 of the week
      const twoRuns = {
        ...request,
        runner: {
          ...bench.runner,
          level: 1,
          runsPerWeek: 2,
          availableDays: ['wed', 'sat'],
          longRunDay: 'sat',
        },
        fitness: { results: [] },
        base: { ceilingKm: 5 },
      } as const;
      const plan2 = generatePlan(twoRuns);
      const { profile } = buildProfile(validateRequest(twoRuns));
      // One rounding step of a time-planned week, in metres at the conversion pace
      const stepM = (300 / (profile.conversionPace ?? 1)) * 1000;
      for (const w of plan2.weeks) {
        expect(w.plannedDistanceM ?? 0).toBeLessThanOrEqual(5000 + stepM);
        const long = runsOf(w).find((s) => getTemplate(s.templateId).role === 'long');
        // The long run rounds up by up to half a step (150 s), as checkPlan allows
        const share = ((long?.estimatedDurationS ?? 150) - 150) / w.plannedDurationS;
        expect(share).toBeLessThanOrEqual(LEVEL_LIMITS[1].longRunShareCap + 0.02);
      }
    });

    it('holds a 2-run plan whose variants would otherwise overrun their target', () => {
      // Hill sprints ran 100 s over a 3000 s target, so week 6 grew from 4200 s to 4900 s
      const twoRuns = {
        ...request,
        runner: {
          ...bench.runner,
          level: 2,
          runsPerWeek: 2,
          availableDays: ['wed', 'sat'],
          longRunDay: 'sat',
        },
        fitness: { ...bench.fitness, weeklyVolumeKm: 10 },
        style: { ...bench.style, volume: 'progressive' },
        base: { ceilingKm: 15 },
      } as const;
      expect(() => generatePlan(twoRuns)).not.toThrow();
    });

    it('keeps the time trial in every cutback week of a 2-run plan', () => {
      const twoRuns = generatePlan({
        ...request,
        runner: {
          ...bench.runner,
          runsPerWeek: 2,
          availableDays: ['wed', 'sat'],
          longRunDay: 'sat',
        },
      });
      const cutbacks = twoRuns.weeks.filter((w) => w.isCutback);
      expect(cutbacks.map((w) => w.index)).toEqual([4, 8, 12]);
      for (const w of cutbacks) {
        expect(runsOf(w).some((s) => s.templateId === 'time-trial-5k')).toBe(true);
      }
    });

    it('drops easy runs to make room for the time trial in a 5-run plan', () => {
      const fiveRuns = generatePlan({
        ...request,
        runner: {
          ...bench.runner,
          level: 3,
          runsPerWeek: 5,
          availableDays: ['mon', 'tue', 'thu', 'sat', 'sun'],
          longRunDay: 'sun',
        },
        fitness: { results: [] },
      });
      for (const w of fiveRuns.weeks.filter((x) => x.isCutback)) {
        expect(runsOf(w).some((s) => s.templateId === 'time-trial-5k')).toBe(true);
      }
      expect(fiveRuns.warnings.some((r) => r.code === 'TIME_TRIAL_SKIPPED')).toBe(false);
    });

    it('extends an open-ended plan to a longer horizon', () => {
      expect(generateWithHorizon(request, 16).weeks).toHaveLength(16);
    });
  });

  describe('recovery', () => {
    const raceDate = '2027-01-24';
    const request = (distance: '5k' | 'marathon'): PlanRequest => ({
      ...common,
      kind: 'recovery',
      startDate: addDays(raceDate, 1),
      recoveringFrom: { distance, date: raceDate },
    });
    const plan = generatePlan(request('marathon'));
    const runs = plan.weeks.flatMap(runsOf);

    it('lasts three weeks after a marathon and one after a 5K', () => {
      expect(plan.weeks).toHaveLength(3);
      expect(plan.weeks.every((w) => w.phase === 'recovery')).toBe(true);
      expect(generatePlan(request('5k')).weeks).toHaveLength(1);
    });

    it('keeps the first days after the race free of every session', () => {
      for (const [distance, days] of [
        ['marathon', 3],
        ['5k', 2],
      ] as const) {
        const sessions = generatePlan(request(distance)).weeks.flatMap((w) => w.sessions);
        const first = sessions.map((s) => s.date).sort()[0];
        expect(first && first > addDays(raceDate, days)).toBe(true);
      }
    });

    it('runs only easy and recovery runs, with strides in the last week alone', () => {
      expect(runs.some((s) => s.quality)).toBe(false);
      expect(runs.some((s) => getTemplate(s.templateId).role === 'long')).toBe(false);
      expect(runs.some((s) => s.templateId === 'recovery-run')).toBe(true);
      expect(runs.some((s) => s.templateId === 'easy')).toBe(true);
      // The one exemption from the effort cap: the strides session of the last week
      const lastWeek = plan.weeks.at(-1) as Week;
      for (const w of plan.weeks) {
        for (const s of runsOf(w)) {
          const lastWeekStrides = w === lastWeek && s.templateId === RECOVERY_LAST_WEEK_STRIDES;
          if (lastWeekStrides) continue;
          expect(['easy', 'recovery-run']).toContain(s.templateId);
          expect(s.effort).toBeLessThanOrEqual(RECOVERY_MAX_EFFORT);
        }
      }
      const strides = plan.weeks.filter((w) =>
        runsOf(w).some((s) => s.templateId === RECOVERY_LAST_WEEK_STRIDES),
      );
      expect(strides).toEqual([lastWeek]);
    });

    it('runs a fraction of the pre-race volume', () => {
      const { profile } = buildProfile(validateRequest(request('marathon')));
      const preRaceS = (bench.fitness.weeklyVolumeKm ?? 0) * (profile.conversionPace ?? 0);
      const week2 = plan.weeks[1] as Week;
      expect(week2.plannedDurationS).toBeGreaterThan(RECOVERY_FACTOR * preRaceS - 600);
      expect(week2.plannedDurationS).toBeLessThan(RECOVERY_FACTOR * preRaceS + 600);
    });

    it('spreads the weekly share over the days left after the rest days', () => {
      // Week 1 rests Monday to Wednesday, so it holds four days' worth of the weekly volume
      const [week1, week2] = plan.weeks as [Week, Week];
      expect(Math.abs(week1.plannedDurationS - (week2.plannedDurationS * 4) / 7)).toBeLessThan(450);
    });

    it('tells the runner when the run days cannot hold the recovery share', () => {
      const big = generatePlan({
        ...request('marathon'),
        runner: {
          ...bench.runner,
          level: 1,
          runsPerWeek: 2,
          availableDays: ['tue', 'sat'],
          longRunDay: 'sat',
        },
        fitness: { ...bench.fitness, weeklyVolumeKm: 150 },
      });
      expect(big.warnings).toContainEqual({
        code: 'VOLUME_LIMITED_BY_RUNS',
        params: { runsPerWeek: 2 },
      });
    });

    it('leaves out a lead-in that falls entirely on the rest days', () => {
      // A Saturday marathon recovered from Sunday: the Sunday lead-in is a rest day
      const saturday = generatePlan({
        ...request('marathon'),
        startDate: '2027-01-24',
        recoveringFrom: { distance: 'marathon', date: '2027-01-23' },
      });
      expect(saturday.weeks[0]?.index).toBe(1);
      expect(saturday.weeks[0]?.startDate).toBe('2027-01-25');
    });

    it('counts the days before the first full week as recovery, not a lead-in', () => {
      // A Wednesday 5K recovered from Thursday: the weekend after the rest days holds runs
      const midweek = generatePlan({
        ...request('5k'),
        startDate: '2027-01-21',
        recoveringFrom: { distance: '5k', date: '2027-01-20' },
      });
      expect(midweek.weeks[0]?.index).toBe(0);
      expect(midweek.weeks[0]?.sessions.length).toBeGreaterThan(0);
      expect(midweek.weeks.every((w) => w.phase === 'recovery')).toBe(true);
    });

    it('keeps strength to light core and upper-body work', () => {
      const strength = plan.weeks.flatMap((w) => w.sessions).filter((s) => s.kind === 'strength');
      expect(strength.length).toBeGreaterThan(0);
      for (const s of strength) {
        expect(['core', 'upper']).toContain(s.type);
        expect(s.intensity).toBe('light');
      }
    });
  });
});

describe('generateWithHorizon options', () => {
  const half: RaceRequest = {
    ...bench,
    race: { date: '2027-03-21', distance: 'half', elevation: 'flat' },
  };
  const onDays = (availableDays: Weekday[], longRunDay: Weekday): RaceRequest => ({
    ...half,
    runner: { ...half.runner, runsPerWeek: availableDays.length, availableDays, longRunDay },
  });
  const weekOf = (plan: Plan, index: number): Week => {
    const w = plan.weeks.find((x) => x.index === index);
    if (!w) throw new Error(`no week ${index}`);
    return w;
  };
  const isHard = (s: Session): boolean =>
    s.kind === 'run' && ['long', 'quality'].includes(getTemplate(s.templateId).role);

  it('keeps a hard Monday off a week whose previous Sunday is hard', () => {
    const request = onDays(['mon', 'tue', 'thu', 'sat'], 'sat');
    const hardMonday = (w: Week): boolean =>
      w.sessions.some((s) => s.date === w.startDate && isHard(s));
    expect(hardMonday(weekOf(generatePlan(request), 9))).toBe(true);
    const plan = generateWithHorizon(request, undefined, {
      previousSunday: (i) => (i === 9 ? 'long' : undefined),
    });
    expect(hardMonday(weekOf(plan, 9))).toBe(false);
  });

  it('caps a week at its ceiling and lets later weeks follow the capped week', () => {
    const request = onDays(['mon', 'tue', 'thu', 'fri', 'sun'], 'sun');
    const free = generatePlan(request);
    const ceilingS = 200 * 60;
    expect(weekOf(free, 9).plannedDurationS).toBeGreaterThan(ceilingS * 1.2);
    const plan = generateWithHorizon(request, undefined, {
      ceilingS: (i) => (i >= 9 ? ceilingS : undefined),
    });
    for (const w of plan.weeks.filter((x) => x.index < 9)) {
      expect(w).toEqual(weekOf(free, w.index));
    }
    for (const w of plan.weeks.filter((x) => x.index >= 9)) {
      expect(w.plannedDurationS).toBeLessThanOrEqual(ceilingS + 300);
    }
    // The cutback and the taper take their factors from the capped weeks
    expect(weekOf(plan, 12).plannedDurationS).toBeLessThan(weekOf(plan, 11).plannedDurationS);
    expect(weekOf(plan, 16).plannedDurationS).toBeLessThan(weekOf(free, 16).plannedDurationS);
  });

  describe('styleOn', () => {
    const balanced: RaceRequest = { ...bench, style: { ...bench.style, difficulty: 'balanced' } };
    const qualityIn = (w: Week): number =>
      w.sessions.filter((s) => s.kind === 'run' && s.quality).length;
    const oddLoadedFrom5 = (plan: Plan): Week[] =>
      plan.weeks.filter(
        (w) => w.index >= 5 && w.index % 2 === 1 && LOADED_PHASES.includes(w.phase),
      );

    it('changes quality only from its week', () => {
      const free = generatePlan(balanced);
      // A level-4 balanced runner gets two quality sessions in odd loaded weeks
      expect(oddLoadedFrom5(free).some((w) => qualityIn(w) === 2)).toBe(true);
      const plan = generateWithHorizon(balanced, undefined, {
        styleOn: (i) => (i >= 5 ? { ...balanced.style, difficulty: 'comfortable' } : undefined),
      });
      for (const w of plan.weeks.filter((x) => x.index < 5)) {
        expect(w).toEqual(weekOf(free, w.index));
      }
      const odd = oddLoadedFrom5(plan).filter((w) => !w.isCutback);
      expect(odd.length).toBeGreaterThan(0);
      for (const w of odd) expect(qualityIn(w)).toBeLessThanOrEqual(1);
    });

    it('returning the request style changes nothing', () => {
      const plan = generateWithHorizon(balanced, undefined, { styleOn: () => balanced.style });
      expect(plan).toEqual(generatePlan(balanced));
    });
  });
});
