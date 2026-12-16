import { explain, generatePlan } from '@openrun/engine';
import type { DistanceUnit, Effort, RunSession, Session, Step } from '@openrun/engine';
import { fixturePlans, withTuneUp } from '../test/plans';
import { raceSession } from './dates';
import {
  formatPaceCeiling,
  formatPaceRange,
  formatRaceTime,
  formatSpeed,
  formatSpeedRange,
} from './format';
import {
  dayEffort,
  mainPaceText,
  planName,
  purposeText,
  sessionBars,
  sessionName,
  sessionRowText,
  shapeBars,
  stepName,
  stepSections,
  stepTarget,
  strengthItemText,
  tuneUpTarget,
  whyTexts,
} from './session';
import type { Mode } from './session';

const sessionsOf = (id: keyof typeof fixturePlans): Session[] =>
  fixturePlans[id].weeks.flatMap((w) => [...w.sessions]);

function findRun(id: keyof typeof fixturePlans, templateId: string): RunSession {
  const s = sessionsOf(id).find((x) => x.kind === 'run' && x.templateId === templateId);
  if (!s || s.kind !== 'run') throw new Error(`no ${templateId} session in ${id}`);
  return s;
}

const { request } = fixturePlans.benchmark;

const profileOf = (id: keyof typeof fixturePlans) => fixturePlans[id].profile;

describe('strengthItemText', () => {
  const base = { exerciseId: 'x', name: 'Back squat', sets: 4 };

  it('writes sets and reps', () => {
    expect(strengthItemText({ ...base, reps: 5 })).toBe('Back squat 4 × 5');
  });

  it('writes sets and seconds', () => {
    expect(strengthItemText({ ...base, name: 'Plank', sets: 3, seconds: 40 })).toBe(
      'Plank 3 × 40 s',
    );
  });

  it('adds each side for one-sided work', () => {
    expect(strengthItemText({ ...base, name: 'Split squat', reps: 8, perSide: true })).toBe(
      'Split squat 4 × 8 each side',
    );
  });
});

describe('sessionRowText for strength', () => {
  it('shows the session length with body area and intensity as the note', () => {
    const s = sessionsOf('benchmark').find((x) => x.kind === 'strength');
    if (!s || s.kind !== 'strength') throw new Error('no strength session');
    const words = { lower: 'lower body', upper: 'upper body', full: 'full body', core: 'core' };
    expect(sessionRowText(s, request, 'km')).toEqual({
      name: 'Strength',
      size: `${s.minutes} min`,
      note: `${words[s.type]}, ${s.intensity}`,
    });
  });
});

describe('dayEffort', () => {
  it('is Easy for an easy run with a few hard strides', () => {
    const strides = findRun('baseOpenEnded', 'easy-strides');
    expect(strides.effort).toBe(5);
    expect(dayEffort(strides, profileOf('baseOpenEnded'))).toBe(2);
  });

  it('is Easy for a long run with a fast finish', () => {
    const long = findRun('benchmark', 'long-fast-finish');
    expect(long.effort).toBe(4);
    expect(dayEffort(long, profileOf('benchmark'))).toBe(2);
  });

  it('is Easy for a run/walk session that runs more than it walks', () => {
    expect(
      dayEffort(findRun('runWalkFirstTimer', 'run-walk'), profileOf('runWalkFirstTimer')),
    ).toBe(2);
  });

  it.each([
    ['walks more than it runs', 0],
    ['walks as long as it runs', 1],
  ])('is Easy for a run/walk session that %s', (_, canRunContinuouslyMinutes) => {
    const { request: base } = fixturePlans.runWalkFirstTimer;
    const { weeks, profile } = generatePlan({
      ...base,
      runner: { ...base.runner, canRunContinuouslyMinutes },
    });
    const s = weeks[0]?.sessions.find((x) => x.kind === 'run');
    if (s?.kind !== 'run') throw new Error('no run in the first week');
    expect(dayEffort(s, profile)).toBe(2);
  });

  it('is Easy for a light fartlek that jogs for longest, with the pace of its easy part', () => {
    const { request: base } = fixturePlans.baseOpenEnded;
    const { weeks, profile } = generatePlan({
      ...base,
      runner: { ...base.runner, level: 1 },
      fitness: { ...base.fitness, weeklyVolumeKm: 5 },
    });
    const fartleks = weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && s.templateId === 'fartlek-light');
    expect(fartleks.length).toBeGreaterThan(0);
    for (const s of fartleks) {
      expect(dayEffort(s, profile)).toBe(2);
      expect(mainPaceText(s, profile, 'outdoor', 'km')).toMatch(/^no faster than /);
    }
  });

  it('is Recovery for a walk, and for a recovery run with strides', () => {
    const { profile } = fixturePlans.benchmark;
    const step = (effort: Effort, seconds: number): Step => ({
      kind: 'run',
      goal: { type: 'time', seconds },
      target: { effort },
    });
    const strides = findRun('baseOpenEnded', 'easy-strides');
    const run = (...steps: Step[]): RunSession => ({ ...strides, blocks: [{ repeat: 1, steps }] });
    expect(dayEffort(run(step(1, 1200)), profile)).toBe(1);
    expect(dayEffort(run(step(1, 1200), step(5, 20)), profile)).toBe(1);
  });

  it('stays the hardest effort for a quality run, however short its hard part', () => {
    const reps = findRun('benchmark', 'reps-200');
    expect(reps.quality).toBe(true);
    expect(dayEffort(reps, profileOf('benchmark'))).toBe(5);
  });

  it('is the lower of two efforts with the same share', () => {
    const step = (effort: Effort): Step => ({
      kind: 'run',
      goal: { type: 'time', seconds: 600 },
      target: { effort },
    });
    const even: RunSession = {
      kind: 'run',
      id: 'even',
      date: '2026-11-26',
      templateId: 'easy',
      name: 'Even',
      purpose: 'aerobic',
      quality: false,
      effort: 4,
      why: [],
      estimatedDurationS: 1200,
      blocks: [{ repeat: 1, steps: [step(4), step(2)] }],
    };
    expect(dayEffort(even, profileOf('benchmark'))).toBe(2);
  });

  it('is Hard for a race and a tune-up', () => {
    const race = { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' };
    const { weeks, profile } = withTuneUp(fixturePlans.benchmark, race);
    const races = weeks.flatMap((w) => w.sessions).filter((s) => 'targetTimeS' in s);
    expect(races.map((s) => [s.kind, dayEffort(s, profile)])).toEqual([
      ['tuneUp', 5],
      ['race', 5],
    ]);
  });
});

