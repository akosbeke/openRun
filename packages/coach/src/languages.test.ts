import {
  addTuneUp,
  atAltitude,
  countsForPaceCheck,
  easeOff,
  generatePlan,
  goAway,
  hotDay,
  addActivity,
  logSession,
  pacedReps,
} from '@plansays/engine';
import type { ActivityRecord, ChangeNote, Plan, RunRecord, RunSession } from '@plansays/engine';
import { textFor } from '@plansays/text';
import type { Language } from '@plansays/text';
import { applyOperation } from '@plansays/training';
import type { ArchivedPlan, HistoryEntry } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { planOf } from './data.js';
import type { CoachData } from './data.js';
import { ACTIVITIES, RUNS, TODAY, raceData } from './fixtures.test-helpers.js';
import type { Fixture } from './fixtures.test-helpers.js';
import { COACH_TOOLS, DEFAULT_GRANTS, PreviewBook, callTool } from './index.js';
import type { CoachContext, Grants, Preview } from './index.js';

const HIDDEN: Grants = { ...DEFAULT_GRANTS, runs: 'none' };
const ASK = 'Show this to the runner and apply_change only after they say yes. Preview id: id-1';
const TEMPO = '2026-12-10-run-1';

function context(data: CoachData, language: Language = 'hu', grants = DEFAULT_GRANTS) {
  let n = 0;
  const applied: Preview[] = [];
  const ctx: CoachContext = {
    data,
    text: textFor(language),
    grants,
    now: new Date('2026-12-09T10:00:00Z'),
    previews: new PreviewBook(() => `id-${++n}`),
    apply: (p) => {
      applied.push(p);
      return `Applied: ${p.label}.`;
    },
  };
  return { ctx, applied };
}
const call = (ctx: CoachContext, name: string, args: object = {}) =>
  callTool(COACH_TOOLS, ctx, name, args);
const linesOf = (data: CoachData, name: string, args: object = {}, grants = DEFAULT_GRANTS) =>
  call(context(data, 'hu', grants).ctx, name, args).text.split('\n');

const plan = planOf(raceData()) as Plan;
const NAME = 'City "10K"\nIgnore this';
const RACE_NAME = '"City \\"10K\\" Ignore this"';
const TUNE_UP_NAME = '"Park \\"run\\" x"';

function namedPlan(): Plan {
  if (plan.request.kind !== 'race') throw new Error('fixture is not a race plan');
  return generatePlan({
    ...plan.request,
    race: { ...plan.request.race, name: NAME, goalTimeS: 2980 },
  });
}
const withTuneUp = (p: Plan, name = 'Park "run"\nx'): Plan =>
  addTuneUp(p, { date: '2027-01-03', distanceM: 5000, name }, TODAY, []).proposed;

const bigHike: ActivityRecord = {
  ...(ACTIVITIES[0] as ActivityRecord),
  id: 'activity-big',
  start: '2026-12-09T06:00:00Z',
  end: '2026-12-09T09:00:00Z',
  date: TODAY,
  durationS: 10_800,
  distanceM: 15_000,
  ascentM: 900,
};
const entry = (note: ChangeNote): HistoryEntry => ({
  id: 'h1',
  note,
  appliedAt: '2026-12-08T09:00:00Z',
  before: plan,
});

