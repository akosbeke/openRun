import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { Measure } from '../../format.js';
import type { Rich } from '../../rich.js';
import type { AnyLanguage } from '../../shape.js';
import { textFor } from '../../text.js';
import type { Text } from '../../text.js';

const { shared } = textFor('en');
const words = (value: Measure) => value.map((part) => part.text).join(' ');

// Fails the type check when an entry's type is its English words, which no other language could fill.
// format and language are left out: they hold codes, the decimal separator and the language
const inAnyLanguage: AnyLanguage<Omit<Text, 'format' | 'language'>> = textFor('en');

describe('text of the app', () => {
  it('has a shape every language can fill', () => {
    expect(inAnyLanguage.shared.cancel).toBe('Cancel');
    // @ts-expect-error: typed as its English words
    const leaked: AnyLanguage<{ feel: () => 'easy' | 'hard' }> = { feel: () => 'easy' };
    expect(leaked.feel()).toBe('easy');
  });

  it('takes marked sentences only with their marks named', () => {
    const link = { mark: 'link', text: 'Change it' } as const;
    const named: AnyLanguage<{ hint: Rich<'link'> }> = { hint: ['Too late. ', link] };
    // @ts-expect-error: any mark, so a screen could leave one out
    const anyMark: AnyLanguage<{ hint: Rich<string> }> = { hint: ['Too late. ', link] };
    // @ts-expect-error: typed as its English words
    const leaked: AnyLanguage<{ hint: readonly 'Too late.'[] }> = { hint: ['Too late.'] };
    // @ts-expect-error: a marked text typed as its English words
    const inMark: AnyLanguage<{ hint: readonly (typeof link)[] }> = { hint: [link] };
    expect([named, anyMark, leaked, inMark].map(({ hint }) => hint.length)).toEqual([2, 2, 1, 1]);
  });
});

describe('places', () => {
  it('names each place, and the way back to it', () => {
    expect(
      Object.entries(shared.place).map(([place, name]) => [
        place,
        name,
        shared.backTo[place as keyof typeof shared.backTo],
      ]),
    ).toEqual([
      ['today', 'Today', 'Back to Today'],
      ['plan', 'Plan', 'Back to Plan'],
      ['weeks', 'All weeks', 'Back to All weeks'],
      ['yourPlans', 'Your plans', 'Back to Your plans'],
      ['paces', 'Paces and zones', 'Back to Paces and zones'],
      ['changes', 'Changes', 'Back to Changes'],
      ['activity', 'Activity', 'Back to Activity'],
      ['allActivities', 'All activities', 'Back to All activities'],
      ['records', 'Records', 'Back to Records'],
      ['fitness', 'Fitness', 'Back to Fitness'],
      ['settings', 'Settings', 'Back to Settings'],
      ['calendar', 'Calendar', 'Back to Calendar'],
      ['garmin', 'Garmin, COROS and Suunto', 'Back to Garmin, COROS and Suunto'],
      ['server', 'Your server', 'Back to Your server'],
      ['data', 'Your data', 'Back to Your data'],
      ['developer', 'Developer', 'Back to Developer'],
      ['run', 'Run', 'Back to Run'],
      ['workout', 'Workout', 'Back to Workout'],
      ['pastPlan', 'Past plan', 'Back to Past plan'],
    ]);
  });
});

describe('race distances', () => {
  it('names each on a button and as a title', () => {
    expect(shared.distanceLabel).toEqual({
      '1k': '1K',
      mile: '1 mile',
      '5k': '5K',
      '10k': '10K',
      half: 'Half',
      marathon: 'Marathon',
    });
    expect(shared.distanceTitle).toEqual({
      '1k': '1K',
      mile: '1 mile',
      '5k': '5K',
      '10k': '10K',
      half: 'Half marathon',
      marathon: 'Marathon',
    });
  });
});

it('names a day in a title', () => {
  expect(shared.weekdayTitle('2026-12-21')).toBe('Monday');
});

describe('raceCountdown', () => {
  it.each([
    [84, 'Race in', '12 weeks'],
    [9, 'Race in', '1 week 2 days'],
    [8, 'Race in', '1 week 1 day'],
    [7, 'Race in', '1 week'],
    [2, 'Race in', '2 days'],
    [1, 'Race in', '1 day'],
    [0, 'Race', 'Today'],
    [-1, 'Race was', '1 day ago'],
    [-10, 'Race was', '10 days ago'],
  ])('%s days: %s, %s', (days, label, value) => {
    const said = shared.raceCountdown(days);
    expect([said.label, words(said.value)]).toEqual([label, value]);
  });

  it('sets its numbers apart from its words', () => {
    expect(shared.raceCountdown(9).value).toEqual([
      { text: '1', num: true },
      { text: 'week', num: false },
      { text: '2', num: true },
      { text: 'days', num: false },
    ]);
  });
});

describe('planName', () => {
  const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
  const named = (r: Partial<typeof race.race>) => ({ ...race, race: { ...race.race, ...r } });

  it('is the name the runner gave, else the distance in the unit', () => {
    expect(shared.planName(named({ name: 'Park run' }), 'km')).toBe('Park run');
    expect(shared.planName(named({ name: '' }), 'km')).toBe('10 km race');
    expect(shared.planName(named({ name: '' }), 'mi')).toBe('10K race');
    expect(shared.planName(named({ name: '', distance: { customM: 15_000 } }), 'mi')).toBe(
      '9.3 mi race',
    );
  });

  it('is the kind of plan without a race', () => {
    const kinds = Object.values(RUNNERS)
      .map((r) => r as PlanRequest)
      .filter((r) => r.kind !== 'race')
      .map((r) => [r.kind, shared.planName(r, 'km')]);
    expect(Object.fromEntries(kinds)).toEqual({
      runWalk: 'Run/walk plan',
      base: 'Base plan',
      recovery: 'Recovery plan',
    });
  });
});

it('shows how to write a distance as the region does', () => {
  expect(textFor('en', 'IE').shared.distanceHint).toBe('Write the distance as 5 or 7.5.');
  expect(textFor('en', 'DE').shared.distanceHint).toBe('Write the distance as 5 or 7,5.');
});
