import type { Fitness, PlanRequest, Runner, StrengthPrefs } from '@plansays/engine';
import { listIn } from '../../list.js';
import { hungarianFormat } from '../format.js';
import { setupText } from './setup.js';
import { sharedText } from './shared.js';

const f = hungarianFormat();
const setup = setupText(f, listIn('hu'), sharedText(f));
const { builtFrom } = setup;

type RequestOf<K extends PlanRequest['kind']> = Extract<PlanRequest, { kind: K }>;

const plain = (value: typeof setup.race.name | typeof setup.start.noStartFits) =>
  value.map((part) => (typeof part === 'string' ? part : part.text)).join('');

describe('the pages of setup', () => {
  it('asks the questions in order', () => {
    expect(setup.step).toEqual({
      kind: {
        eyebrow: 'Új terv',
        title: 'Mi jön most?',
        why: 'Válaszd ki, miről szóljanak a következő hetek.',
      },
      race: {
        eyebrow: 'A verseny',
        title: 'Melyik versenyre készülsz?',
        why: 'Hullámos vagy dombos pályához több emelkedős edzést kapsz.',
      },
      base: {
        eyebrow: 'Alapozás',
        title: 'Mennyit és meddig?',
        why: 'A heti táv a felső határig nő, utána annyi marad.',
      },
      recovery: {
        eyebrow: 'Regeneráció',
        title: 'Milyen versenyt futottál?',
        why: 'Hosszabb verseny után több könnyű nap kell, mielőtt újra jöhetnek a kemény futások.',
      },
      you: {
        eyebrow: 'Rólad',
        title: 'Hogyan futsz mostanában?',
        why: 'A szintedtől függ, milyen gyorsan nő a terhelés.',
      },
      week: {
        eyebrow: 'A heted',
        title: 'Mikor tudsz futni?',
        why: 'A futásokat úgy osztjuk el a napjaid között, hogy ne legyen két kemény nap egymás után.',
      },
      fitness: {
        eyebrow: 'Mostani edzettség',
        title: 'Van friss eredményed?',
        why: 'Ebből számoljuk a tempóidat. Versenyeredmény is jó, vagy egy táv, amelyet az elmúlt pár hónapban egyedül, keményen futottál le.',
      },
      runWalk: {
        eyebrow: 'Mostani edzettség',
        title: 'Mennyi ideig tudsz megállás nélkül futni?',
        why: 'Ehhez igazodnak az első futás-séta edzéseid. A sétaszünetek a terv részei.',
      },
      start: {
        eyebrow: 'Kezdés',
        title: 'Mikor kezded?',
        why: 'Nem baj, ha az első hét rövid. A terv a kezdés napjától számolja a heteket.',
      },
      strength: {
        eyebrow: 'Erősítés',
        title: 'Erősítesz is a futás mellett?',
        why: 'Az erősítőnapokra egy egyszerű listát kapsz. A lábnap oda kerül, ahová a futásaid mellett befér.',
      },
      style: {
        eyebrow: 'Edzésstílus',
        title: 'Milyenek legyenek az edzéseid?',
        why: 'A szinted és a korábbi sérüléseid alapján ajánlunk egy stílust. Ha nem illik hozzád, válassz másikat.',
      },
      preview: { eyebrow: 'A következő terved', title: 'A terved' },
    });
    expect(setup.nextPlan).toEqual({
      eyebrow: 'Következő terv',
      startTitle: 'A következő terved kezdete',
      startWhy: 'Akkor kezdődik, amikor a mostani terved véget ér.',
    });
    expect(setup.recommended).toBe('Ajánlott');
  });

  it('says how far along a page is', () => {
    expect(setup.progress(2, 9)).toBe('9 lépésből a 2.');
    expect(setup.progress(1, 9)).toBe('9 lépésből az 1.');
    expect(setup.progress(5, 10)).toBe('10 lépésből az 5.');
  });

  it('offers the kinds of plan', () => {
    expect(setup.kind).toEqual({
      race: {
        label: 'Felkészülés versenyre',
        detail: 'Van egy dátum és egy táv, amelyre készülsz.',
      },
      runWalk: {
        label: 'Kezdés futás-sétával',
        detail: 'Váltogatod a futást és a sétát, amíg le nem tudsz futni 30 percet egyben.',
      },
      base: {
        label: 'Alapozás',
        detail: 'Főleg könnyű futás, verseny nélkül. Két cél között jó választás.',
      },
      recovery: { label: 'Regeneráció', detail: 'Nyugodt, könnyű hetek egy verseny után.' },
    });
  });

  it('asks about the race', () => {
    const { name, goalTime, ...race } = setup.race;
    expect([name, goalTime].map(plain)).toEqual(['Név (nem kötelező)', 'Célidő (nem kötelező)']);
    expect(race).toEqual({
      date: 'Dátum',
      distance: 'Táv',
      customDistance: 'Más',
      distanceIn: { km: 'Táv kilométerben', mi: 'Táv mérföldben' },
      course: 'Pálya',
      courseOption: { flat: 'Sík', rolling: 'Hullámos', hilly: 'Dombos' },
    });
  });

  it('asks about a base and a recovery', () => {
    expect(setup.base).toEqual({
      weeks: expect.any(Function),
      ceiling: { km: 'Heti felső határ, km', mi: 'Heti felső határ, mérföld' },
      lowerCeiling: 'Alacsonyabb határ',
      higherCeiling: 'Magasabb határ',
      length: 'Időtartam',
      openEnded: { label: 'Határozatlan ideig', detail: 'Addig tart, amíg új tervet nem kezdesz.' },
    });
    expect(setup.recovery).toEqual({ distance: 'Táv', date: 'A verseny dátuma' });
  });

  it('asks about the runner', () => {
    const { injuryNotes, ...you } = setup.you;
    expect(plain(injuryNotes)).toBe('Mi történt? (nem kötelező)');
    const both = (text: string) => ({ km: text, mi: text });
    expect(you).toEqual({
      level: 'Szint',
      levelOption: {
        1: {
          label: 'Kezdő',
          detail: {
            km: 'Most kezded, vagy hetente 15 km-nél kevesebbet futsz.',
            mi: 'Most kezded, vagy hetente 10 mérföldnél kevesebbet futsz.',
          },
        },
        2: {
          label: 'Visszatérő',
          detail: both('Korábban már futottál, és most térsz vissza.'),
        },
        3: {
          label: 'Rendszeres futó',
          detail: {
            km: 'A legtöbb héten futsz, és 5 km kényelmesen megy.',
            mi: 'A legtöbb héten futsz, és 3 mérföld kényelmesen megy.',
          },
        },
        4: {
          label: 'Haladó',
          detail: {
            km: 'Rendszeresen futsz 10 km-t vagy többet, és célzott edzéseket is végzel.',
            mi: 'Rendszeresen futsz 6 mérföldet vagy többet, és célzott edzéseket is végzel.',
          },
        },
        5: {
          label: 'Versenyző',
          detail: both('Versenyekre edzel, a legtöbb héten intervallokkal és tempófutással.'),
        },
      },
      injuryQuestion: 'Volt futósérülésed az elmúlt egy évben?',
      injuryWhy: 'Ha igen, óvatosabban növeljük a terhelést, és több könnyű nap marad.',
      injuries: 'Sérülés az elmúlt egy évben',
      no: 'Nem',
      yes: 'Igen',
    });
  });

  it('asks about the fitness', () => {
    const { longerRace, ...fitness } = setup.fitness;
    expect(plain(longerRace)).toBe('Hosszabb verseny (nem kötelező)');
    expect(fitness).toEqual({
      noResult: 'Nincs eredmény',
      noRecentTime: {
        label: 'Nincs friss eredmény',
        detail:
          'A szinted alapján megbecsüljük az edzettségedet, és a becslést a terv elején egy felmérő futással ellenőrizzük.',
      },
      addLongerRace: 'Hosszabb verseny hozzáadása (nem kötelező)',
      weeklyDistance: { km: 'Heti km, elmúlt 4 hét', mi: 'Heti mérföld, elmúlt 4 hét' },
      longestRun: { km: 'Leghosszabb futás, km', mi: 'Leghosszabb futás, mérföld' },
      timeHint: 'Így írd be az időt: 52:00 vagy 1:45:30.',
      futureDate: 'Ez a dátum a jövőben van.',
    });
  });

  it('asks how long the runner can run', () => {
    expect(setup.runWalk).toEqual({
      canRun: expect.any(Function),
      minutes: 'Perc, könnyű tempóban',
      fewerMinutes: 'Kevesebb perc',
      moreMinutes: 'Több perc',
      commonAnswers: 'Gyakori válaszok',
      notYet: { label: 'Még nem megy', detail: 'Rövid kocogásokkal kezdünk, köztük sétával.' },
    });
  });

  it('names the days a plan can start on', () => {
    expect(setup.start.date).toBe('A kezdés napja');
    expect(setup.start.choice).toEqual({
      today: 'Ma',
      tomorrow: 'Holnap',
      nextMonday: 'Következő hétfő',
      earliest: 'Legkorábbi ajánlott kezdés',
    });
    expect(plain(setup.start.noStartFits)).toBe(
      'Ehhez a versenyhez egyik kezdőnap sem jó. Válassz másik versenydátumot',
    );
    expect(setup.start.noStartFits.at(-1)).toEqual({
      mark: 'link',
      text: 'Válassz másik versenydátumot',
    });
  });

  it('asks about strength', () => {
    const { tooFewDays, ...strength } = setup.strength;
    expect(strength).toEqual({
      mode: 'Erősítés',
      modeOption: {
        off: { label: 'Nem', detail: 'Csak futás.' },
        checklist: {
          label: 'Igen, listával',
          detail: 'Rövid lista az erősítőnapokra. Kipipálod, és kész.',
        },
        openGym: { label: 'Igen, openGymmel', detail: 'Sorozatok és súlyok a saját openGymedből.' },
      },
      later: 'Később',
      focus: 'Cél',
      focusOption: {
        running: {
          label: 'Erősítés futáshoz',
          detail: 'Láb, törzs, csípő és lábfej. Felsőtest nélkül.',
        },
        overall: { label: 'Általános erősítés', detail: 'Láb, felsőtest és törzs.' },
      },
      equipment: 'Eszközök',
      equipmentOption: {
        gym: { label: 'Konditerem', detail: 'Súlyzórudak, erőgépek és csigás gépek.' },
        dumbbells: {
          label: 'Kézisúlyzó otthon',
          detail: 'Kézisúlyzó vagy kettlebell, és egy pad vagy szék.',
        },
        none: { label: 'Eszköz nélkül', detail: 'Saját testsúly, egy fal és egy lépcsőfok.' },
      },
      sessionLength: 'Egy erősítés hossza',
      sessionsPerWeek: 'Heti erősítések száma',
      fewerSessions: 'Kevesebb erősítés',
      moreSessions: 'Több erősítés',
      days: 'Lehetséges erősítőnapok',
      legDay: 'Mikor legyen a lábnap?',
      legDayOption: {
        withHardRuns: {
          label: 'A kemény futások napján',
          detail:
            'A kemény nap kemény, a könnyű nap könnyű marad. A következő pihenőnapon mindkettőt kipihened.',
        },
        separate: {
          label: 'Külön napon',
          detail:
            'Könnyű napon vagy pihenőnapon. A közepes és a nehéz edzés legalább két nappal egy kemény futás előtt van.',
        },
      },
    });
    expect(tooFewDays(2, 1)).toBe(
      '2 erősítéshez 2 nap kell, de csak 1 napot választottál. Adj hozzá egy napot, vagy erősíts ritkábban.',
    );
    expect(tooFewDays(4, 2)).toBe(
      '4 erősítéshez 4 nap kell, de csak 2 napot választottál. Adj hozzá egy napot, vagy erősíts ritkábban.',
    );
  });

  it('labels the preview', () => {
    const { dates, leftOut, ...preview } = setup.preview;
    expect(leftOut('Hosszú futás', '2027-01-11')).toBe(
      'Hosszú futás, jan. 11., hétfő: ez az edzés kimarad, mert akkor már a következő terved tart. Ha meg szeretnéd tartani, előbb tedd át egy korábbi napra.',
    );
    expect(preview).toEqual({
      planLength: expect.any(Function),
      create: 'Terv létrehozása',
      openEnded: 'határozatlan ideig',
      warnings: 'Figyelmeztetések',
      builtFrom: 'A válaszaid',
      change: {
        race: 'Verseny módosítása',
        base: 'Alapozó terv módosítása',
        recovery: 'Lefutott verseny módosítása',
        you: 'Szint módosítása',
        week: 'Futónapok módosítása',
        fitness: 'Edzettség módosítása',
        runWalk: 'Edzettség módosítása',
        start: 'Kezdés módosítása',
        strength: 'Erősítés módosítása',
        style: 'Edzésstílus módosítása',
      },
    });
    expect(dates('2026-11-23', '2027-01-24')).toBe('nov. 23.–jan. 24.');
    expect(dates('2026-12-07', '2026-12-27')).toBe('dec. 7–27.');
  });

  it.each([
    [1, '1 hét', '1 perc'],
    [2, '2 hét', '2 perc'],
    [5, '5 hét', '5 perc'],
    [10, '10 hét', '10 perc'],
  ])('counts %s', (n, weeks, minutes) => {
    expect(setup.start.planLength(n)).toBe(weeks);
    expect(setup.base.weeks(n)).toBe(weeks);
    expect(setup.preview.planLength(n)).toBe(weeks);
    expect(setup.runWalk.canRun(n)).toBe(minutes);
  });
});

