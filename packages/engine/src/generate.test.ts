import { weekdayOf } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { explain } from './explain.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { fitQuality, fitToBudget, generatePlan, layoutFrame, raceDayRoles } from './generate.js';
import { getTemplate } from './library.js';
import type { Template } from './library.js';
import { buildProfile } from './profile.js';
import { buildRunSession } from './steps.js';
import { validateRequest } from './validate.js';
import type { PlanRequest, Reason, RunSession, Week } from './types.js';

type RaceRequest = Extract<PlanRequest, { kind: 'race' }>;
const bench = benchmarkRequest() as RaceRequest;

function weekOf(plan: ReturnType<typeof generatePlan>, index: number): Week {
  const w = plan.weeks.find((x) => x.index === index);
  if (!w) throw new Error(`no week ${index}`);
  return w;
}

describe('generatePlan', () => {
  it('is deterministic', () => {
    expect(generatePlan(benchmarkRequest())).toEqual(generatePlan(benchmarkRequest()));
  });

  it('validates the request first', () => {
    expect(() => generatePlan({ ...bench, runner: { ...bench.runner, level: 9 } })).toThrow(
      InvalidRequestError,
    );
  });

  it('rejects plan kinds other than race for now', () => {
    const runWalk: PlanRequest = {
      kind: 'runWalk',
      startDate: bench.startDate,
      runner: bench.runner,
      fitness: bench.fitness,
      style: bench.style,
      strength: bench.strength,
    };
    expect(() => generatePlan(runWalk)).toThrow(expect.objectContaining({ field: 'kind' }));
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
      runs + (race?.kind === 'race' ? (race.targetTimeS ?? 0) : 0),
      0,
    );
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

  it('hands over a valid recovery request for the race', () => {
    const plan = generatePlan(benchmarkRequest());
    expect(plan.nextPlan).toMatchObject({
      kind: 'recovery',
      recoveringFrom: { distance: '10k', date: '2027-01-24' },
    });
    expect(() => validateRequest(plan.nextPlan)).not.toThrow();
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

  it('explains every reason it emits', () => {
    const plan = generatePlan({ ...bench, startDate: '2026-11-25' });
    const reasons: Reason[] = [
      ...plan.warnings,
      ...plan.weeks.flatMap((w) => w.sessions.flatMap((s) => s.why)),
    ];
    for (const r of reasons) expect(explain(r).length).toBeGreaterThan(0);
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
    };
    const roomy = fitToBudget(input, Infinity);
    const tight = fitToBudget(input, roomy.estimatedDurationS - 600);
    expect(tight.estimatedDurationS).toBeLessThan(roomy.estimatedDurationS);
    expect(tight.estimatedDurationS).toBeLessThanOrEqual(roomy.estimatedDurationS - 600);
    expect(fitToBudget(input, 60).estimatedDurationS).toBe(
      fitToBudget({ ...input, progress: 0 }, Infinity).estimatedDurationS,
    );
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
  });

  it("lets a level-2 runner's easy runs go down to 15 minutes", () => {
    const plan = generatePlan({
      ...bench,
      runner: { ...bench.runner, level: 2 },
      fitness: { results: [] },
      race: { date: '2027-01-31', distance: '5k', elevation: 'flat' },
    });
    const easy = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && s.templateId === 'easy')
      .map((s) => s.estimatedDurationS);
    expect(Math.min(...easy)).toBe(15 * 60);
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
      const { frame } = layoutFrame(req, '2027-01-18', 9, 'peak', undefined, false);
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
      const reduced = plan.warnings.filter((w) => w.code === 'QUALITY_REDUCED');
      expect(reduced.length).toBeGreaterThan(0);
      for (const r of reduced) {
        if (r.code === 'QUALITY_REDUCED') expect(r.params.to).toBeLessThan(r.params.from);
      }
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
});