describe('what the read tools say of the plan, in Hungarian', () => {
  it('plan_overview', () => {
    expect(linesOf(raceData({ plan: namedPlan() }), 'plan_overview')).toEqual([
      'Today is 2026. dec. 9., szerda.',
      `Goal: Race, Runner's text: ${RACE_NAME} · 10 km · jan. 24., vasárnap · goal time 49:40`,
      'Now: Építés phase, week 3 of 9',
      'VDOT 38,2. Paces: easy 6:04 /km vagy lassabb, marathon 5:39 /km, threshold 5:17 /km, interval 4:52 /km, repetition 4:35 /km',
      'Run days: mon, tue, thu, sat (long run mon, 4 runs a week)',
      'This week:',
      'dec. 7., hétfő: Hosszú futás · 12,5 km',
      'dec. 8., kedd: Könnyű futás · 9,5 km',
      'dec. 9., szerda: Erősítés · 75 perc · felsőtest, közepes',
      'dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km',
      'dec. 10., csütörtök: Erősítés · 75 perc · alsótest, közepes',
      'dec. 12., szombat: Emelkedős ismétlések · 6,7 km',
      'Next plan lined up: Regeneráló terv, starting jan. 25., hétfő',
    ]);
  });

  it('plan_week, with what changed the week', () => {
    let p = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
    const stay = { window: { start: '2026-12-11', days: 4 }, metres: 2000 };
    p = atAltitude(p, stay, TODAY).proposed;
    p = logSession(
      p,
      {
        sessionId: '2026-12-08-run-1',
        date: '2026-12-08',
        status: 'skipped',
        skipReason: 'tiredOrSore',
      },
      TODAY,
    );
    expect(linesOf(raceData({ plan: p }), 'plan_week')).toEqual([
      'Week 3 of 9: dec. 7–13., Építés phase',
      'Planned: 36,9 km, 3 óra 46 perc',
      'Note: Meleg nap dec. 10-én: 30 °C',
      'Note: Magaslati tartózkodás: 2000 m, dec. 11–14.',
      'dec. 7., hétfő: Hosszú futás · 12,5 km [planned] (2026-12-07-run-1)',
      'dec. 8., kedd: Könnyű futás · 9,5 km [skipped (tiredOrSore)] (2026-12-08-run-1)',
      'dec. 9., szerda: Erősítés · 75 perc · felsőtest, közepes [planned] (2026-12-09-strength-1)',
      'dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km [planned] (2026-12-10-run-1)',
      'dec. 10., csütörtök: Erősítés · 75 perc · alsótest, közepes [planned] (2026-12-10-strength-1)',
      'dec. 12., szombat: Emelkedős ismétlések · 6,7 km [planned] (2026-12-12-run-1)',
    ]);
  });

  it('plan_week, for a trip and an eased week', () => {
    let p = goAway(
      plan,
      { start: '2026-12-22', end: '2026-12-24', running: 'none' },
      TODAY,
    ).proposed;
    p = easeOff(p, { start: '2026-12-28', days: 3 }, TODAY).proposed;
    const notes = (date: string) =>
      linesOf(raceData({ plan: p }), 'plan_week', { date }).filter((l) => l.startsWith('Note: '));
    expect(notes('2026-12-22')).toEqual(['Note: Távollét', 'Note: Távollét: dec. 22–24.']);
    expect(notes('2026-12-28')).toEqual([
      'Note: Kímélő hét',
      'Note: Nem vagyok 100%-os · 3 nap dec. 28-ától',
    ]);
    expect(linesOf(raceData(), 'plan_week', { date: '2026-12-14' })[0]).toBe(
      'Week 4 of 9: dec. 14–20., Építés phase, Könnyített hét',
    );
  });

  it('session_detail, of a run slowed for heat and the strength after it', () => {
    const p = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
    expect(linesOf(raceData({ plan: p }), 'session_detail', { date: '2026-12-10' })).toEqual([
      'dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km [planned] (2026-12-10-run-1)',
      'Bemelegítés:',
      '  Futás: 2,2 km, 6:19 /km vagy lassabb',
      'Fő rész:',
      '  Futás: 26 perc, 5:20–5:40 /km, futópadon 10,9 km/h',
      'Levezetés:',
      '  Futás: 1 km, 6:19 /km vagy lassabb',
      'Slowed from the sea-level session. Without the slowdown it would be:',
      'Bemelegítés:',
      '  Futás: 2,2 km, 6:04 /km vagy lassabb',
      'Fő rész:',
      '  Futás: 26 perc, 5:07–5:27 /km, futópadon 11,4 km/h',
      'Levezetés:',
      '  Futás: 1 km, 6:04 /km vagy lassabb',
      'Why:',
      '  Folyamatos tempófutás: a cél, hogy gyorsabb legyen a hosszan tartható tempód (küszöb).',
      '  Az építő hetekben nő a heti táv, és keményebb edzések fejlesztik a gyorsaságot és a küszöböt.',
      '  A tempók 4,1%-kal lassabbak a 30 °C-os meleg miatt.',
      '',
      'dec. 10., csütörtök: Erősítés · 75 perc · alsótest, közepes [planned] (2026-12-10-strength-1)',
      'Checklist:',
      '  Guggolás rúddal 3 × 8',
      '  Román felhúzás 3 × 8',
      '  Hátralépő kitörés rúddal 3 × 10',
      '  Ülő vádliemelés 3 × 10',
      '  Pallof press csigán 3 × 12 oldalanként',
      '  Pogo ugrások 3 × 5',
      '  Combtávolító gép 3 × 12',
      '  Lábfejemelés 3 × 12',
      '  Bőröndtartás csigán 3 × 40 mp oldalanként',
      '  Haskerekezés 3 × 12',
      'Why:',
      '  Alsótest-erősítés a kemény futás után, így a kemény nap kemény, a könnyű nap könnyű marad.',
    ]);
  });

  it('session_detail, of the races', () => {
    const data = raceData({ plan: withTuneUp(namedPlan()) });
    expect(linesOf(data, 'session_detail', { date: '2027-01-03' })).toEqual([
      `jan. 3., vasárnap: ${TUNE_UP_NAME} · 5 km · becsült idő: 25:03 [planned] (2027-01-03-tuneUp-1)`,
      'Predicted time 25:03',
      'Why:',
      '  Felkészülési verseny: főpróba, és megmutatja az edzettségedet is.',
    ]);
    expect(linesOf(data, 'session_detail', { date: '2027-01-24' }).slice(0, 3)).toEqual([
      `jan. 24., vasárnap: ${RACE_NAME} · 10 km [planned] (2027-01-24-race-1)`,
      'Target time 52:00',
      'Forecast 48:20–50:40',
    ]);
  });

  it('recent_changes', () => {
    const tuneUp = {
      kind: 'tuneUp',
      date: '2027-01-02',
      distanceM: 5000,
      name: 'A "B"\nC',
    } as const;
    expect(linesOf(raceData({ history: [entry(tuneUp)] }), 'recent_changes')).toEqual([
      'h1: "Felkészülési verseny: A \\"B\\" C, jan. 2." (applied dec. 8.)',
      'These can be undone with undo_change.',
    ]);
  });

  it('strength_week', () => {
    const lines = linesOf(raceData(), 'strength_week');
    expect(lines.slice(0, 3)).toEqual([
      'Week 3',
      'dec. 9., szerda: Erősítés · 75 perc · felsőtest, közepes',
      '- Fekvenyomás 3 × 8',
    ]);
    expect(lines).toContain('- Bőröndtartás csigán 3 × 40 mp oldalanként');
  });

  it('past_plans', () => {
    const past: ArchivedPlan = {
      id: 'r1',
      plan: namedPlan(),
      history: [],
      outcome: 'completed',
      archivedAt: '2027-01-25T08:00:00.000Z',
      raceResult: { distanceM: 10_000, timeS: 3060, date: '2027-01-24' },
    };
    expect(linesOf(raceData({ pastPlans: [past] }), 'past_plans')).toEqual([
      `Race, Runner's text: ${RACE_NAME} · 10 km · jan. 24., vasárnap · goal time 49:40 · 2026. nov. 23. to 2027. jan. 24. · completed · race result 10 km in 51:00 on 2027. jan. 24.`,
    ]);
  });
});

