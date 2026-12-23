import type {
  ActivitySession,
  RaceSession,
  RunSession,
  Session,
  StrengthSession,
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

it.each([
  [0, '0 changes made after it wait until you choose. Dropping it keeps them.'],
  [1, '1 change made after it waits until you choose. Dropping it keeps that change.'],
  [2, '2 changes made after it wait until you choose. Dropping it keeps them.'],
])('%s changes wait behind one that is checked again', (n, text) => {
  expect(proposal.recheck.behind(n)).toBe(text);
});
