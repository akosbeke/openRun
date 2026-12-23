import type {
  ActivitySession,
  ActivitySuggestion,
  ActivityType,
  RunSession,
  SkipSuggestion,
  TuneUpSession,
} from '@plansays/engine';
import { textFor } from '../../text.js';

const { suggestion } = textFor('hu').adjust;

type Compared = Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>;

describe('a big activity', () => {
  it.each<[ActivityType, number, Compared, string]>([
    [
      'hike',
      3 * 3600,
      { when: 'yesterday', comparison: 'harder', run: 'long', runDay: 'today' },
      'A tegnapi 3 órás túra megterhelőbb volt, mint a mára tervezett hosszú futás.',
    ],
    [
      'cycle',
      5400,
      { when: 'today', comparison: 'aboutAs', run: 'quality', runDay: 'tomorrow' },
      'A mai 1 óra 30 perces kerékpározás nagyjából annyira volt megterhelő, mint a holnapra tervezett kemény edzés.',
    ],
    [
      'hiit',
      3000,
      { when: 'today', comparison: 'nearly', run: 'long', runDay: 'today' },
      'A mai 50 perces HIIT-edzés majdnem annyira volt megterhelő, mint a mára tervezett hosszú futás.',
    ],
    [
      'other',
      7200,
      { when: 'yesterday', comparison: 'harder', run: 'quality', runDay: 'today' },
      'A tegnapi 2 órás tevékenység megterhelőbb volt, mint a mára tervezett kemény edzés.',
    ],
  ])('%s for %s s', (type, durationS, compared, text) => {
    expect(suggestion.activity.summary({ type, durationS }, compared)).toBe(text);
  });

  it('offers to ease the run', () => {
    const { title, question, shorten, ease } = suggestion.activity;
    expect([title, question, shorten, ease]).toEqual([
      'Megterhelő tevékenység',
      'Legyen könnyebb a futás?',
      'Rövidítés',
      'Könnyítés',
    ]);
  });
});

it('counts missed runs and offers to ease back in', () => {
  const { title, summary, question, ease, ranThem } = suggestion.missed;
  const since = '2026-12-07';
  expect([1, 2, 5].map((missed) => summary({ missed, since, fullWeek: false }))).toEqual([
    '1 futásod maradt ki dec. 7. óta.',
    '2 futásod maradt ki dec. 7. óta.',
    '5 futásod maradt ki dec. 7. óta.',
  ]);
  expect(summary({ missed: 4, since, fullWeek: true })).toBe('Egy hétnyi futásod kimaradt.');
  expect([title, question, ease, ranThem]).toEqual([
    'Kimaradt futások',
    'Visszatérsz fokozatosan?',
    'Fokozatos visszatérés',
    'Lefutottam őket',
  ]);
});

it('suggests other paces', () => {
  const { title, summary, review, why } = suggestion.pace;
  expect(summary('up', 44)).toBe(
    'Az utóbbi edzéseid a tervezettnél könnyebbnek tűnnek. Frissíted a tempóidat? Az új érték: VDOT 44,0.',
  );
  expect(summary('down', 41.52)).toBe(
    'Az utóbbi edzéseid a tervezettnél nehezebbnek tűnnek. Frissíted a tempóidat? Az új érték: VDOT 41,5.',
  );
  expect([title, review, why]).toEqual(['Tempójavaslat', 'Előnézet', 'Miért?']);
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
      'Fáradtság vagy izomláz miatt kihagytad a mai edzésedet: 400 m-es ismétlések.',
    ],
    ['ill', '2026-12-09', 'Betegség miatt kihagytad a keddi edzésedet: 400 m-es ismétlések.'],
    ['injured', '2026-12-09', 'Sérülés miatt kihagytad a keddi edzésedet: 400 m-es ismétlések.'],
  ])('%s, on %s', (reason, today, text) => {
    expect(suggestion.skip.summary(run, reason, today, 'km')).toBe(text);
  });

  it.each([
    ['2026-12-07', 'hétfői'],
    ['2026-12-08', 'keddi'],
    ['2026-12-09', 'szerdai'],
    ['2026-12-10', 'csütörtöki'],
    ['2026-12-11', 'pénteki'],
    ['2026-12-12', 'szombati'],
    ['2026-12-13', 'vasárnapi'],
  ])('on %s is the %s one', (date, day) => {
    expect(suggestion.skip.summary({ ...run, date }, 'ill', '2026-12-14', 'km')).toBe(
      `Betegség miatt kihagytad a ${day} edzésedet: 400 m-es ismétlések.`,
    );
  });

  it.each([
    [undefined, 'Felkészülési 5 km'],
    ['Balaton Félmaraton', 'Balaton Félmaraton'],
    ['Wien', 'Wien'],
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
      `Betegség miatt kihagytad a mai edzésedet: ${said}.`,
    );
  });

  it('has the name of an activity', () => {
    expect(suggestion.skip.summary(hike, 'ill', '2026-12-08', 'mi')).toBe(
      'Betegség miatt kihagytad a mai edzésedet: Túra.',
    );
  });

  it('offers days off or easier ones', () => {
    const { title, question, action } = suggestion.skip;
    expect(title).toBe('Kihagyott futás');
    expect(question).toEqual({
      away: 'Kiveszel pár nap pihenőt?',
      easing: 'Visszaveszel pár napig a terhelésből?',
    });
    expect(action).toEqual({ away: 'Pár nap pihenő', easing: 'Pár könnyebb nap' });
  });
});