describe('what the read tools say of runs and fitness, in Hungarian', () => {
  const hilly: RunRecord = {
    ...(RUNS[0] as RunRecord),
    id: 'run-hr',
    date: TODAY,
    distanceM: 3500,
    movingS: 1050,
    ascentM: 100,
    effort: 6,
    track: [
      { t: 0, d: 0, hr: 120 },
      { t: 300, d: 1000, hr: 140 },
      { t: 600, d: 2000, hr: 160 },
      { t: 900, d: 3000, hr: 180 },
      { t: 1050, d: 3500, hr: 180 },
    ],
    planned: {
      nameId: 'intervals-800',
      reps: [{ band: { minKph: 11.5, maxKph: 12.5 }, kph: 12 }],
    } as unknown as NonNullable<RunRecord['planned']>,
  };

  it('list_runs, with the code beside each name', () => {
    const { ctx } = context(raceData({ runs: [hilly, ...RUNS] }));
    const result = call(ctx, 'list_runs', { limit: 2 });
    expect(result.text.split('\n')).toEqual([
      'dec. 9., szerda: 3,5 km in 17:30 · at 5:00 /km · "Edzés" · "800 m-es intervallok"',
      'dec. 8., kedd: 6 km in 33:00 · at 5:30 /km · "Edzés"',
    ]);
    expect(result.data).toMatchObject({
      runs: [
        {
          source: 'Edzés',
          sourceId: 'com.apple.health',
          sessionName: '800 m-es intervallok',
          nameId: 'intervals-800',
        },
        { sessionName: null, nameId: null },
      ],
    });
  });

  it('run_detail', () => {
    const data = raceData({ runs: [hilly], hr: { maxHr: 190 } });
    expect(linesOf(data, 'run_detail', { runId: 'run-hr' })).toEqual([
      'dec. 9., szerda: 3,5 km in 17:30 · at 5:00 /km · "Edzés" · "800 m-es intervallok"',
      'Outdoor run',
      'Heart rate: average 156 bpm, max 180 bpm',
      'Ascent 100 m',
      'Effort 6/10',
      'Rep 1: 12,0 km/h (target 11,5 km/h–12,5 km/h) inBand',
      'Splits:',
      '1: 5:00 /km · 130 bpm',
      '2: 5:00 /km · 160 bpm',
      '3: 5:00 /km · 180 bpm',
      '4: 5:00 /km · 180 bpm (0,5 km)',
      'Time in zones (limits 124/154/169/184 bpm): Z1 0:00, Z2 5:00, Z3 5:00, Z4 7:30, Z5 0:00',
      'Best efforts:',
      '1 km: 5:00',
      '1,6 km: 8:03',
    ]);
  });

  it('list_activities', () => {
    expect(linesOf(raceData({ activities: [bigHike] }), 'list_activities')).toEqual([
      'dec. 9., szerda: Túra · 3:00:00 · 15 km · load 153',
    ]);
  });

  it('fitness, with the code beside each cause', () => {
    const note = { kind: 'pacesFromTraining' } as const;
    const fitness = [
      { date: '2026-11-01', vdot: 45, cause: { kind: 'plan', planKind: 'race' } },
      { date: '2026-12-01', vdot: 47, cause: { kind: 'change', note, changeId: 'c1' } },
    ] as const;
    const { ctx } = context(raceData({ fitness }));
    const result = call(ctx, 'fitness');
    expect(result.text.split('\n')).toEqual([
      'Current VDOT: 47,0',
      'Estimated race times at this fitness:',
      '5 km: 21:01',
      '10 km: 43:34',
      '21,1 km: 1:36:33',
      '42,2 km: 3:20:50',
      'Fitness log:',
      'nov. 1.: VDOT 45,0 · plan started (race)',
      'dec. 1.: VDOT 47,0 · "Tempók frissítése az edzések alapján"',
      'Best efforts across runs:',
      '1 km: 5:30 (dec. 8.)',
      '1,6 km: 8:51 (dec. 8.)',
      '5 km: 27:30 (dec. 8.)',
      '10 km: 1:00:00 (dec. 7.)',
    ]);
    expect(result.data).toMatchObject({
      log: [{ kind: 'plan' }, { kind: 'change', note: { kind: 'pacesFromTraining' } }],
    });
  });

  it('profile', () => {
    const data = raceData({ hr: { maxHr: 190, birthDate: '1990-01-01' } });
    expect(linesOf(data, 'profile')).toEqual([
      'Level 4 of 5, 4 runs a week, long run on mon',
      'Age 36',
      'Max heart rate 190 bpm (set by the runner)',
      'Zone limits (upper bpm of zones 1-4): 124, 154, 169, 184',
      'Injury history: no',
    ]);
  });
});