describe('mainPaceText', () => {
  it('shows the pace range of the hardest steps', () => {
    const s = findRun('benchmark', 'cruise-1k');
    const hardest = s.blocks.flatMap((b) => b.steps).find((st) => st.target.effort === s.effort);
    const pace = hardest?.target.pace;
    if (!pace) throw new Error('no paced threshold step');
    expect(mainPaceText(s, profileOf('benchmark'), 'outdoor', 'km')).toBe(
      formatPaceRange(pace, 'km'),
    );
  });

  it('shows a ceiling as no faster than', () => {
    expect(
      mainPaceText(findRun('benchmark', 'long-easy'), profileOf('benchmark'), 'outdoor', 'km'),
    ).toMatch(/^no faster than \d+:\d\d \/km$/);
  });

  it('shows speeds on a treadmill', () => {
    const s = findRun('benchmark', 'cruise-1k');
    const hardest = s.blocks.flatMap((b) => b.steps).find((st) => st.target.effort === s.effort);
    const pace = hardest?.target.pace;
    if (!pace) throw new Error('no paced threshold step');
    expect(mainPaceText(s, profileOf('benchmark'), 'treadmill', 'km')).toBe(
      formatSpeedRange(pace, 'km'),
    );
    expect(
      mainPaceText(findRun('benchmark', 'long-easy'), profileOf('benchmark'), 'treadmill', 'km'),
    ).toMatch(/^up to \d+\.\d km\/h$/);
  });

  it.each([
    ['baseOpenEnded', 'easy-strides'],
    ['baseOpenEnded', 'fartlek-light'],
    ['benchmark', 'long-fast-finish'],
  ] as const)('shows the pace of the easy part of %s %s, not of its fast steps', (id, template) => {
    const run = findRun(id, template);
    const ceiling = profileOf(id).paces?.easyCeiling;
    if (ceiling === undefined) throw new Error('expected paces');
    const pace = (mode: Mode, unit: DistanceUnit) => mainPaceText(run, profileOf(id), mode, unit);
    expect(pace('outdoor', 'km')).toBe(formatPaceCeiling(ceiling, 'km'));
    expect(pace('outdoor', 'mi')).toBe(formatPaceCeiling(ceiling, 'mi'));
    expect(pace('treadmill', 'km')).toBe(`up to ${formatSpeed(ceiling, 'km')}`);
  });

  it('takes the longest of several steps with the effort of the day', () => {
    const at = (seconds: number, paceCeiling?: number): Step => ({
      kind: 'run',
      goal: { type: 'time', seconds },
      target: { effort: 2, ...(paceCeiling !== undefined && { paceCeiling }) },
    });
    const run = (...steps: Step[]): RunSession => ({
      ...findRun('benchmark', 'easy'),
      blocks: [{ repeat: 1, steps }],
    });
    const pace = (s: RunSession) => mainPaceText(s, profileOf('benchmark'), 'outdoor', 'km');
    expect(pace(run(at(300, 400), at(900, 380), at(600, 420)))).toBe(formatPaceCeiling(380, 'km'));
    expect(pace(run(at(300, 400), at(900)))).toBeUndefined();
  });

  it('is undefined for a run/walk session', () => {
    expect(
      mainPaceText(
        findRun('runWalkFirstTimer', 'run-walk'),
        profileOf('runWalkFirstTimer'),
        'outdoor',
        'km',
      ),
    ).toBeUndefined();
  });
});