it('says why no plan can be made, or not from this start', () => {
  expect(setup.problem.general).toBe('Ezekből a válaszokból nem lehet tervet készíteni.');
  const params = { minWeeks: 6, availableWeeks: 1 };
  expect(setup.startProblem['plan-too-short']({ code: 'plan-too-short', params })).toBe(
    'Ez a kezdőnap túl közel van a versenyhez, amelyhez legalább 6 hét edzés kell. Válassz későbbi versenydátumot.',
  );
  expect(setup.startProblem['race-before-start']).toBe(
    'A verseny erre a napra vagy még korábbra esik. Válassz későbbi versenydátumot.',
  );
  expect(setup.nextPlanProblem).toEqual({
    'plan-too-short':
      'Ez a verseny túl hamar lesz ahhoz, hogy a mostani terved után még felkészülj rá. Válassz későbbi versenyt.',
    'plan-too-long':
      'Ez a verseny túl messze van ahhoz, hogy a felkészülés rögtön a mostani terved után kezdődjön. Válassz közelebbi versenyt, vagy állítsd be ezt később, amikor a mostani terved után már csak könnyű futásaid vannak.',
  });
});

describe('what a plan is built from', () => {
  const race: RequestOf<'race'>['race'] = {
    date: '2027-01-24',
    distance: '10k',
    elevation: 'flat',
  };

  it.each([
    [race, 'km', '10 km jan. 24-én, vasárnap, sík pályán.'],
    [
      { ...race, date: '2027-02-01', distance: 'half', elevation: 'rolling' },
      'mi',
      'Félmaraton febr. 1-jén, hétfőn, hullámos pályán.',
    ],
    [
      { ...race, distance: { customM: 15_000 }, elevation: 'hilly' },
      'mi',
      '9,3 mi jan. 24-én, vasárnap, dombos pályán.',
    ],
    [
      { ...race, name: 'Balaton Félmaraton', distance: 'half' },
      'km',
      'Balaton Félmaraton: félmaraton jan. 24-én, vasárnap, sík pályán.',
    ],
    [{ ...race, name: '🏃' }, 'km', '🏃: 10 km jan. 24-én, vasárnap, sík pályán.'],
  ] as const)('the race: %#', (answers, unit, said) => {
    expect(builtFrom.race(answers, unit)).toBe(said);
  });

  it.each([
    [{ ceilingKm: 40 }, 'km', 'Alapozás, legfeljebb heti 40 km, határozatlan ideig.'],
    [{ ceilingKm: 40.2336, weeks: 1 }, 'mi', 'Alapozás, legfeljebb heti 25 mi, 1 hét.'],
    [{ ceilingKm: 40, weeks: 2 }, 'km', 'Alapozás, legfeljebb heti 40 km, 2 hét.'],
    [{ ceilingKm: 42.5, weeks: 12 }, 'km', 'Alapozás, legfeljebb heti 42,5 km, 12 hét.'],
  ] as const)('the base: %#', (answers, unit, said) => {
    expect(builtFrom.base(answers, unit)).toBe(said);
  });

  it.each([
    ['5k', 'Regeneráció az 5 km-es verseny után (nov. 15., vasárnap).'],
    ['10k', 'Regeneráció a 10 km-es verseny után (nov. 15., vasárnap).'],
    ['half', 'Regeneráció a félmaraton után (nov. 15., vasárnap).'],
    ['marathon', 'Regeneráció a maraton után (nov. 15., vasárnap).'],
    [{ customM: 8000 }, 'Regeneráció a 8 km-es verseny után (nov. 15., vasárnap).'],
    [{ customM: 18_500 }, 'Regeneráció a 18,5 km-es verseny után (nov. 15., vasárnap).'],
    [{ customM: 50_000 }, 'Regeneráció az 50 km-es verseny után (nov. 15., vasárnap).'],
  ] as const)('the race recovered from: %#', (distance, said) => {
    expect(builtFrom.recovery({ distance, date: '2026-11-15' }, 'km')).toBe(said);
  });

  it('the race recovered from, in miles', () => {
    expect(builtFrom.recovery({ distance: { customM: 15_000 }, date: '2026-11-15' }, 'mi')).toBe(
      'Regeneráció a 9,3 mi-es verseny után (nov. 15., vasárnap).',
    );
  });

  const runner: Runner = {
    level: 4,
    runsPerWeek: 2,
    availableDays: ['mon', 'thu'],
    longRunDay: 'thu',
    injuryHistory: false,
  };

  it.each([
    [runner, '4. szint, nem volt sérülésed az elmúlt egy évben.'],
    [
      { ...runner, age: 35, injuryHistory: true },
      '4. szint, 35 éves, volt sérülésed az elmúlt egy évben.',
    ],
  ])('the runner: %#', (answers, said) => {
    expect(builtFrom.you(answers)).toBe(said);
  });

  it.each<[Partial<Runner>, string]>([
    [{}, 'Heti 2 futás hétfőn és csütörtökön, a hosszú futás csütörtökön.'],
    [
      {
        runsPerWeek: 7,
        availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        longRunDay: 'sun',
      },
      'Heti 7 futás hétfőn, kedden, szerdán, csütörtökön, pénteken, szombaton és vasárnap, a hosszú futás vasárnap.',
    ],
    [
      { availableDays: ['wed', 'fri', 'sun'], longRunDay: 'sun' },
      'Heti 2 futás, a hosszú futás vasárnap, lehetséges futónapok: szerda, péntek és vasárnap.',
    ],
  ])('the week: %#', (answers, said) => {
    expect(builtFrom.week({ ...runner, ...answers })).toBe(said);
  });

  const tenK = { distanceM: 10_000, timeS: 3120, date: '2026-11-15' };
  const half = { distanceM: 21_097.5, timeS: 6900, date: '2026-10-04' };
  it.each<[Fitness, string]>([
    [{ results: [] }, 'Nincs friss eredmény.'],
    [
      { results: [], weeklyVolumeKm: 20, longestRunKm: 8 },
      'Nincs friss eredmény, heti 20 km, leghosszabb futás: 8 km.',
    ],
    [
      { results: [half], longestRunKm: 8.5 },
      'Félmaraton: 1:55:00 (okt. 4.), leghosszabb futás: 8,5 km.',
    ],
    [
      { results: [tenK, { ...half, distanceM: 8000 }], weeklyVolumeKm: 34 },
      '10 km: 52:00 (nov. 15.), 8 km: 1:55:00 (okt. 4.), heti 34 km.',
    ],
  ])('the fitness: %#', (answers, said) => {
    expect(builtFrom.fitness(answers, 'km')).toBe(said);
  });

  it.each([
    [0, 'Futás-séta, még nem tudsz megállás nélkül futni.'],
    [1, 'Futás-séta, 1 percet tudsz megállás nélkül futni.'],
    [2, 'Futás-séta, 2 percet tudsz megállás nélkül futni.'],
    [5, 'Futás-séta, 5 percet tudsz megállás nélkül futni.'],
    [10, 'Futás-séta, 10 percet tudsz megállás nélkül futni.'],
    [12.5, 'Futás-séta, 12,5 percet tudsz megállás nélkül futni.'],
  ])('running for %s minutes', (minutes, said) => {
    expect(builtFrom.runWalk(minutes)).toBe(said);
  });

  it('the start', () => {
    expect(builtFrom.start('2026-11-23')).toBe('Kezdés nov. 23-án, hétfőn.');
    expect(builtFrom.start('2026-12-01')).toBe('Kezdés dec. 1-jén, kedden.');
  });

  const strength: StrengthPrefs = {
    enabled: true,
    sessionsPerWeek: 2,
    availableDays: ['wed', 'thu'],
    legDay: 'withHardRuns',
    focus: 'running',
    minutes: 30,
    equipment: 'gym',
  };
  it.each<[Partial<StrengthPrefs>, string]>([
    [{ enabled: false }, 'Erősítés nélkül.'],
    [
      {},
      'Heti 2 erősítés szerdán és csütörtökön, 30 perc, erősítés futáshoz, konditerem, lábnap a kemény futások napján.',
    ],
    [
      { sessionsPerWeek: 1, focus: 'overall', equipment: 'dumbbells', legDay: 'separate' },
      'Heti 1 erősítés, 30 perc, általános erősítés, kézisúlyzó otthon, lábnap külön napon, lehetséges erősítőnapok: szerda és csütörtök.',
    ],
    [
      { equipment: 'none' },
      'Heti 2 erősítés szerdán és csütörtökön, 30 perc, erősítés futáshoz, eszköz nélkül, lábnap a kemény futások napján.',
    ],
  ])('the strength days: %#', (answers, said) => {
    expect(builtFrom.strength({ ...strength, ...answers })).toBe(said);
  });

  it.each([
    ['steady', 'comfortable', 'Heti táv: egyenletes, nehézség: kényelmes.'],
    ['progressive', 'balanced', 'Heti táv: növekvő, nehézség: kiegyensúlyozott.'],
    ['steady', 'challenging', 'Heti táv: egyenletes, nehézség: kemény.'],
  ] as const)('a %s and %s style', (volume, difficulty, said) => {
    expect(builtFrom.style({ volume, difficulty })).toBe(said);
  });
});