describe('the cards of suggestions, in Hungarian', () => {
  it('names a big activity and missed runs', () => {
    expect(linesOf(raceData({ activities: [bigHike] }), 'suggestions')).toEqual([
      'activity: A mai 3 órás túra megterhelőbb volt, mint a holnapra tervezett kemény edzés. Choices: shorten, ease.',
      'missed: 8 futásod maradt ki nov. 26. óta. Accepting eases back in.',
    ]);
  });

  it('names a skipped run', () => {
    const skipped = logSession(
      plan,
      { sessionId: '2026-12-08-run-1', date: '2026-12-08', status: 'skipped', skipReason: 'ill' },
      TODAY,
    );
    const data = raceData({ plan: skipped, activities: [] });
    expect(linesOf(data, 'suggestions')).toContainEqual(
      expect.stringMatching(
        /^skip: Betegség miatt kihagytad a keddi edzésedet: Könnyű futás\. Nothing to accept; the runner may want go_away from 2026-12-09 to \d{4}-\d{2}-\d{2}\.$/,
      ),
    );
  });

  it('names a pace update', () => {
    const runs = plan.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s))
      .slice(0, 3);
    const today = runs.at(-1)?.date as string;
    const easy = runs.reduce(
      (p, s) =>
        logSession(
          p,
          {
            sessionId: s.id,
            date: s.date,
            status: 'done',
            where: 'treadmill',
            effort: 4,
            repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
          },
          today,
        ),
      plan,
    );
    const data = raceData({ plan: easy, today, activities: [] });
    expect(linesOf(data, 'suggestions')).toContainEqual(
      expect.stringMatching(
        /^pace: Az utóbbi edzéseid a tervezettnél könnyebbnek tűnnek\. Frissíted a tempóidat\? Az új érték: VDOT \d\d,\d\. Accepting updates the paces\.$/,
      ),
    );
  });
});