describe('purpose and why', () => {
  it('keeps the purpose out of the why list', () => {
    const s = findRun('benchmark', 'intervals-1000');
    const purpose = purposeText(s, 'km');
    expect(purpose).toBeTruthy();
    expect(whyTexts(s, 'km').length).toBeGreaterThan(0);
    expect(whyTexts(s, 'km')).not.toContain(purpose);
  });

  it('explains every non-purpose reason', () => {
    const s = findRun('benchmark', 'intervals-1000');
    const rest = s.why.filter((r) => r.code !== 'SESSION_PURPOSE').map((r) => explain(r, 'km'));
    expect(whyTexts(s, 'km')).toEqual(rest);
  });
});

describe('shapeBars', () => {
  it('draws warm-up, each repeat and cool-down with rests flagged', () => {
    const s = findRun('benchmark', 'intervals-1000');
    const reps = s.blocks.reduce((n, b) => n + b.repeat * b.steps.length, 0);
    const bars = shapeBars(s, profileOf('benchmark'));
    expect(bars).toHaveLength(reps + (s.warmup ? 1 : 0) + (s.cooldown ? 1 : 0));
    expect(bars.filter((b) => b.rest).length).toBeGreaterThan(0);
    expect(bars.every((b) => b.weight > 0)).toBe(true);
    expect(bars[0]?.rest).toBe(false);
  });
});

describe('sessionBars', () => {
  it('draws a race as one hard bar and strength as the hatched block', () => {
    const sessions = sessionsOf('benchmark');
    const race = sessions.find((s) => s.kind === 'race');
    const strength = sessions.find((s) => s.kind === 'strength');
    if (!race || !strength) throw new Error('expected a race and a strength session');
    const profile = profileOf('benchmark');
    expect(sessionBars(race, profile)).toEqual([{ weight: 1, effort: 5, rest: false }]);
    expect(sessionBars(strength, profile)).toBe('strength');
  });
});

describe('stepSections', () => {
  it('splits a session into warm-up, main and cool-down', () => {
    const s = findRun('benchmark', 'intervals-1000');
    const sections = stepSections(s);
    expect(sections.map((x) => x.title)).toEqual(['Warm-up', 'Main', 'Cool-down']);
    expect(sections[0]?.blocks).toEqual([{ repeat: 1, steps: [s.warmup] }]);
    expect(sections[1]?.blocks).toBe(s.blocks);
  });

  it('leaves out empty sections', () => {
    const s = findRun('runWalkFirstTimer', 'run-walk');
    const bare: RunSession = { ...s, blocks: s.blocks };
    delete (bare as { warmup?: Step }).warmup;
    delete (bare as { cooldown?: Step }).cooldown;
    const titles = stepSections(bare).map((x) => x.title);
    expect(titles).toEqual(['Main']);
  });
});

const step = (target: Step['target'], kind: Step['kind'] = 'run'): Step => ({
  kind,
  goal: { type: 'open' },
  target,
});

describe('stepTarget', () => {
  it('shows pace outdoors and speed on a treadmill', () => {
    const s = step({ pace: { fast: 300, slow: 310 }, effort: 4 });
    expect(stepTarget(s, 'outdoor', 'km')).toBe('5:00–5:10 /km');
    expect(stepTarget(s, 'treadmill', 'km')).toBe('11.6–12.0 km/h');
  });

  it('shows a ceiling as no faster than outdoors and up to on a treadmill', () => {
    const s = step({ paceCeiling: 370, effort: 2 });
    expect(stepTarget(s, 'outdoor', 'km')).toBe('no faster than 6:10 /km');
    expect(stepTarget(s, 'treadmill', 'km')).toBe('up to 9.7 km/h');
  });

  it('falls back to heart rate zone, then effort name', () => {
    expect(stepTarget(step({ hrZone: 2, effort: 2 }), 'outdoor', 'km')).toBe('HR zone 2');
    expect(stepTarget(step({ effort: 2 }), 'outdoor', 'km')).toBe('Easy');
    expect(stepTarget(step({ effort: 5 }), 'treadmill', 'km')).toBe('Hard');
  });
});

