import { generatePlan } from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import { FIXTURES } from '../planSource';
import { firstIncomplete } from './steps';
import {
  IncompleteDraftError,
  SETUP_STEPS,
  draftToRequest,
  emptyDraft,
  requestToDraft,
  resumeDraft,
} from './draft';
import type { SetupDraft } from './draft';
import type { SetupStep } from '@plansays/text';
import { expectTypeOf } from 'vitest';

const fixture = (id: string): PlanRequest => {
  const f = FIXTURES.find((x) => x.id === id);
  if (!f) throw new Error(`no fixture ${id}`);
  return f.request;
};

it('lists every page of setup', () => {
  // Fails the type check when one is missing
  expectTypeOf<Exclude<SetupStep, (typeof SETUP_STEPS)[number]>>().toBeNever();
});

const STYLE = { volume: 'progressive', difficulty: 'challenging' } as const;
const CALM = { volume: 'steady', difficulty: 'comfortable' } as const;
const without = (d: SetupDraft, key: keyof SetupDraft): SetupDraft =>
  Object.fromEntries(Object.entries(d).filter(([k]) => k !== key)) as unknown as SetupDraft;
const withoutMinutes = (r: PlanRequest): PlanRequest => {
  const runner = Object.fromEntries(
    Object.entries(r.runner).filter(([k]) => k !== 'canRunContinuouslyMinutes'),
  ) as unknown as PlanRequest['runner'];
  return { ...r, runner };
};
const OFF = { mode: 'off' } as const;

const benchmarkDraft: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'race',
  race: { date: '2027-01-24', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false, age: 35 },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
  startDate: '2026-11-23',
  strength: {
    mode: 'checklist',
    sessionsPerWeek: 2,
    availableDays: ['wed', 'thu'],
    legDay: 'withHardRuns',
    focus: 'overall',
    minutes: 75,
    equipment: 'gym',
  },
  style: STYLE,
};

const runWalkDraft: SetupDraft = {
  v: 1,
  mode: 'first',
  kind: 'runWalk',
  runWalk: { minutes: 2 },
  you: { level: 1, injuryHistory: false },
  week: { runsPerWeek: 3, availableDays: ['mon', 'wed', 'sat'], longRunDay: 'sat' },
  startDate: '2026-12-14',
  strength: OFF,
  style: CALM,
};

const baseDraft: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'base',
  base: { ceilingKm: 40, weeks: 'open' },
  you: { level: 3, injuryHistory: false, age: 33 },
  week: { runsPerWeek: 4, availableDays: ['mon', 'wed', 'fri', 'sun'], longRunDay: 'sun' },
  fitness: {
    result: { distanceM: 5000, timeS: 1560, date: '2026-11-15' },
    weeklyVolumeKm: 25,
    longestRunKm: 10,
  },
  startDate: '2026-12-14',
  strength: OFF,
  style: { volume: 'progressive', difficulty: 'balanced' },
};

const recoveryDraft: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'recovery',
  recovery: { distance: 'marathon', date: '2027-04-18' },
  you: { level: 5, injuryHistory: false, age: 38 },
  week: {
    runsPerWeek: 6,
    availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sun'],
    longRunDay: 'sun',
  },
  fitness: {
    result: { distanceM: 42195, timeS: 11700, date: '2027-04-18' },
    weeklyVolumeKm: 60,
    longestRunKm: 32,
  },
  startDate: '2027-04-19',
  strength: OFF,
  style: CALM,
};