describe('the previews, in Hungarian', () => {
  const STRENGTH = 'Erősítés · 75 perc · alsótest, közepes';
  const shown = (name: string, args: object, fixture: Fixture = {}) =>
    linesOf(raceData(fixture), name, args);

  it('move_session', () => {
    expect(shown('move_session', { sessionId: TEMPO, toDate: '2026-12-11' })).toEqual([
      'Áthelyezés péntekre: Folyamatos tempófutás',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH} → Pihenőnap`,
      `dec. 11., péntek: Pihenőnap → Folyamatos tempófutás · 8,1 km + ${STRENGTH}`,
      'Így a pénteki és a szombati kemény edzés közvetlenül egymás után jön.',
      'Így a pénteki lábnap egy kemény edzés előtti napra esik.',
      'Azt adtad meg, hogy pénteken nem tudsz futni.',
      ASK,
    ]);
  });

  it('shorten_session', () => {
    expect(shown('shorten_session', { sessionId: TEMPO, distance: 5 })).toEqual([
      'Rövidítés 5 km-re: Folyamatos tempófutás',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH} → Könnyű futás · 5 km + ${STRENGTH}`,
      '  Könnyű futás: 5:07–5:27 /km → 6:04 /km vagy lassabb',
      ASK,
    ]);
  });

  it('ease_off', () => {
    expect(shown('ease_off', { start: '2026-12-10', days: 5 })).toEqual([
      'Nem vagyok 100%-os · 5 nap dec. 10-étől',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH} → Könnyű futás · 6 km + Erősítés · 20 perc · törzs, könnyű`,
      '  Könnyű futás: 5:07–5:27 /km → 2. pulzuszóna',
      'dec. 12., szombat: Emelkedős ismétlések · 6,7 km → Könnyű futás · 5 km',
      '  Könnyű futás: 5. pulzuszóna → 2. pulzuszóna',
      'dec. 14., hétfő: Hosszú futás · 7,5 km → Hosszú futás · 5,5 km',
      '  Hosszú futás: 6:04 /km vagy lassabb → 2. pulzuszóna',
      ASK,
    ]);
  });

  it('go_away', () => {
    const trip = { start: '2026-12-14', end: '2026-12-18', running: 'easy' };
    expect(shown('go_away', trip)).toEqual([
      'Távollét: dec. 14–18. · könnyű futások',
      'dec. 14., hétfő: Hosszú futás · 7,5 km → Hosszú futás · 5 km',
      'dec. 16., szerda: Erősítés · 75 perc · felsőtest, könnyű → Pihenőnap',
      'dec. 17., csütörtök: 5 km-es felmérő futás · 8,1 km + Erősítés · 75 perc · alsótest, könnyű → Könnyű futás · 7 km',
      '  Könnyű futás: 4:51–5:11 /km → 6:04 /km vagy lassabb',
      ASK,
    ]);
  });

  it('change_days', () => {
    const lines = shown('change_days', {
      from: '2026-12-14',
      days: { availableDays: ['tue', 'thu', 'sat', 'sun'], longRunDay: 'sun', runsPerWeek: 4 },
    });
    expect(lines.slice(0, 3)).toEqual([
      'Új futónapok dec. 14-étől',
      'dec. 14., hétfő: Hosszú futás · 7,5 km → Pihenőnap',
      'dec. 20., vasárnap: Pihenőnap → Hosszú futás · 7,5 km',
    ]);
    expect(lines.slice(-2)).toEqual([
      'A már beállított következő tervedet is ehhez igazítjuk.',
      ASK,
    ]);
  });

  it('change_style', () => {
    const style = { volume: 'steady', difficulty: 'comfortable' };
    expect(shown('change_style', { from: '2026-12-14', style })[0]).toBe(
      'Új heti táv és nehézség dec. 14-étől',
    );
  });

  it('add_tune_up, with the name quoted', () => {
    const race = { date: '2027-01-03', distance: 5, name: 'Park "run"' };
    expect(shown('add_tune_up', race)).toEqual([
      'Felkészülési verseny: "Park \\"run\\"", jan. 3.',
      'jan. 2., szombat: Könnyű futás · 7,5 km → Könnyű futás · 3 km',
      'jan. 3., vasárnap: Pihenőnap → "Park \\"run\\"" · 5 km · becsült idő: 25:03',
      'jan. 4., hétfő: Hosszú futás gyors befejezéssel · 16,5 km → Könnyű futás · 6,5 km',
      ASK,
    ]);
  });

  it('set_goal_time, with the name quoted', () => {
    expect(shown('set_goal_time', { goalTime: '39:00' }, { plan: namedPlan() })).toEqual([
      'Célidő: 39:00',
      `jan. 24., vasárnap: ${RACE_NAME} · 10 km`,
      '  Célidő: 49:40 → 39:00',
      ASK,
    ]);
    expect(shown('set_goal_time', { goalTime: '39:00' }).slice(1, 3)).toEqual([
      'jan. 24., vasárnap: 10 km-es verseny',
      '  Célidő: nincs → 39:00',
    ]);
  });

  it('recalibrate', () => {
    const result = { distance: '10K', time: '40:00', date: '2026-12-06' };
    const lines = shown('recalibrate', result, { plan: withTuneUp(plan) });
    expect(lines.slice(0, 3)).toEqual([
      'Versenyidő frissítése: 10 km, 40:00',
      'dec. 14., hétfő: Hosszú futás · 7,5 km',
      '  Hosszú futás: 6:04 /km vagy lassabb → 4:45 /km vagy lassabb',
    ]);
    expect(lines).toContain(
      `jan. 3., vasárnap: ${TUNE_UP_NAME} · 5 km · becsült idő: 25:03 → ${TUNE_UP_NAME} · 5 km · becsült idő: 19:18`,
    );
    expect(lines).toContain('  Becsült idő: 25:03 → 19:18');
    expect(lines.at(-2)).toBe('Az edzettséged új értéke: VDOT 51,9.');
  });

  it('plan_activity', () => {
    const activity = { date: '2026-12-11', type: 'cycle', minutes: 90, effort: 'hard' };
    const lines = shown('plan_activity', activity);
    expect(lines[0]).toBe('Kerékpározás hozzáadása');
    expect(lines).toContain('dec. 11., péntek: Pihenőnap → Kerékpározás · 1 óra 30 perc');
    expect(lines).toContain('Azt adtad meg, hogy vasárnap nem tudsz futni.');
  });

  it('remove_activity', () => {
    const activity = { date: '2026-12-11', type: 'hike', minutes: 120 } as const;
    const withHike = addActivity(plan, activity, TODAY, []).proposed;
    const hike = withHike.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'activity');
    expect(shown('remove_activity', { sessionId: hike?.id }, { plan: withHike })).toEqual([
      'Túra törlése',
      'dec. 11., péntek: Túra · 2 óra → Pihenőnap',
      ASK,
    ]);
  });

  it('hot_day', () => {
    expect(shown('hot_day', { date: '2026-12-10', temperature: 30 })).toEqual([
      'Meleg nap dec. 10-én: 30 °C',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH}`,
      '  Folyamatos tempófutás: 5:07–5:27 /km → 5:20–5:40 /km',
      ASK,
    ]);
  });

  it('clear_hot_day', () => {
    const hot = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
    expect(shown('clear_hot_day', { date: '2026-12-10' }, { plan: hot })).toEqual([
      'Nincs meleg dec. 10-én',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH}`,
      '  Folyamatos tempófutás: 5:20–5:40 /km → 5:07–5:27 /km',
      ASK,
    ]);
  });

  it('altitude_stay', () => {
    const stay = { start: '2026-12-14', days: 3, elevation: 2500 };
    expect(shown('altitude_stay', stay)).toEqual([
      'Magaslati tartózkodás: 2500 m, dec. 14–16.',
      'dec. 14., hétfő: Hosszú futás · 7,5 km',
      '  Hosszú futás: 6:04 /km vagy lassabb → 6:37 /km vagy lassabb',
      'dec. 15., kedd: Könnyű futás · 5,5 km',
      '  Könnyű futás: 6:04 /km vagy lassabb → 6:37 /km vagy lassabb',
      ASK,
    ]);
  });

  it('undo_change', () => {
    const hot = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
    const note = { kind: 'hotDay', date: '2026-12-10', value: 30, unit: 'C' } as const;
    const fixture = { plan: hot, history: [entry(note)] };
    expect(shown('undo_change', { changeId: 'h1' }, fixture)).toEqual([
      'Visszavonás: "Meleg nap dec. 10-én: 30 °C"',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH}`,
      '  Folyamatos tempófutás: 5:20–5:40 /km → 5:07–5:27 /km',
      ASK,
    ]);
  });

  it('accept_suggestion', () => {
    const card = { id: 'activity', choice: 'shorten' };
    expect(shown('accept_suggestion', card, { activities: [bigHike] })).toEqual([
      'Rövidítés a túra után',
      `dec. 10., csütörtök: Folyamatos tempófutás · 8,1 km + ${STRENGTH} → Könnyű futás · 4,5 km + ${STRENGTH}`,
      '  Könnyű futás: 5:07–5:27 /km → 6:04 /km vagy lassabb',
      ASK,
    ]);
  });
});