describe('stepName', () => {
  it('turns a recovery into a walk on a treadmill', () => {
    const r = step({ effort: 1 }, 'recover');
    expect(stepName(r, 'treadmill')).toBe('Walk');
    expect(stepName(r, 'outdoor')).toBe('Recover');
    expect(stepName(step({ effort: 2 }), 'outdoor')).toBe('Run');
    expect(stepName(step({ effort: 2 }, 'walk'), 'outdoor')).toBe('Walk');
  });
});

describe('tune-up text', () => {
  const tuneUp = withTuneUp(fixturePlans.benchmark, {
    date: '2026-12-19',
    distanceM: 5000,
    name: 'Parkrun',
  })
    .weeks.flatMap((w) => w.sessions)
    .find((s) => s.kind === 'tuneUp');
  if (tuneUp?.kind !== 'tuneUp') throw new Error('expected a tune-up');

  it('a row names the tune-up with its distance and predicted time', () => {
    expect(sessionRowText(tuneUp, request, 'km')).toEqual({
      name: 'Parkrun',
      size: '5 km',
      note: `Tune-up · Predicted ${formatRaceTime(tuneUp.targetTimeS)}`,
    });
  });

  it('a goal time reads Goal, not Predicted', () => {
    expect(tuneUpTarget({ ...tuneUp, goal: true, targetTimeS: 1350 })).toBe('Goal 22:30');
  });
});

describe('in miles', () => {
  it('sizes a run and names its paces and speeds in miles', () => {
    const s = findRun('benchmark', 'long-easy');
    expect(sessionRowText(s, request, 'mi').size).toMatch(/^\d+(\.\d)? mi$/);
    expect(mainPaceText(s, profileOf('benchmark'), 'outdoor', 'mi')).toMatch(
      /^no faster than \d+:\d\d \/mi$/,
    );
    expect(mainPaceText(s, profileOf('benchmark'), 'treadmill', 'mi')).toMatch(
      /^up to \d+\.\d mph$/,
    );
  });

  it('shows step targets per mile and in mph', () => {
    const s = step({ pace: { fast: 300, slow: 310 }, effort: 4 });
    expect(stepTarget(s, 'outdoor', 'mi')).toBe('8:03–8:19 /mi');
    expect(stepTarget(s, 'treadmill', 'mi')).toBe('7.2–7.5 mph');
  });

  it('names a race by its distance in its row and plan name', () => {
    const race = sessionsOf('benchmark').find((x) => x.kind === 'race');
    if (!race) throw new Error('no race session');
    expect(sessionRowText(race, request, 'mi').size).toBe('10K');
    expect(planName(fixturePlans.benchmark.request, 'mi')).toBe('10K race');
    expect(planName(fixturePlans.benchmark.request, 'km')).toBe('10 km race');
  });
});

describe('sessionName of the goal race', () => {
  if (request.kind !== 'race') throw new Error('benchmark is a race');
  const raceOf = (race: Partial<(typeof request)['race']>, planUnit: DistanceUnit = 'km') => {
    const plan = generatePlan({
      ...request,
      unit: planUnit,
      race: { ...request.race, ...race },
    });
    const session = raceSession(plan);
    if (!session) throw new Error('expected a race');
    return (unit: DistanceUnit) => sessionName(session, plan.request, unit);
  };

  it.each(['km', 'mi'] as const)('names a custom race in the app unit in a plan in %s', (unit) => {
    const name = raceOf({ distance: { customM: 15000 } }, unit);
    expect(name('km')).toBe('15 km race');
    expect(name('mi')).toBe('9.3 mi race');
  });

  it('gives an odd distance one decimal, as the plan header does', () => {
    expect(raceOf({ distance: { customM: 21082 } })('km')).toBe('21.1 km race');
  });

  it.each([
    ['10k', '2027-01-24', '10K race'],
    ['half', '2027-03-21', 'Half marathon'],
    ['marathon', '2027-04-18', 'Marathon'],
  ] as const)('keeps the name of a %s on %s in both units', (distance, date, text) => {
    const name = raceOf({ distance, date });
    expect([name('km'), name('mi')]).toEqual([text, text]);
  });

  it('never changes a name the runner typed', () => {
    const name = raceOf({ name: 'Park 15 km race', distance: { customM: 15000 } });
    expect(name('mi')).toBe('Park 15 km race');
  });

  it('shows in the row', () => {
    const plan = generatePlan({
      ...request,
      race: { ...request.race, distance: { customM: 15000 } },
    });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    expect(sessionRowText(race, plan.request, 'mi').name).toBe('9.3 mi race');
  });
});
