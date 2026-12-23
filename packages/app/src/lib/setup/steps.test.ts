import type { PlanKind } from '@plansays/engine';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import {
  canOpen,
  firstIncomplete,
  nextStep,
  prevStep,
  stepForField,
  stepValid,
  stepsFor,
} from './steps';

const common = {
  v: 1,
  mode: 'new',
  you: { level: 4, injuryHistory: false },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
  startDate: '2026-11-23',
  strength: { mode: 'off' },
  style: { volume: 'progressive', difficulty: 'challenging' },
} as const satisfies Partial<SetupDraft>;

const omit = <T extends object>(o: T, key: string): T =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) as T;

const complete: Record<PlanKind, SetupDraft> = {
  race: {
    ...common,
    kind: 'race',
    race: { date: '2027-01-24', distance: '10k', elevation: 'flat' },
  },
  runWalk: { ...common, kind: 'runWalk', runWalk: { minutes: 0 } },
  base: { ...common, kind: 'base', base: { ceilingKm: 30, weeks: 'open' } },
  recovery: {
    ...common,
    kind: 'recovery',
    recovery: { distance: '10k', date: '2026-10-01' },
  },
};

describe('stepsFor', () => {
  it('asks only for the kind before one is chosen', () => {
    expect(stepsFor(undefined)).toEqual(['kind']);
  });

  it('lists the steps of each plan kind in order', () => {
    expect(stepsFor('race')).toEqual([
      'kind',
      'race',
      'you',
      'week',
      'fitness',
      'start',
      'strength',
      'style',
      'preview',
    ]);
    expect(stepsFor('runWalk')).toEqual([
      'kind',
      'you',
      'week',
      'runWalk',
      'start',
      'strength',
      'style',
      'preview',
    ]);
    expect(stepsFor('base')).toEqual([
      'kind',
      'base',
      'you',
      'week',
      'fitness',
      'start',
      'strength',
      'style',
      'preview',
    ]);
    expect(stepsFor('recovery')).toEqual([
      'kind',
      'recovery',
      'you',
      'week',
      'fitness',
      'start',
      'strength',
      'style',
      'preview',
    ]);
  });
});