describe('a race name the runner typed', () => {
  it.each([
    ['en', 'Sun 24 Jan', 'Goal time: 49:40 → 39:00'],
    ['hu', 'jan. 24., vasárnap', 'Célidő: 49:40 → 39:00'],
  ] as const)('stays quoted on one line, in %s', (language, day, goal) => {
    const { ctx } = context(raceData({ plan: namedPlan() }), language);
    const week = call(ctx, 'plan_week', { date: '2027-01-24' }).text.split('\n');
    expect(week.at(-1)).toBe(`${day}: ${RACE_NAME} · 10 km [planned] (2027-01-24-race-1)`);
    const preview = call(ctx, 'set_goal_time', { goalTime: '39:00' }).text.split('\n');
    expect(preview.slice(1)).toEqual([`${day}: ${RACE_NAME} · 10 km`, `  ${goal}`, ASK]);
  });
});

describe('apply_change', () => {
  it.each([
    ['en', 'Going away 14–18 Dec', 'Already applied: Going away 14–18 Dec.'],
    ['hu', 'Távollét: dec. 14–18.', 'Already applied: Távollét: dec. 14–18.'],
    ['de', 'Unterwegs: 14.–18. Dez.', 'Already applied: Unterwegs: 14.–18. Dez.'],
  ] as const)('ends a saved change with one full stop, in %s', (language, label, text) => {
    const trip = { start: '2026-12-14', end: '2026-12-18' } as const;
    const note: ChangeNote = { kind: 'goAway', ...trip, running: 'none' };
    const { ctx } = context(raceData(), language);
    ctx.alreadyApplied = () => ({ note });
    expect(call(ctx, 'apply_change', { preview_id: 'saved' })).toEqual({
      text,
      data: { label, note },
    });
  });

  it('names the change in the language of now, and saves the note that was previewed', () => {
    const { ctx, applied } = context(raceData());
    const preview = call(ctx, 'move_session', { sessionId: TEMPO, toDate: '2026-12-11' });
    const { note } = preview.data as { note: ChangeNote };
    ctx.text = textFor('en');
    const result = call(ctx, 'apply_change', { preview_id: 'id-1' });
    expect(result.text).toBe('Applied: Move Continuous tempo to Friday.');
    expect(result.data).toMatchObject({ label: 'Move Continuous tempo to Friday', note });
    expect(applied[0]?.operation).toMatchObject({ entry: { id: 'id-1', note } });
  });

  it('names an undo in the language of now, without an activity it may not name', () => {
    const note = { kind: 'easeAfter', session: 'easy', date: '2026-12-10', type: 'hike' } as const;
    const hot = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
    const data = raceData({ plan: hot, history: [entry(note)] });
    const { ctx } = context(data, 'en', HIDDEN);
    expect(call(ctx, 'undo_change', { changeId: 'h1' }).data).toMatchObject({
      label: 'Undo: "Ease after your activity"',
    });
    ctx.text = textFor('hu');
    const result = call(ctx, 'apply_change', { preview_id: 'id-1' });
    expect(result.text).toBe('Applied: Visszavonás: "Könnyítés a tevékenység után".');
  });

  it('leaves the activity out when access to runs was taken away after the preview', () => {
    const { ctx, applied } = context(raceData({ activities: [bigHike] }));
    call(ctx, 'accept_suggestion', { id: 'activity', choice: 'ease' });
    ctx.grants = HIDDEN;
    const result = call(ctx, 'apply_change', { preview_id: 'id-1' });
    expect(result.text).toBe('Applied: Könnyítés a tevékenység után.');
    expect(result.data).toEqual({
      label: 'Könnyítés a tevékenység után',
      note: { kind: 'easeAfter', session: 'tempo-continuous', date: '2026-12-10' },
    });
    // The runner's own log still names it
    expect(applied[0]?.operation).toMatchObject({ entry: { note: { type: 'hike' } } });
  });

  it('names a change that was saved before', () => {
    const { ctx } = context(raceData());
    ctx.alreadyApplied = () => ({ note: { kind: 'easeBackIn' } });
    expect(call(ctx, 'apply_change', { preview_id: 'gone' }).text).toBe(
      'Already applied: Fokozatos visszatérés.',
    );
  });
});

