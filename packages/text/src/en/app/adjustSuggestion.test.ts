import type {
  ActivitySession,
  ActivitySuggestion,
  ActivityType,
  RunSession,
  SkipSuggestion,
  TuneUpSession,
} from '@plansays/engine';
import { textFor } from '../../text.js';

const { suggestion } = textFor('en').adjust;
const us = textFor('en', 'US').adjust.suggestion;
const german = textFor('en', 'DE').adjust.suggestion;

type Compared = Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>;

describe('a big activity', () => {
  it.each<[ActivityType, number, Compared, string]>([
    [
      'hike',
      3 * 3600,
      { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
      'Your 3 h hike yesterday was harder than your long run today.',
    ],
    [
      'cycle',
      5400,
      { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
      'Your 1 h 30 min ride today was about as hard as your workout tomorrow.',
    ],
    [
      'hiit',
      3000,
      { when: 'today', comparison: 'nearly', run: 'long', runDay: 'today' },
      'Your 50 min HIIT session today was nearly as hard as your long run today.',
    ],
    [
      'other',
      7200,
      { when: 'yesterday', comparison: 'harder', run: 'quality', runDay: 'today' },
      'Your 2 h activity yesterday was harder than your workout today.',
    ],
  ])('%s for %s s', (type, durationS, compared, text) => {
    expect(suggestion.activity.summary({ type, durationS }, compared)).toBe(text);
  });
});

describe('missed runs', () => {
  it('are counted since the first', () => {
    const missed = { missed: 4, since: '2026-12-07', fullWeek: false };
    expect(suggestion.missed.summary(missed)).toBe("You've missed 4 runs since Mon 7 Dec.");
    expect(us.missed.summary(missed)).toBe("You've missed 4 runs since Mon, Dec 7.");
  });

  it('are a week when none of it was run', () => {
    expect(suggestion.missed.summary({ missed: 4, since: '2026-12-07', fullWeek: true })).toBe(
      "You've missed a week of runs.",
    );
  });
});

it('suggests other paces', () => {
  expect(suggestion.pace.summary('up', 44)).toBe(
    'Your last sessions look easier than planned. Update paces to VDOT 44.0?',
  );
  expect(suggestion.pace.summary('down', 41.52)).toBe(
    'Your last sessions look harder than planned. Update paces to VDOT 41.5?',
  );
  expect(german.pace.summary('up', 44.2)).toBe(
    'Your last sessions look easier than planned. Update paces to VDOT 44,2?',
  );
});

describe('a skipped session', () => {
  const run: RunSession = {
    kind: 'run',
    id: '2026-12-08-run-1',
    date: '2026-12-08',
    templateId: 'reps-400',
    nameId: 'reps-400',
    purpose: 'speed',
    quality: true,
    effort: 5,
    why: [],
    estimatedDurationS: 2700,
    blocks: [],
  };
  const hike: ActivitySession = {
    kind: 'activity',
    id: '2026-12-08-activity-1',
    date: '2026-12-08',
    type: 'hike',
    minutes: 150,
    why: [],
  };

  it.each<[SkipSuggestion['reason'], string, string]>([
    ['tiredOrSore', '2026-12-08', "You skipped today's 400 m reps because you were tired or sore."],
    ['ill', '2026-12-09', "You skipped Tuesday's 400 m reps because you were ill."],
    ['injured', '2026-12-09', "You skipped Tuesday's 400 m reps because you were injured."],
  ])('%s, on %s', (reason, today, text) => {
    expect(suggestion.skip.summary(run, reason, today, 'km')).toBe(text);
  });

  it.each([
    [undefined, "You skipped today's tune-up 5K because you were ill."],
    ['Park Run', "You skipped today's Park Run because you were ill."],
  ])('keeps the capitals of a name the runner gave: %s', (name, text) => {
    const tuneUp: TuneUpSession = {
      kind: 'tuneUp',
      id: '2026-12-08-tuneUp-1',
      date: '2026-12-08',
      ...(name !== undefined && { name }),
      distanceM: 5000,
      targetTimeS: 1500,
      goal: false,
      effort: 5,
      why: [],
    };
    expect(suggestion.skip.summary(tuneUp, 'ill', '2026-12-08', 'km')).toBe(text);
  });

  it('has the name of the session', () => {
    expect(suggestion.skip.summary(hike, 'ill', '2026-12-08', 'mi')).toBe(
      "You skipped today's hike because you were ill.",
    );
  });
});
