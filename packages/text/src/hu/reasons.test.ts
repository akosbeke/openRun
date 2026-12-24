import { InvalidRequestError, generatePlan, withUnit } from '@plansays/engine';
import type { DistanceUnit, PlanRequest, Reason, ReasonCode } from '@plansays/engine';
import { RUNNERS } from '../../../engine/src/fixtures/runners.js';
import { hungarianFormat } from './format.js';
import { reasonTexts } from './reasons.js';

const { reason: explain, warnings } = reasonTexts(hungarianFormat());

type ParamsOf<C extends ReasonCode> =
  Extract<Reason, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];
const NONE = undefined;
const SAT = '2026-12-12';

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ReasonCode]: readonly Case<ParamsOf<C>>[] } = {
  PHASE_PURPOSE: [
    [
      { phase: 'leadIn' },
      'A bevezető napokon fokozatosan ráállsz a tervre, mielőtt elkezdődik az első teljes hét.',
    ],
    [
      { phase: 'runWalk' },
      'A futás-séta hetekben kialakul a rutin, és az izmaid, inaid hozzászoknak a folyamatos futás terheléséhez.',
    ],
    [{ phase: 'base' }, 'Az alapozó hetek főleg könnyű futással növelik az aerob állóképességet.'],
    [
      { phase: 'build' },
      'Az építő hetekben nő a heti táv, és keményebb edzések fejlesztik a gyorsaságot és a küszöböt.',
    ],
    [
      { phase: 'peak' },
      'A csúcshetekben jönnek a legkeményebb, a versenyhez leginkább hasonló edzések.',
    ],
    [
      { phase: 'taper' },
      'A taper heteiben csökken a heti táv, de marad némi intenzitás, hogy frissen állj rajthoz.',
    ],
    [
      { phase: 'recovery' },
      'A regeneráló hetekben rövid, könnyű futások mellett heveri ki a szervezeted a versenyt.',
    ],
  ],
  SESSION_PURPOSE: [
    [
      { nameId: 'intervals-800', purpose: 'vo2max' },
      '800 m-es intervallok: a cél az aerob kapacitásod (VO2max) növelése.',
    ],
    [
      { nameId: 'cruise-1mi', purpose: 'threshold' },
      'Küszöbtempós mérföldek: a cél, hogy gyorsabb legyen a hosszan tartható tempód (küszöb).',
    ],
    [
      { nameId: 'easy-strides', purpose: 'speed' },
      'Könnyű futás stride-okkal: a cél a gyorsaság és a futásgazdaságosság javítása.',
    ],
    [
      { nameId: 'long-easy', purpose: 'endurance' },
      'Hosszú futás: a cél az állóképesség növelése.',
    ],
    [
      { nameId: 'long-fast-finish', purpose: 'raceSpecific' },
      'Hosszú futás gyors befejezéssel: a cél a versenyed intenzitásának gyakorlása.',
    ],
    [
      { nameId: 'recovery-run', purpose: 'recovery' },
      'Regeneráló futás: a cél, hogy kipihend magad, de mozgásban maradj.',
    ],
    [
      { nameId: 'easy-walk', purpose: 'aerobic' },
      'Könnyű séta: a cél az aerob alap építése könnyű intenzitással.',
    ],
    [
      { nameId: 'time-trial-5k', purpose: 'test' },
      '5 km-es felmérő futás: a cél a mostani edzettséged felmérése.',
    ],
  ],
  CUTBACK_WEEK: [
    [NONE, 'A könnyített héten a szervezeted feldolgozza az előző 3 terhelő hét edzéseit.'],
  ],
  TIME_TRIAL_RECALIBRATE: [
    [
      NONE,
      'A következő szakasz előtt egy 5 km-es felmérő futás megmutatja, milyen most az edzettséged, és ahhoz igazíthatod a tempóidat.',
    ],
  ],
  TIME_TRIAL_ESTIMATED_FITNESS: [
    [
      NONE,
      'A tempóid egyelőre a szinted alapján készült becslések. Egy korai 5 km-es felmérő futás megmutatja a valódiakat.',
    ],
  ],
  TAPER_WEEK: [[NONE, 'A verseny előtt csökken a heti táv, hogy kipihenten állj rajthoz.']],
  RACE_DAY: [[NONE, 'A verseny napja. A tervben minden ide vezet.']],
  RACE_FORECAST: [
    [
      { weeks: 1 },
      'A becsült időd annyi fejlődéssel számol, amennyi a szinteden 1 hét edzés alatt várható. A tempóid a mostani edzettségedhez igazodnak.',
    ],
    [
      { weeks: 12 },
      'A becsült időd annyi fejlődéssel számol, amennyi a szinteden 12 hét edzés alatt várható. A tempóid a mostani edzettségedhez igazodnak.',
    ],
  ],
  LEAD_IN_WEEK: [[NONE, 'Könnyű futások, amíg hétfőn el nem kezdődik a terv első teljes hete.']],
  PLAN_SHORT: [
    [
      { weeks: 5, recommended: 6 },
      'A terv 5 hétből áll, pedig legalább 6 az ajánlott, ezért kevesebbet fejlődsz vele.',
    ],
    [
      { weeks: 1, recommended: 10 },
      'A terv 1 hétből áll, pedig legalább 10 az ajánlott, ezért kevesebbet fejlődsz vele.',
    ],
  ],
  RESULT_OLD: [
    [
      { days: 100 },
      'Az eredményed 100 napos, ezért a tempóid pontatlanok lehetnek. Egy új verseny vagy felmérő futás alapján frissülnek.',
    ],
  ],
  RUN_WALK_PLAN_SUGGESTED: [
    [
      { weeksNeeded: 8, weeksAvailable: 2 },
      'A folyamatos futásig kb. 8 hét kell, de a verseny előtt csak 2 fér el. Jobban járnál, ha előbb egy futás-séta tervet csinálnál végig.',
    ],
    [
      { weeksNeeded: 1, weeksAvailable: 0 },
      'A folyamatos futásig kb. 1 hét kell, de a verseny előtt egy sem fér el. Jobban járnál, ha előbb egy futás-séta tervet csinálnál végig.',
    ],
  ],
  QUALITY_REDUCED: [
    [
      { from: 2, to: 1, week: 7 },
      'A 7. héten 2 kemény edzés helyett csak 1 fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.',
    ],
    [
      { from: 2, to: 0, week: 5 },
      'Az 5. héten 2 kemény edzés helyett egy sem fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.',
    ],
    [
      { from: 1, to: 0, week: 1 },
      'Az 1. héten az 1 kemény edzés sem fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.',
    ],
  ],
  STRENGTH_DOWNGRADED: [
    [
      {
        from: { type: 'lower', intensity: 'moderate' },
        to: { type: 'core', intensity: 'light' },
        week: 5,
      },
      'Az 5. héten közepes alsótest-erősítés helyett könnyű törzserősítés szerepel, hogy ne menjen a kemény futások rovására.',
    ],
    [
      {
        from: { type: 'full', intensity: 'heavy' },
        to: { type: 'upper', intensity: 'moderate' },
        week: 10,
      },
      'A 10. héten nehéz teljestest-erősítés helyett közepes felsőtest-erősítés szerepel, hogy ne menjen a kemény futások rovására.',
    ],
  ],
  STRENGTH_DROPPED: [
    [
      { type: 'upper', week: 7 },
      'A 7. héten kimarad a felsőtest-erősítés, mert bármelyik napon egy kemény futás rovására menne.',
    ],
    [
      { type: 'lower', week: 2 },
      'A 2. héten kimarad az alsótest-erősítés, mert bármelyik napon egy kemény futás rovására menne.',
    ],
  ],
  STRENGTH_PLACEMENT: [
    [
      { type: 'lower', reason: 'withHardRun' },
      'Alsótest-erősítés a kemény futás után, így a kemény nap kemény, a könnyű nap könnyű marad.',
    ],
    [
      { type: 'upper', reason: 'qualityDay' },
      'Felsőtest-erősítés egy kemény futás napján, mert csak oda fér be.',
    ],
    [
      { type: 'full', reason: 'restDay' },
      'Teljestest-erősítés pihenőnapon, távol a kemény futásoktól.',
    ],
    [{ type: 'core', reason: 'easyDay' }, 'Törzserősítés könnyű napon, távol a kemény futásoktól.'],
  ],
  INJURY_GROWTH_REDUCED: [[NONE, 'A korábbi sérüléseid miatt lassabban nő a heti táv.']],
  RUN_WALK_WEEK: [
    [{ row: 1 }, 'A futás-séta 1. hete. Hétről hétre kicsit nő a futás aránya.'],
    [{ row: 5 }, 'A futás-séta 5. hete. Hétről hétre kicsit nő a futás aránya.'],
  ],
  VOLUME_LIMITED_BY_RUNS: [
    [
      { runsPerWeek: 1 },
      'Heti 1 futással egy ponton túl nem nő a heti táv, mert túl hosszúak lennének a könnyű futások. Még egy futónappal tovább nőhet.',
    ],
    [
      { runsPerWeek: 4 },
      'Heti 4 futással egy ponton túl nem nő a heti táv, mert túl hosszúak lennének a könnyű futások. Még egy futónappal tovább nőhet.',
    ],
  ],
  RUNS_REDUCED: [
    [
      { from: 4, to: 3, week: 7 },
      'A 7. héten kevés a heti táv 4 elég hosszú futáshoz, ezért csak 3 lesz.',
    ],
  ],
  TIME_TRIAL_SKIPPED: [
    [
      { week: 5 },
      'Az 5. héten kevés a heti táv az 5 km-es felmérő futáshoz, ezért az kimarad a tervből. A tempóid nem változnak.',
    ],
  ],
  START_VOLUME_RAISED: [
    [
      { fromKm: 4.5, toKm: 7.5, stated: true },
      'A terv heti kb. 7,5 km futással indul a megadott 4,5 km helyett. Ennyi kell ahhoz, hogy egyik futásod se legyen túl rövid.',
      'A terv heti kb. 4,7 mi futással indul a megadott 2,8 mi helyett. Ennyi kell ahhoz, hogy egyik futásod se legyen túl rövid.',
    ],
    [
      { fromKm: 8, toKm: 10, stated: false },
      'A terv heti kb. 10 km futással indul a szinteden szokásos 8 km helyett. Ennyi kell ahhoz, hogy egyik futásod se legyen túl rövid.',
      'A terv heti kb. 6,2 mi futással indul a szinteden szokásos 5 mi helyett. Ennyi kell ahhoz, hogy egyik futásod se legyen túl rövid.',
    ],
  ],
  QUALITY_FIT_TO_WEEK: [
    [
      { from: 2, to: 1, week: 7 },
      'A 7. héten 2 kemény edzés még rövidítve sem fér bele a heti távba, ezért csak 1 lesz, a többi könnyű futás.',
    ],
    [
      { from: 1, to: 0, week: 5 },
      'Az 5. héten 1 kemény edzés még rövidítve sem fér bele a heti távba, ezért kimarad.',
    ],
  ],
  MOVED_HARD_ADJACENT: [
    [
      { week: 2, first: '2026-12-10', second: '2026-12-11' },
      'Így a csütörtöki és a pénteki kemény edzés közvetlenül egymás után jön.',
    ],
  ],
  MOVED_STRENGTH_AFTER_LONG: [
    [{ week: 2, date: '2026-12-07' }, 'Így a hétfői lábnap a hosszú futás másnapjára esik.'],
  ],
  MOVED_STRENGTH_BEFORE_HARD: [
    [{ week: 2, date: '2026-12-08' }, 'Így a keddi lábnap egy kemény edzés előtti napra esik.'],
  ],
  MOVED_RUN_UNAVAILABLE: [
    [{ week: 2, date: '2026-12-09' }, 'Azt adtad meg, hogy szerdán nem tudsz futni.'],
    [{ week: 2, date: '2026-12-13' }, 'Azt adtad meg, hogy vasárnap nem tudsz futni.'],
  ],
  AWAY_EASY: [[{ week: 3 }, 'Könnyű futás, amíg távol vagy.']],
  EASING: [[{ week: 3 }, 'Könnyebb, amíg nem vagy 100%-os. Fuss érzésre, céltempó nélkül.']],
  RETURN: [[{ week: 4 }, 'Fokozatos visszatérés a kihagyás után.']],
  TUNE_UP: [[{ week: 5 }, 'Felkészülési verseny: főpróba, és megmutatja az edzettségedet is.']],
  TUNE_UP_BEFORE: [[{ week: 5 }, 'Könnyű edzés a felkészülési verseny előtt.']],
  TUNE_UP_AFTER: [[{ week: 6 }, 'Regenerálódás a felkészülési verseny után.']],
  SHORTENED: [
    [{ week: 6, easy: false }, 'A kérésedre rövidebb a tervezettnél.'],
    [
      { week: 6, easy: true },
      'A kérésedre rövidebb a tervezettnél. A fő része már nem fér bele, ezért könnyű futás lett.',
    ],
  ],
  EASED_FOR_ACTIVITY: [
    [{ week: 6 }, 'A kérésedre könnyű futás lett belőle egy megterhelő tevékenység után.'],
  ],
  MOVED_FOR_ACTIVITY: [
    [
      { type: 'hike', date: SAT },
      'Áthelyezve a szombati túra miatt, hogy a két terhelés ne kerüljön túl közel egymáshoz.',
    ],
  ],
  SHORTENED_FOR_ACTIVITY: [
    [
      { type: 'cycle', date: '2026-12-13' },
      'Rövidebb a tervezettnél a vasárnapi kerékpározás miatt, hogy a két terhelés ne kerüljön túl közel egymáshoz.',
    ],
  ],
  ACTIVITY_CLASH_KEPT: [
    [
      { type: 'other', date: SAT },
      'A szombati tevékenység közel van ehhez a kemény futáshoz, és a futást sem áthelyezni, sem rövidíteni nem lehet. Az egyiket csináld könnyű intenzitással.',
    ],
  ],
  ACTIVITY_NEAR_RACE: [
    [
      { type: 'hiit', date: '2026-12-11' },
      'A pénteki HIIT-edzés közel van egy versenyhez. Ne erőltesd meg magad.',
    ],
  ],
  PLANNED_ACTIVITY: [
    [{ type: 'hike' }, 'Betervezett túra. A heti futott távba nem számít bele.'],
    [{ type: 'other' }, 'Betervezett tevékenység. A heti futott távba nem számít bele.'],
  ],
  STYLE_RECOMMENDED: [
    [
      { basis: 'runWalk' },
      'A futás-séta terv lassan épül, főleg könnyű intenzitással. Ezzel a stílussal kényelmes marad.',
    ],
    [
      { basis: 'recovery' },
      'Verseny után az egyenletes heti táv és a kényelmes intenzitás hagy időt a szervezetednek, hogy újra felépüljön.',
    ],
    [
      { basis: 'newer' },
      'Nem régóta futsz, ezért a heti táv egyenletes, az intenzitás kényelmes marad.',
    ],
    [
      { basis: 'injury' },
      'Mivel volt már sérülésed, kíméletből a heti táv egyenletes, az intenzitás pedig kényelmes marad.',
    ],
    [
      { basis: 'regular' },
      'A legtöbb héten futsz, ezért a heti táv fokozatosan nő, a kemény és a könnyű edzések pedig egyensúlyban maradnak.',
    ],
    [
      { basis: 'experienced' },
      'Stabil futóalapod van, ezért a heti táv fokozatosan nő, több kemény edzéssel.',
    ],
  ],
  REALIGN_LATE: [
    [
      { daysOff: 14, goal: true },
      'Így kevés idő marad a versenyig. Fontolj meg egy lassabb célidőt.',
    ],
    [
      { daysOff: 14, goal: false },
      'Így kevés idő marad a versenyig. A tervezettnél lassabb versenyre számíts.',
    ],
    [
      { daysOff: 29, goal: true },
      'Ennyi kihagyás után érdemes lehet újragondolni a tervet. Fontolj meg egy lassabb célidőt.',
    ],
    [
      { daysOff: 29, goal: false },
      'Ennyi kihagyás után érdemes lehet újragondolni a tervet. A tervezettnél lassabb versenyre számíts.',
    ],
  ],
  HOT_DAY: [
    [
      { celsius: 27, pct: 3.1, paces: true },
      'A tempók 3,1%-kal lassabbak a 27 °C-os meleg miatt.',
      'A tempók 3,1%-kal lassabbak a 81 °F-os meleg miatt.',
    ],
    [
      { celsius: 50, pct: 4, paces: true },
      'A tempók 4%-kal lassabbak az 50 °C-os meleg miatt.',
      'A tempók 4%-kal lassabbak a 122 °F-os meleg miatt.',
    ],
    [
      { celsius: 33, pct: 4.8, paces: false },
      'Túl meleg van a céltempókhoz (33 °C). Fuss intenzitás és pulzus alapján.',
      'Túl meleg van a céltempókhoz (91 °F). Fuss intenzitás és pulzus alapján.',
    ],
  ],
  ALTITUDE: [
    [
      { metres: 2000, pct: 6, paces: true, reps: true },
      'A tempók 6%-kal lassabbak a 2000 m-es magasság miatt. A rövid, gyors ismétlések sebessége nem változik.',
      'A tempók 6%-kal lassabbak a 6562 ft-as magasság miatt. A rövid, gyors ismétlések sebessége nem változik.',
    ],
    [
      { metres: 1500, pct: 2.5, paces: true, reps: false },
      'A tempók 2,5%-kal lassabbak az 1500 m-es magasság miatt.',
      'A tempók 2,5%-kal lassabbak a 4921 ft-as magasság miatt.',
    ],
    [
      { metres: 2800, pct: 10.8, paces: false, reps: true },
      'Ilyen magasan (2800 m) már nincs értelme céltempónak. Fuss intenzitás és pulzus alapján.',
      'Ilyen magasan (9186 ft) már nincs értelme céltempónak. Fuss intenzitás és pulzus alapján.',
    ],
  ],
};

