import type {
  ActivitySession,
  ActivitySuggestion,
  ActivityType,
  RunSession,
  SkipSuggestion,
  TuneUpSession,
} from '@plansays/engine';
import { textFor } from '../../text.js';

const { suggestion } = textFor('de').adjust;

type Compared = Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>;

describe('a big activity', () => {
  it.each<[ActivityType, number, Compared, string]>([
    [
      'hike',
      3 * 3600,
      { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
      'Deine Wanderung von gestern (3 h) war anstrengender, als dein langer Lauf heute wird.',
    ],
    [
      'walk',
      5400,
      { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
      'Dein Spaziergang von heute (1 h 30 min) war etwa so anstrengend, wie deine harte Einheit morgen wird.',
    ],
    [
      'stairs',
      3000,
      { when: 'today', comparison: 'nearly', run: 'long', runDay: 'tomorrow' },
      'Dein Treppentraining von heute (50 min) war fast so anstrengend, wie dein langer Lauf morgen wird.',
    ],
    [
      'other',
      7200,
      { when: 'yesterday', comparison: 'harder', run: 'quality', runDay: 'today' },
      'Deine Aktivität von gestern (2 h) war anstrengender, als deine harte Einheit heute wird.',
    ],
  ])('%s for %s s', (type, durationS, compared, text) => {
    expect(suggestion.activity.summary({ type, durationS }, compared)).toBe(text);
  });

  it('offers to ease the run', () => {
    const { title, question, shorten, ease } = suggestion.activity;
    expect([title, question, shorten, ease]).toEqual([
      'Anstrengende Aktivität',
      'Soll der Lauf leichter werden?',
      'Kürzen',
      'Leichter machen',
    ]);
  });
});

it('counts missed runs and offers to ease back in', () => {
  const { title, summary, question, ease, ranThem } = suggestion.missed;
  const since = '2026-12-07';
  expect([1, 2, 5, 10].map((missed) => summary({ missed, since, fullWeek: false }))).toEqual([
    'Seit Montag, 7. Dez., hast du 1 Lauf verpasst.',
    'Seit Montag, 7. Dez., hast du 2 Läufe verpasst.',
    'Seit Montag, 7. Dez., hast du 5 Läufe verpasst.',
    'Seit Montag, 7. Dez., hast du 10 Läufe verpasst.',
  ]);
  expect(summary({ missed: 4, since, fullWeek: true })).toBe(
    'Du hast alle Läufe einer Woche verpasst.',
  );
  expect([title, question, ease, ranThem]).toEqual([
    'Verpasste Läufe',
    'Langsam wieder einsteigen?',
    'Langsam wieder einsteigen',
    'Bin ich gelaufen',
  ]);
});

it('suggests other paces', () => {
  const { title, summary, review, why } = suggestion.pace;
  expect(summary('up', 44)).toBe(
    'Deine letzten Einheiten wirken leichter als geplant. Paces auf VDOT 44,0 aktualisieren?',
  );
  expect(summary('down', 41.52)).toBe(
    'Deine letzten Einheiten wirken anstrengender als geplant. Paces auf VDOT 41,5 aktualisieren?',
  );
  expect([title, review, why]).toEqual(['Pace-Vorschlag', 'Ansehen', 'Warum']);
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
    [
      'tiredOrSore',
      '2026-12-08',
      'Du hast heute deine 400er-Wiederholungen ausgelassen, weil du müde warst oder Muskelkater hattest.',
    ],
    [
      'ill',
      '2026-12-09',
      'Du hast am Dienstag deine 400er-Wiederholungen ausgelassen, weil du krank warst.',
    ],
    [
      'injured',
      '2026-12-09',
      'Du hast am Dienstag deine 400er-Wiederholungen ausgelassen, weil du verletzt warst.',
    ],
  ])('%s, on %s', (reason, today, text) => {
    expect(suggestion.skip.summary(run, reason, today, 'km')).toBe(text);
  });

  it.each<[RunSession['nameId'], string]>([
    ['easy', 'deinen lockeren Lauf'],
    ['pyramid', 'deine Pyramide'],
    ['run-walk', 'dein Geh-Lauf-Training'],
  ])('%s has its article', (nameId, said) => {
    expect(suggestion.skip.summary({ ...run, nameId }, 'ill', '2026-12-08', 'km')).toBe(
      `Du hast heute ${said} ausgelassen, weil du krank warst.`,
    );
  });

  it.each([
    [undefined, 'deinen Testwettkampf über 5 km'],
    ['Rund um Wien', 'deinen Testwettkampf „Rund um Wien“'],
  ])('leaves a name the runner gave as it is: %s', (name, said) => {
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
    expect(suggestion.skip.summary(tuneUp, 'ill', '2026-12-08', 'km')).toBe(
      `Du hast heute ${said} ausgelassen, weil du krank warst.`,
    );
  });

  it('has the name of an activity', () => {
    expect(suggestion.skip.summary(hike, 'ill', '2026-12-08', 'mi')).toBe(
      'Du hast heute deine Wanderung ausgelassen, weil du krank warst.',
    );
  });

  it('offers days off or easier ones', () => {
    const { title, question, action } = suggestion.skip;
    expect(title).toBe('Ausgelassener Lauf');
    expect(question).toEqual({
      away: 'Ein paar Tage freinehmen?',
      easing: 'Ein paar Tage kürzertreten?',
    });
    expect(action).toEqual({ away: 'Tage freinehmen', easing: 'Kürzertreten' });
  });
});
