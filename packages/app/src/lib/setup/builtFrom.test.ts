import { textFor } from '@plansays/text';
import type { DistanceUnit } from '@plansays/engine';
import { builtFrom } from './builtFrom';
import type { SetupDraft } from './draft';

const words = textFor('en');

const race: SetupDraft = {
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
    focus: 'running',
    minutes: 30,
    equipment: 'gym',
  },
  style: { volume: 'progressive', difficulty: 'challenging' },
};

const text = (d: SetupDraft, step: string, unit: DistanceUnit = 'km') =>
  builtFrom(d, unit, words).find((s) => s.step === step)?.text;

describe('builtFrom', () => {
  it('writes one sentence per answered step of a race plan, in path order', () => {
    expect(builtFrom(race, 'km', words)).toEqual([
      { step: 'race', text: '10K on Sun 24 Jan, flat course.' },
      { step: 'you', text: 'Level 4, age 35, no injuries in the last year.' },
      { step: 'week', text: '4 runs a week on Mon, Tue, Thu and Sat, long run on Mon.' },
      { step: 'fitness', text: '10K in 52:00 on 15 Nov, 34 km a week, longest run 11 km.' },
      { step: 'start', text: 'Starts Mon 23 Nov.' },
      {
        step: 'strength',
        text: '2 strength sessions a week on Wed and Thu, 30 min, strength for running, gym, legs with hard runs.',
      },
      { step: 'style', text: 'Progressive volume, challenging sessions.' },
    ]);
  });

  it('puts the race name first and names a custom distance in km', () => {
    const d: SetupDraft = {
      ...race,
      race: {
        name: ' Park 15 ',
        date: '2027-01-24',
        distance: { customM: 15000 },
        elevation: 'hilly',
      },
    };
    expect(text(d, 'race')).toBe('Park 15: 15 km on Sun 24 Jan, hilly course.');
  });

  it('describes a base plan and its length', () => {
    const d: SetupDraft = { ...race, kind: 'base', base: { ceilingKm: 40, weeks: 12 } };
    expect(builtFrom(d, 'km', words)[0]).toEqual({
      step: 'base',
      text: 'Base building up to 40 km a week, for 12 weeks.',
    });
    expect(text({ ...d, base: { ceilingKm: 40, weeks: 'open' } }, 'base')).toBe(
      'Base building up to 40 km a week, open-ended.',
    );
  });

  it('describes the race being recovered from', () => {
    const d: SetupDraft = {
      ...race,
      kind: 'recovery',
      recovery: { distance: 'half', date: '2026-11-15' },
    };
    expect(builtFrom(d, 'km', words)[0]).toEqual({
      step: 'recovery',
      text: 'Recovering from a half marathon on Sun 15 Nov.',
    });
  });

  it('describes run/walk without a fitness sentence', () => {
    const d: SetupDraft = { ...race, kind: 'runWalk', runWalk: { minutes: 5 } };
    expect(builtFrom(d, 'km', words).map((s) => s.step)).toEqual([
      'you',
      'week',
      'runWalk',
      'start',
      'strength',
      'style',
    ]);
    expect(text(d, 'runWalk')).toBe('Run/walk, you can run 5 min without stopping.');
    expect(text({ ...d, runWalk: { minutes: 0 } }, 'runWalk')).toBe(
      'Run/walk, starting before you can run without stopping.',
    );
  });

  it('says when there is no recent time and lists a longer result', () => {
    expect(
      text(
        { ...race, fitness: { result: 'none', weeklyVolumeKm: 20, longestRunKm: 8 } },
        'fitness',
      ),
    ).toBe('No recent time, 20 km a week, longest run 8 km.');
    expect(
      text(
        {
          ...race,
          fitness: {
            ...race.fitness,
            longer: { distanceM: 21097.5, timeS: 6900, date: '2026-10-04' },
          },
        },
        'fitness',
      ),
    ).toBe(
      '10K in 52:00 on 15 Nov, half marathon in 1:55:00 on 4 Oct, 34 km a week, longest run 11 km.',
    );
  });

  it.each([
    [5000, '5K'],
    [42195, 'Marathon'],
    [8000, '8 km'],
  ])('names a %s m result as %s', (distanceM, name) => {
    const fitness = { ...race.fitness, result: { distanceM, timeS: 3000, date: '2026-11-15' } };
    expect(text({ ...race, fitness }, 'fitness')).toMatch(new RegExp(`^${name} in `));
  });

  it('describes an injury, fewer runs than available days and one strength day apart', () => {
    const d: SetupDraft = {
      ...race,
      you: { level: 2, injuryHistory: true, injuryNotes: 'knee' },
      week: { runsPerWeek: 3, availableDays: ['mon', 'wed', 'fri', 'sun'], longRunDay: 'sun' },
      strength: {
        mode: 'checklist',
        sessionsPerWeek: 1,
        availableDays: ['tue'],
        legDay: 'separate',
        focus: 'overall',
        minutes: 75,
        equipment: 'dumbbells',
      },
    };
    expect(text(d, 'you')).toBe('Level 2, injured in the last year.');
    expect(text(d, 'week')).toBe('3 runs a week from Mon, Wed, Fri and Sun, long run on Sun.');
    expect(text(d, 'strength')).toBe(
      '1 strength session a week on Tue, 75 min, overall strength, dumbbells at home, legs on separate days.',
    );
  });

  it('names no equipment as no equipment', () => {
    const strength = { ...race.strength, equipment: 'none' } as const;
    expect(text({ ...race, strength }, 'strength')).toContain(', no equipment, ');
  });

  it('gives distances in miles, as typed', () => {
    const inMiles: SetupDraft = {
      ...race,
      race: { date: '2027-01-24', distance: { customM: 15000 }, elevation: 'flat' },
      fitness: {
        result: { distanceM: 8000, timeS: 3000, date: '2026-11-15' },
        weeklyVolumeKm: 32.18688,
        longestRunKm: 12.07008,
      },
    };
    expect(text(inMiles, 'race', 'mi')).toBe('9.3 mi on Sun 24 Jan, flat course.');
    expect(text(inMiles, 'fitness', 'mi')).toBe(
      '5 mi in 50:00 on 15 Nov, 20 mi a week, longest run 7.5 mi.',
    );
    const base: SetupDraft = {
      ...race,
      kind: 'base',
      base: { ceilingKm: 40.2336, weeks: 'open' },
    };
    expect(text(base, 'base', 'mi')).toBe('Base building up to 25 mi a week, open-ended.');
  });

  it('keeps race names in miles', () => {
    expect(text(race, 'race', 'mi')).toBe('10K on Sun 24 Jan, flat course.');
    expect(text(race, 'fitness', 'mi')).toContain('10K in 52:00');
  });

  it('says when strength is off', () => {
    expect(text({ ...race, strength: { mode: 'off' } }, 'strength')).toBe('No strength training.');
  });
});
