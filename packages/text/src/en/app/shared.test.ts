import type { PlanRequest } from '@openrun/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { Measure } from '../../format.js';
import type { Rich } from '../../rich.js';
import type { AnyLanguage } from '../../shape.js';
import { textFor } from '../../text.js';
import type { Text } from '../../text.js';

const { shared } = textFor('en');
const words = (value: Measure) => value.map((part) => part.text).join(' ');

// Fails the type check when an entry's type is its English words, which no other language could fill.
// format is left out: it holds the decimal separator, a code
const inAnyLanguage: AnyLanguage<Omit<Text, 'format'>> = textFor('en');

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
      ['activity', 'Activity', 'Back to Activity'],
      ['allActivities', 'All activities', 'Back to All activities'],
      ['records', 'Records', 'Back to Records'],
      ['fitness', 'Fitness', 'Back to Fitness'],
      ['settings', 'Settings', 'Back to Settings'],
      ['server', 'Your server', 'Back to Your server'],
      ['data', 'Your data', 'Back to Your data'],
      ['run', 'Run', 'Back to Run'],
      ['workout', 'Workout', 'Back to Workout'],
      ['pastPlan', 'Past plan', 'Back to Past plan'],
    ]);
  });
});

describe('race distances', () => {
  it('names each on a button, as a title and in a sentence', () => {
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
    expect(shared.distanceInSentence).toEqual({
      '1k': '1K',
      mile: '1 mile',
      '5k': '5K',
      '10k': '10K',
      half: 'half marathon',
      marathon: 'marathon',
    });
  });
});

describe('ago', () => {
  it.each([
    [-5, 'just now'],
    [0, 'just now'],
    [1, '1 minute ago'],
    [2, '2 minutes ago'],
    [59, '59 minutes ago'],
    [60, '1 hour ago'],
    [300, '5 hours ago'],
    [1439, '23 hours ago'],
    [1440, '1 day ago'],
    [21_600, '15 days ago'],
  ])('%s minutes is %s', (minutes, said) => {
    expect(shared.ago(minutes)).toBe(said);
  });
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