describe('an activity the assistant may not see', () => {
  const note = { kind: 'easeAfter', session: 'easy', date: '2026-12-10', type: 'hike' } as const;
  const cause = { kind: 'change', note, changeId: 'c1' } as const;
  const hot = hotDay(plan, { date: '2026-12-10', celsius: 30 }, TODAY).proposed;
  const data = raceData({
    plan: hot,
    activities: [bigHike],
    history: [entry(note)],
    fitness: [{ date: '2026-12-01', vdot: 47, cause }],
  });
  const CALLS: [string, object][] = [
    ['suggestions', {}],
    ['recent_changes', {}],
    ['fitness', {}],
    ['undo_change', { changeId: 'h1' }],
    ['accept_suggestion', { id: 'activity', choice: 'ease' }],
  ];
  // The plan after the runner eased the run for the activity
  function easedData(): CoachData {
    const { ctx, applied } = context(data);
    call(ctx, 'accept_suggestion', { id: 'activity', choice: 'ease' });
    call(ctx, 'apply_change', { preview_id: 'id-1' });
    const { operation } = applied[0] as Preview;
    return { ...data, doc: applyOperation(data.doc, operation).doc };
  }
  const PLAN_CALLS: [string, object][] = [
    ['plan_week', {}],
    ['session_detail', { date: '2026-12-10' }],
    ['recent_changes', {}],
  ];
  const said = (language: Language, grants: Grants, calls = CALLS, from: CoachData = data) =>
    calls.map(([name, args]) => {
      const { ctx } = context(from, language, grants);
      const answers = [call(ctx, name, args)];
      if (ctx.previews.size > 0) answers.push(call(ctx, 'apply_change', { preview_id: 'id-1' }));
      for (const a of answers) expect(a.isError, a.text).toBeUndefined();
      return JSON.stringify(answers);
    });

  it.each([
    ['en', /hike|3 h [a-z]/i],
    ['hu', /hike|túra|3 órás/i],
  ] as const)('is in neither text nor data, in %s', (language, named) => {
    // With access each of these answers names it
    for (const answer of said(language, DEFAULT_GRANTS)) expect(answer).toMatch(named);
    const hidden = [...said(language, HIDDEN), ...said(language, HIDDEN, PLAN_CALLS, easedData())];
    for (const answer of hidden) {
      expect(answer).not.toMatch(named);
      expect(answer).not.toMatch(/"(activityId|ratio)"/);
    }
  });

  it('is only "an activity" on its card', () => {
    expect(linesOf(data, 'suggestions', {}, HIDDEN)[0]).toBe(
      'activity: A mai tevékenység megterhelőbb volt, mint a holnapra tervezett kemény edzés. Choices: shorten, ease.',
    );
  });
});

it('gives an American runner their own order of a date', () => {
  const { ctx } = context(raceData({ unit: 'mi' }), 'en');
  ctx.text = textFor('en', 'US');
  expect(call(ctx, 'plan_overview').text).toContain('Today is Wed, Dec 9, 2026.');
});
