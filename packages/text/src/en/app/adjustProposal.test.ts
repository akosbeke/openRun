import type {
  ActivitySession,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
  WeekTotals,
} from '@plansays/engine';
import { textFor } from '../../text.js';

const { proposal } = textFor('en').adjust;

const run: RunSession = {
  kind: 'run',
  id: '2026-12-31-run-1',
  date: '2026-12-31',
  templateId: 'reps-400',
  nameId: 'reps-400',
  purpose: 'speed',
  quality: true,
  effort: 5,
  why: [],
  estimatedDurationS: 2700,
  estimatedDistanceM: 8000,
  blocks: [],
};
const strength: StrengthSession = {
  kind: 'strength',
  id: '2026-12-31-strength-1',
  date: '2026-12-31',
  slot: 'A',
  type: 'lower',
  intensity: 'moderate',
  minutes: 45,
  why: [],
};
const race: RaceSession = {
  kind: 'race',
  id: '2026-12-31-race-1',
  date: '2026-12-31',
  distanceM: 10_000,
  targetTimeS: 2980,
  effort: 5,
  why: [],
};
const hike: ActivitySession = {
  kind: 'activity',
  id: '2026-12-31-activity-1',
  date: '2026-12-31',
  type: 'hike',
  minutes: 150,
  why: [],
};

describe('the sessions of a day', () => {
  it.each<[string, readonly Session[], string, string, string]>([
    ['none', [], 'Rest', '', 'Rest'],
    ['one', [run], '400 m reps', '8 km', '400 m reps'],
    ['two', [run, strength], '400 m reps + Strength', '8 km · 45 min', '400 m reps, Strength'],
    ['others', [hike, race], 'Hike + 10K race', '2 h 30 min · 10 km', 'Hike, 10K race'],
  ])('%s', (_, sessions, names, sizes, inWeek) => {
    expect(proposal.names(sessions, 'km')).toBe(names);
    expect(proposal.sizes(sessions, 'km')).toBe(sizes);
    expect(textFor('en').adjust.move.day(sessions, 'km')).toBe(inWeek);
  });

  it('are sized in the unit', () => {
    expect(proposal.sizes([run, strength], 'mi')).toBe('5 mi · 45 min');
  });
});

describe('the weeks that change', () => {
  it('are named', () => {
    expect(proposal.weeks(3, 3)).toBe('Week 3');
    expect(proposal.weeks(3, 6)).toBe('Weeks 3–6');
    expect(proposal.changesInWeek(3)).toBe('Week 3 changes');
  });

  it.each([
    [0, '0 more weeks changed'],
    [1, '1 more week changed'],
    [2, '2 more weeks changed'],
  ])('%s are hidden', (n, text) => {
    expect(proposal.moreWeeks(n)).toBe(text);
  });
});

describe('the total of a week that a session moved into or out of', () => {
  const byDistance = (metres: number): WeekTotals => ({
    plannedDurationS: 9000,
    plannedDistanceM: metres,
  });
  const byTime = (minutes: number): WeekTotals => ({ plannedDurationS: minutes * 60 });

  it.each([
    [
      'en',
      'Week 6: 39 → 55 km',
      'Week 6: from 39 to 55 km',
      'Week 6: 2 h 05 min → 50 min',
      'Week 6: from 2 h 05 min to 50 min',
    ],
    [
      'de',
      'Woche 6: 39 → 55 km',
      'Woche 6: von 39 auf 55 km',
      'Woche 6: 2 h 5 min → 50 min',
      'Woche 6: von 2 h 5 min auf 50 min',
    ],
    [
      'hu',
      '6. hét: 39 → 55 km',
      '6. hét: 39 km helyett 55 km',
      '6. hét: 2 óra 5 perc → 50 perc',
      '6. hét: 2 óra 5 perc helyett 50 perc',
    ],
  ] as const)('%s', (language, distance, distanceSpoken, time, timeSpoken) => {
    const { weekChange, weekChangeSpoken } = textFor(language).adjust.proposal;
    const [km39, km55] = [byDistance(39_000), byDistance(55_000)];
    expect(weekChange(6, km39, km55, 'km')).toBe(distance);
    expect(weekChangeSpoken(6, km39, km55, 'km')).toBe(distanceSpoken);
    expect(weekChange(6, byTime(125), byTime(50), 'km')).toBe(time);
    expect(weekChangeSpoken(6, byTime(125), byTime(50), 'km')).toBe(timeSpoken);
  });

  it('is in the unit, and by time when a side has no distance', () => {
    expect(proposal.weekChange(6, byDistance(39_000), byDistance(55_000), 'mi')).toBe(
      'Week 6: 24.2 → 34.2 mi',
    );
    expect(proposal.weekChange(6, byDistance(39_000), byTime(50), 'km')).toBe(
      'Week 6: 2 h 30 min → 50 min',
    );
  });
});

it.each([
  [0, '0 changes made after it wait until you choose. Dropping it keeps them.'],
  [1, '1 change made after it waits until you choose. Dropping it keeps that change.'],
  [2, '2 changes made after it wait until you choose. Dropping it keeps them.'],
])('%s changes wait behind one that is checked again', (n, text) => {
  expect(proposal.recheck.behind(n)).toBe(text);
});