const rows = Object.entries(SENTENCES).flatMap(([code, cases]) =>
  (cases as readonly Case<unknown>[]).map(([params, km, mi]) => ({
    reason: (params === undefined ? { code } : { code, params }) as Reason,
    km,
    mi: mi ?? km,
  })),
);

describe('Hungarian reasons', () => {
  it.each(rows)('$reason.code: $km', ({ reason, km, mi }) => {
    expect(explain(reason, 'km')).toBe(km);
    expect(explain(reason, 'mi')).toBe(mi);
  });

  it('names each day of the week as an adjective', () => {
    const days = ['07', '08', '09', '10', '11', '12', '13'].map((day) =>
      explain(
        { code: 'ACTIVITY_NEAR_RACE', params: { type: 'walk', date: `2026-12-${day}` } },
        'km',
      ),
    );
    expect(days.map((text) => text.split(' ')[1])).toEqual([
      'hétfői',
      'keddi',
      'szerdai',
      'csütörtöki',
      'pénteki',
      'szombati',
      'vasárnapi',
    ]);
  });

  it('refuses what a stored plan may hold and this version does not know', () => {
    const odd = [
      { code: 'NOT_A_CODE' },
      { code: 'STRENGTH_DROPPED', params: { week: 1, type: 'legs' } },
      { code: 'STRENGTH_PLACEMENT', params: { type: 'legs', reason: 'restDay' } },
      { code: 'STRENGTH_PLACEMENT', params: { type: 'lower', reason: 'someday' } },
      {
        code: 'STRENGTH_DOWNGRADED',
        params: {
          week: 1,
          from: { type: 'lower', intensity: 'brutal' },
          to: { type: 'core', intensity: 'light' },
        },
      },
    ] as unknown as Reason[];
    for (const reason of odd) expect(() => explain(reason, 'km')).toThrow(InvalidRequestError);
  });
});