describe('stepValid', () => {
  const race = complete.race;

  it('needs a kind on the kind step', () => {
    expect(stepValid({ v: 1, mode: 'first' }, 'kind')).toBe(false);
    expect(stepValid(race, 'kind')).toBe(true);
  });

  it('blocks the race step for a goal time that could not be read', () => {
    const base = { date: '2027-01-24', distance: '10k', elevation: 'flat' } as const;
    expect(stepValid({ ...race, race: { ...base, goalTimeS: 3000 } }, 'race')).toBe(true);
    expect(stepValid({ ...race, race: { ...base, goalTimeS: null } }, 'race')).toBe(false);
  });

  it('needs race date, distance and elevation but not a name', () => {
    expect(stepValid(race, 'race')).toBe(true);
    expect(stepValid({ ...race, race: { distance: '10k', elevation: 'flat' } }, 'race')).toBe(
      false,
    );
    expect(stepValid({ ...race, race: { date: '2027-01-24', elevation: 'flat' } }, 'race')).toBe(
      false,
    );
    expect(stepValid({ ...race, race: { date: '2027-01-24', distance: '10k' } }, 'race')).toBe(
      false,
    );
  });

  it('needs ceiling and weeks (or open) on the base step', () => {
    const base = complete.base;
    expect(stepValid(base, 'base')).toBe(true);
    expect(stepValid({ ...base, base: { ceilingKm: 30 } }, 'base')).toBe(false);
    expect(stepValid({ ...base, base: { weeks: 8 } }, 'base')).toBe(false);
  });

  it('needs distance and date on the recovery step', () => {
    const rec = complete.recovery;
    expect(stepValid(rec, 'recovery')).toBe(true);
    expect(stepValid({ ...rec, recovery: { distance: '10k' } }, 'recovery')).toBe(false);
    expect(stepValid({ ...rec, recovery: { date: '2026-10-01' } }, 'recovery')).toBe(false);
  });

  it('needs level and injury history on the you step', () => {
    expect(stepValid(race, 'you')).toBe(true);
    expect(stepValid({ ...race, you: { level: 4 } }, 'you')).toBe(false);
    expect(stepValid({ ...race, you: { injuryHistory: false } }, 'you')).toBe(false);
  });

  it('needs an available day, runs per week and a long-run day among the available days', () => {
    expect(stepValid(race, 'week')).toBe(true);
    const week = race.week;
    expect(stepValid({ ...race, week: { ...week, availableDays: [] } }, 'week')).toBe(false);
    expect(stepValid({ ...race, week: { ...week, runsPerWeek: 0 } }, 'week')).toBe(false);
    expect(stepValid({ ...race, week: { ...week, longRunDay: 'sun' } }, 'week')).toBe(false);
    expect(stepValid({ ...race, week: { runsPerWeek: 4, availableDays: ['mon'] } }, 'week')).toBe(
      false,
    );
  });

  it('needs a result (or none), weekly volume and longest run on the fitness step', () => {
    expect(stepValid(race, 'fitness')).toBe(true);
    expect(stepValid({ ...race, fitness: { ...common.fitness, result: 'none' } }, 'fitness')).toBe(
      true,
    );
    expect(
      stepValid({ ...race, fitness: { weeklyVolumeKm: 34, longestRunKm: 11 } }, 'fitness'),
    ).toBe(false);
    expect(stepValid({ ...race, fitness: omit(common.fitness, 'weeklyVolumeKm') }, 'fitness')).toBe(
      false,
    );
    expect(stepValid({ ...race, fitness: omit(common.fitness, 'longestRunKm') }, 'fitness')).toBe(
      false,
    );
  });

  it('needs a typed result to have distance, time and date, and a longer result to be complete', () => {
    const f = common.fitness;
    expect(
      stepValid(
        { ...race, fitness: { ...f, result: { distanceM: 10000, timeS: 3120 } } },
        'fitness',
      ),
    ).toBe(false);
    expect(
      stepValid(
        { ...race, fitness: { ...f, longer: { distanceM: 21097, timeS: 7000 } } },
        'fitness',
      ),
    ).toBe(false);
    expect(
      stepValid(
        {
          ...race,
          fitness: { ...f, longer: { distanceM: 21097, timeS: 7000, date: '2026-09-01' } },
        },
        'fitness',
      ),
    ).toBe(true);
  });

  it('accepts zero minutes ("Not yet") but not a missing answer on the runWalk step', () => {
    const rw = complete.runWalk;
    expect(stepValid(rw, 'runWalk')).toBe(true);
    expect(stepValid({ ...rw, runWalk: { minutes: 5 } }, 'runWalk')).toBe(true);
    expect(stepValid({ ...rw, runWalk: {} }, 'runWalk')).toBe(false);
    expect(stepValid({ ...rw, runWalk: { minutes: -1 } }, 'runWalk')).toBe(false);
  });

  it('needs a start date on the start step', () => {
    expect(stepValid(race, 'start')).toBe(true);
    expect(stepValid(omit(race, 'startDate'), 'start')).toBe(false);
  });

  it('accepts strength off alone and needs sessions, a day and a leg day for a checklist', () => {
    expect(stepValid(race, 'strength')).toBe(true);
    expect(stepValid({ ...race, strength: {} }, 'strength')).toBe(false);
    const checklist = {
      mode: 'checklist',
      sessionsPerWeek: 2,
      availableDays: ['wed', 'sat'],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 30,
      equipment: 'gym',
    } as const;
    expect(stepValid({ ...race, strength: checklist }, 'strength')).toBe(true);
    expect(stepValid({ ...race, strength: { ...checklist, sessionsPerWeek: 0 } }, 'strength')).toBe(
      false,
    );
    expect(stepValid({ ...race, strength: { ...checklist, availableDays: [] } }, 'strength')).toBe(
      false,
    );
    expect(stepValid({ ...race, strength: omit(checklist, 'legDay') }, 'strength')).toBe(false);
    expect(stepValid({ ...race, strength: omit(checklist, 'equipment') }, 'strength')).toBe(false);
  });

  it('needs at least as many strength days as sessions per week', () => {
    const checklist = {
      mode: 'checklist',
      sessionsPerWeek: 2,
      availableDays: ['wed'],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 30,
      equipment: 'gym',
    } as const;
    expect(stepValid({ ...race, strength: checklist }, 'strength')).toBe(false);
    expect(stepValid({ ...race, strength: { ...checklist, sessionsPerWeek: 1 } }, 'strength')).toBe(
      true,
    );
  });

  it('needs both style fields on the style step', () => {
    expect(stepValid(race, 'style')).toBe(true);
    expect(stepValid(omit(race, 'style'), 'style')).toBe(false);
  });

  it('is valid on the preview step only when every earlier step is valid', () => {
    expect(stepValid(race, 'preview')).toBe(true);
    expect(stepValid(omit(race, 'startDate'), 'preview')).toBe(false);
  });

  it('treats a step off the path as not valid', () => {
    expect(stepValid(race, 'base')).toBe(false);
    expect(stepValid(race, 'runWalk')).toBe(false);
  });
});