describe('draftToRequest', () => {
  it.each([
    ['benchmark', benchmarkDraft],
    ['runWalkFirstTimer', runWalkDraft],
    ['baseOpenEnded', baseDraft],
    ['recoveryAfterMarathon', recoveryDraft],
  ])('builds the %s fixture from a complete draft', (id, draft) => {
    const request = draftToRequest(draft);
    expect(request).toEqual(fixture(id));
    expect(() => generatePlan(request)).not.toThrow();
  });

  it('ignores answers for steps off the chosen path', () => {
    const request = draftToRequest({
      ...benchmarkDraft,
      base: { ceilingKm: 50, weeks: 8 },
      recovery: { distance: 'half', date: '2026-10-01' },
    });
    expect(request.kind).toBe('race');
    expect(request).not.toHaveProperty('base');
    expect(request).not.toHaveProperty('recoveringFrom');
  });

  it('ignores base and run/walk answers on a race path', () => {
    const request = draftToRequest({
      ...benchmarkDraft,
      base: { ceilingKm: 50, weeks: 8 },
      runWalk: { minutes: 5 },
    });
    expect(request.kind).toBe('race');
    expect(request).not.toHaveProperty('base');
    expect(request.runner).not.toHaveProperty('canRunContinuouslyMinutes');
  });

  it('ignores fitness answers on the run/walk path', () => {
    const request = draftToRequest({
      ...runWalkDraft,
      fitness: { result: { distanceM: 5000, timeS: 1500, date: '2026-11-01' }, weeklyVolumeKm: 20 },
    });
    expect(request.fitness).toEqual({ results: [] });
  });

  it('turns fitness result none into no results', () => {
    const { fitness } = draftToRequest({
      ...benchmarkDraft,
      fitness: { result: 'none', weeklyVolumeKm: 20 },
    });
    expect(fitness).toEqual({ results: [], weeklyVolumeKm: 20 });
  });

  it('appends the longer result after the main one', () => {
    const longer = { distanceM: 21097.5, timeS: 7200, date: '2026-10-01' };
    const { fitness } = draftToRequest({
      ...benchmarkDraft,
      fitness: { ...benchmarkDraft.fitness, longer },
    });
    expect(fitness.results).toEqual([
      { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
      longer,
    ]);
  });

  it('turns strength off into a disabled preference', () => {
    expect(draftToRequest({ ...benchmarkDraft, strength: OFF }).strength).toEqual({
      enabled: false,
      sessionsPerWeek: 0,
      availableDays: [],
      legDay: 'withHardRuns',
      focus: 'overall',
      minutes: 45,
      equipment: 'gym',
    });
  });

  it('carries the chosen strength focus, length and equipment', () => {
    const strength = {
      ...benchmarkDraft.strength,
      focus: 'running',
      minutes: 20,
      equipment: 'none',
    } as const;
    expect(draftToRequest({ ...benchmarkDraft, strength }).strength).toMatchObject({
      focus: 'running',
      minutes: 20,
      equipment: 'none',
    });
  });

  it('reports the strength step when a checklist has no equipment', () => {
    const strength = {
      mode: 'checklist',
      sessionsPerWeek: 2,
      availableDays: ['wed', 'thu'],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 30,
    } as const;
    expect(() => draftToRequest({ ...benchmarkDraft, strength })).toThrow(
      expect.objectContaining({ step: 'strength' }),
    );
  });

  it('omits a blank race name and a blank injury note', () => {
    const request = draftToRequest({
      ...benchmarkDraft,
      race: { ...benchmarkDraft.race, name: '   ' },
      you: { level: 4, injuryHistory: true, injuryNotes: '  ' },
    });
    expect(request.kind === 'race' && request.race).not.toHaveProperty('name');
    expect(request.runner).not.toHaveProperty('injuryNotes');
  });

  it('carries the goal time into the request and leaves it out when unset', () => {
    const request = draftToRequest({
      ...benchmarkDraft,
      race: { ...benchmarkDraft.race, goalTimeS: 3000 },
    });
    expect(request.kind === 'race' && request.race.goalTimeS).toBe(3000);
    const plain = draftToRequest(benchmarkDraft);
    expect(plain.kind === 'race' && plain.race).not.toHaveProperty('goalTimeS');
  });

  it('keeps a trimmed race name and injury note', () => {
    const request = draftToRequest({
      ...benchmarkDraft,
      race: { ...benchmarkDraft.race, name: ' Park 10K ' },
      you: { level: 4, injuryHistory: true, injuryNotes: ' sore knee ' },
    });
    expect(request.kind === 'race' && request.race.name).toBe('Park 10K');
    expect(request.runner.injuryNotes).toBe('sore knee');
  });

  it('names the first missing step in path order', () => {
    const step = (d: SetupDraft) => {
      try {
        draftToRequest(d);
      } catch (e) {
        if (e instanceof IncompleteDraftError) return e.step;
        throw e;
      }
      return undefined;
    };
    expect(step(emptyDraft('first'))).toBe('kind');
    expect(step(without(benchmarkDraft, 'kind'))).toBe('kind');
    expect(step({ ...benchmarkDraft, race: { distance: '10k', elevation: 'flat' } })).toBe('race');
    expect(step({ ...baseDraft, base: {} })).toBe('base');
    expect(step({ ...recoveryDraft, recovery: { distance: 'half' } })).toBe('recovery');
    expect(step({ ...benchmarkDraft, you: { injuryHistory: false } })).toBe('you');
    expect(step({ ...benchmarkDraft, week: { runsPerWeek: 4 } })).toBe('week');
    expect(step(without(benchmarkDraft, 'fitness'))).toBe('fitness');
    expect(step({ ...benchmarkDraft, fitness: { result: { distanceM: 1, timeS: 1 } } })).toBe(
      'fitness',
    );
    expect(step({ ...runWalkDraft, runWalk: {} })).toBe('runWalk');
    expect(step(without(benchmarkDraft, 'startDate'))).toBe('start');
    expect(step(without(benchmarkDraft, 'strength'))).toBe('strength');
    expect(step(without(benchmarkDraft, 'style'))).toBe('style');
  });

  it('reports the strength step when a checklist lacks its fields', () => {
    expect(() => draftToRequest({ ...benchmarkDraft, strength: { mode: 'checklist' } })).toThrow(
      expect.objectContaining({ step: 'strength' }),
    );
  });

  it('reports the strength step when a checklist has fewer days than sessions', () => {
    const strength = { ...benchmarkDraft.strength, availableDays: ['wed'] } as const;
    expect(() => draftToRequest({ ...benchmarkDraft, strength })).toThrow(
      expect.objectContaining({ step: 'strength' }),
    );
  });

  it('reports the you step when the level is missing', () => {
    expect(() => draftToRequest({ ...benchmarkDraft, you: { injuryHistory: false } })).toThrow(
      expect.objectContaining({ step: 'you' }),
    );
  });
});

describe('requestToDraft', () => {
  const ids = FIXTURES.map((f) => f.id);

  it('keeps the goal time of a race', () => {
    const original = fixture('benchmark');
    if (original.kind !== 'race') throw new Error('The benchmark is a race plan');
    const d = requestToDraft({ ...original, race: { ...original.race, goalTimeS: 3000 } });
    expect(d.race?.goalTimeS).toBe(3000);
  });

  it('drops the start, race, recovery and result dates', () => {
    for (const id of ids) {
      const d = requestToDraft(fixture(id));
      expect(d.mode).toBe('new');
      expect(d.startDate).toBeUndefined();
      expect(d.race?.date).toBeUndefined();
      expect(d.recovery?.date).toBeUndefined();
      expect(d.fitness?.result).not.toHaveProperty('date');
      expect(d.fitness?.longer).toBeUndefined();
    }
  });

  it.each(ids)('round-trips the %s fixture once the dates are filled in', (id) => {
    const original = fixture(id);
    // a race does not emit the run/walk minutes, so beginner5k loses canRunContinuouslyMinutes
    const expected = id === 'beginner5k' ? withoutMinutes(original) : original;
    const date = original.fitness.results[0]?.date;
    const d = requestToDraft(original);
    const result = d.fitness?.result;
    const filled: SetupDraft = {
      ...d,
      startDate: original.startDate,
      ...(original.kind === 'race' && { race: { ...d.race, date: original.race.date } }),
      ...(original.kind === 'recovery' && {
        recovery: { ...d.recovery, date: original.recoveringFrom.date },
      }),
      fitness: {
        ...d.fitness,
        ...(typeof result === 'object' &&
          date !== undefined && {
            result: { ...result, date },
          }),
      },
    };
    expect(draftToRequest(filled)).toEqual(expected);
  });

  it('restores the strength focus, length and equipment', () => {
    const base = fixture('benchmark');
    const strength = { ...base.strength, focus: 'running', minutes: 60, equipment: 'dumbbells' };
    expect(requestToDraft({ ...base, strength } as PlanRequest).strength).toMatchObject({
      mode: 'checklist',
      focus: 'running',
      minutes: 60,
      equipment: 'dumbbells',
    });
  });

  it('keeps a second result as the longer one', () => {
    const base = fixture('benchmark');
    const d = requestToDraft({
      ...base,
      fitness: {
        results: [
          { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
          { distanceM: 21097.5, timeS: 7200, date: '2026-10-01' },
        ],
      },
    });
    expect(d.fitness?.longer).toEqual({ distanceM: 21097.5, timeS: 7200 });
  });
});

describe('resumeDraft', () => {
  it('starts an empty draft in the given mode when nothing is stored', () => {
    expect(resumeDraft(undefined, 'new', '2026-12-11')).toEqual(emptyDraft('new'));
  });

  it('takes the mode from the caller, not from storage', () => {
    expect(resumeDraft({ v: 1, mode: 'first', kind: 'base' }, 'new', '2026-12-11')).toEqual({
      v: 1,
      mode: 'new',
      kind: 'base',
    });
  });

  it('drops a stored goal time that was not a time, so the field is not left blocking', () => {
    const d: SetupDraft = {
      v: 1,
      mode: 'new',
      kind: 'race',
      race: { distance: '10k', goalTimeS: null },
    };
    expect(resumeDraft(d, 'new', '2026-12-11').race).toEqual({ distance: '10k' });
  });

  it('keeps a next-plan draft while a plan is stored, and makes it a first plan otherwise', () => {
    const d: SetupDraft = { v: 1, mode: 'next', kind: 'base' };
    expect(resumeDraft(d, 'new', '2026-12-11')).toEqual(d);
    expect(resumeDraft(d, 'first', '2026-12-11')).toEqual({ v: 1, mode: 'first', kind: 'base' });
  });

  it('fixes the start of a next-plan draft to the given date', () => {
    const d: SetupDraft = { v: 1, mode: 'next', kind: 'base', startDate: '2026-12-14' };
    expect(resumeDraft(d, 'new', '2026-12-11', '2027-02-01')).toEqual({
      ...d,
      startDate: '2027-02-01',
    });
    expect(resumeDraft({ ...d, mode: 'new' }, 'new', '2026-12-11', '2027-02-01')).toEqual({
      ...d,
      mode: 'new',
    });
  });

  it('asks again for the start of a plan lined up on easy running once it is not in the future', () => {
    const d: SetupDraft = { ...benchmarkDraft, mode: 'next', startDate: '2026-12-11' };
    const resumed = resumeDraft(d, 'new', '2026-12-11');
    expect(resumed.startDate).toBeUndefined();
    expect(firstIncomplete(resumed)).toBe('start');
    expect(resumeDraft({ ...d, startDate: '2026-12-12' }, 'new', '2026-12-11')).toEqual({
      ...d,
      startDate: '2026-12-12',
    });
  });

  it('drops a start date before today and keeps today or later', () => {
    const d: SetupDraft = { v: 1, mode: 'new', kind: 'base', startDate: '2026-12-10' };
    expect(resumeDraft(d, 'new', '2026-12-11')).toEqual({ v: 1, mode: 'new', kind: 'base' });
    expect(resumeDraft(d, 'new', '2026-12-10')).toEqual(d);
  });
});