describe('Hungarian warnings', () => {
  const skipped = (week: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week } });
  const start = (weeks: readonly number[]) =>
    warnings(weeks.map(skipped), 'km').map((line) => line.split(' kevés')[0]);

  it.each([
    [[1], 'Az 1. héten'],
    [[0], 'A 0. héten'],
    [[10], 'A 10. héten'],
    [[4, 5], 'A 4. és 5. héten'],
    [[5, 10], 'Az 5. és 10. héten'],
    [[1, 2, 3], 'Az 1–3. héten'],
    [[9, 4, 11, 5, 10], 'A 4., 5. és 9–11. héten'],
    [[4, 8, 12, 14, 16, 17, 18], 'A 4., 8., 12., 14. és 16–18. héten'],
  ])('names the weeks %j', (weeks, expected) => {
    expect(start(weeks)).toEqual([expected]);
  });

  it('is true for several weeks', () => {
    const grouped = (reasonOf: (week: number) => Reason) =>
      warnings([reasonOf(2), reasonOf(3)], 'km');
    expect(
      grouped((week) => ({ code: 'QUALITY_REDUCED', params: { week, from: 2, to: 1 } })),
    ).toEqual([
      'A 2. és 3. héten hetente 2 kemény edzés helyett csak 1 fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.',
    ]);
    expect(
      grouped((week) => ({ code: 'QUALITY_REDUCED', params: { week, from: 1, to: 0 } })),
    ).toEqual([
      'A 2. és 3. héten hetente 1 kemény edzés sem fér el a futónapjaidon úgy, hogy ne legyen két kemény nap egymás után.',
    ]);
    expect(
      grouped((week) => ({
        code: 'STRENGTH_DOWNGRADED',
        params: {
          week,
          from: { type: 'lower', intensity: 'light' },
          to: { type: 'core', intensity: 'light' },
        },
      })),
    ).toEqual([
      'A 2. és 3. héten könnyű alsótest-erősítés helyett könnyű törzserősítés szerepel, hogy ne menjen a kemény futások rovására.',
    ]);
    expect(
      grouped((week) => ({ code: 'STRENGTH_DROPPED', params: { week, type: 'core' } })),
    ).toEqual([
      'A 2. és 3. héten kimarad a törzserősítés, mert bármelyik napon egy kemény futás rovására menne.',
    ]);
    expect(grouped((week) => ({ code: 'RUNS_REDUCED', params: { week, from: 4, to: 3 } }))).toEqual(
      ['A 2. és 3. héten kevés a heti táv 4 elég hosszú futáshoz, ezért hetente csak 3 lesz.'],
    );
    expect(grouped(skipped)).toEqual([
      'A 2. és 3. héten kevés a heti táv az 5 km-es felmérő futáshoz, ezért az kimarad a tervből. A tempóid nem változnak.',
    ]);
    expect(
      grouped((week) => ({ code: 'QUALITY_FIT_TO_WEEK', params: { week, from: 2, to: 1 } })),
    ).toEqual([
      'A 2. és 3. héten 2 kemény edzés még rövidítve sem fér bele a heti távba, ezért hetente csak 1 lesz, a többi könnyű futás.',
    ]);
    expect(
      grouped((week) => ({ code: 'QUALITY_FIT_TO_WEEK', params: { week, from: 1, to: 0 } })),
    ).toEqual([
      'A 2. és 3. héten 1 kemény edzés még rövidítve sem fér bele a heti távba, ezért kimarad.',
    ]);
  });

  it('keeps warnings that differ apart, in order', () => {
    const plain: Reason = { code: 'INJURY_GROWTH_REDUCED' };
    const runs = (week: number, to: number): Reason => ({
      code: 'RUNS_REDUCED',
      params: { week, from: 4, to },
    });
    expect(warnings([plain, runs(2, 3), runs(3, 2)], 'km')).toEqual([
      'A korábbi sérüléseid miatt lassabban nő a heti táv.',
      'A 2. héten kevés a heti táv 4 elég hosszú futáshoz, ezért csak 3 lesz.',
      'A 3. héten kevés a heti táv 4 elég hosszú futáshoz, ezért csak 2 lesz.',
    ]);
  });
});

describe('the example plans', () => {
  it.each(
    Object.entries(RUNNERS).flatMap(([id, request]) =>
      (['km', 'mi'] as const).map((unit): [string, DistanceUnit, PlanRequest] => [
        id,
        unit,
        request,
      ]),
    ),
  )('says everything about %s in %s', (_id, unit, request) => {
    const plan = generatePlan(withUnit(request, unit));
    const reasons = plan.weeks.flatMap((w) => w.sessions.flatMap((s) => s.why));
    for (const text of [
      ...warnings(plan.warnings, unit),
      ...reasons.map((r) => explain(r, unit)),
    ]) {
      expect(text).toMatch(/^[\p{Lu}\d].*\.$/u);
      expect(text).not.toMatch(/undefined|NaN/);
    }
  });
});