describe('firstIncomplete', () => {
  it('starts at kind for an empty draft', () => {
    expect(firstIncomplete({ v: 1, mode: 'first' })).toBe('kind');
  });

  it('returns the first missing step, here week on a race draft', () => {
    expect(firstIncomplete(omit(complete.race, 'week'))).toBe('week');
  });

  it('returns preview when everything on the path is valid', () => {
    for (const kind of ['race', 'runWalk', 'base', 'recovery'] as const) {
      expect(firstIncomplete(complete[kind])).toBe('preview');
    }
  });

  it('ignores answers left from another kind', () => {
    const stale: SetupDraft = {
      ...complete.race,
      kind: 'runWalk',
    };
    expect(firstIncomplete(stale)).toBe('runWalk');
    expect(firstIncomplete(omit(complete.race, 'race'))).toBe('race');
  });

  it('does not require fitness on the runWalk path', () => {
    expect(firstIncomplete(omit(complete.runWalk, 'fitness'))).toBe('preview');
  });

  it('only returns preview for drafts that convert to a request', () => {
    for (const kind of ['race', 'runWalk', 'base', 'recovery'] as const) {
      const checklist: SetupDraft = {
        ...complete[kind],
        strength: {
          mode: 'checklist',
          sessionsPerWeek: 2,
          availableDays: ['wed', 'sat'],
          legDay: 'withHardRuns',
          focus: 'running',
          minutes: 30,
          equipment: 'gym',
        },
      };
      for (const d of [complete[kind], checklist]) {
        expect(firstIncomplete(d)).toBe('preview');
        expect(() => draftToRequest(d)).not.toThrow();
      }
    }
  });
});

describe('nextStep and prevStep', () => {
  const race = complete.race;

  it('moves along the path', () => {
    expect(nextStep(race, 'kind')).toBe('race');
    expect(prevStep(race, 'race')).toBe('kind');
    expect(nextStep(race, 'style')).toBe('preview');
  });

  it('has no step before kind or after preview', () => {
    expect(prevStep(race, 'kind')).toBeUndefined();
    expect(nextStep(race, 'preview')).toBeUndefined();
  });

  it('has no neighbours for a step off the path', () => {
    expect(nextStep(race, 'base')).toBeUndefined();
    expect(prevStep(race, 'base')).toBeUndefined();
  });
});

describe('canOpen', () => {
  const noWeek = omit(complete.race, 'week');

  it('opens the first incomplete step and the ones before it', () => {
    expect(canOpen(noWeek, 'week')).toBe(true);
    expect(canOpen(noWeek, 'race')).toBe(true);
  });

  it('refuses a later step while an earlier one is invalid', () => {
    expect(canOpen(noWeek, 'fitness')).toBe(false);
    expect(canOpen(noWeek, 'preview')).toBe(false);
  });

  it('opens preview for a complete draft', () => {
    expect(canOpen(complete.race, 'preview')).toBe(true);
  });

  it('refuses a step that is not on the path', () => {
    expect(canOpen(complete.race, 'base')).toBe(false);
  });
});

describe('stepForField', () => {
  it.each([
    ['race.date', 'race', 'race'],
    ['base.ceilingKm', 'base', 'base'],
    ['recoveringFrom.date', 'recovery', 'recovery'],
    ['runner.availableDays', 'race', 'week'],
    ['runner.runsPerWeek', 'race', 'week'],
    ['runner.longRunDay', 'base', 'week'],
    ['runner.age', 'race', 'you'],
    ['runner.injuryNotes', 'race', 'you'],
    ['runner.canRunContinuouslyMinutes', 'runWalk', 'runWalk'],
    ['fitness.results[0].date', 'race', 'fitness'],
    ['fitness.weeklyVolumeKm', 'runWalk', 'runWalk'],
    ['strength.sessionsPerWeek', 'race', 'strength'],
    ['style.volume', 'race', 'style'],
    ['startDate', 'race', 'start'],
    ['profile', 'race', 'start'],
  ] as const)('sends %s on a %s plan to the %s step', (field, kind, step) => {
    expect(stepForField(field, kind)).toBe(step);
  });
});
