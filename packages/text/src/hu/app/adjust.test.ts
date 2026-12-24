import type { ActivitySession, RaceSession, RunSession, Session } from '@plansays/engine';
import { textFor } from '../../text.js';

const { adjust } = textFor('hu');

it('lists what can be changed about the plan', () => {
  expect(adjust.title).toBe('Terv módosítása');
  expect(adjust.note).toBe('Minden változást látsz, mielőtt életbe lép.');
  expect(adjust.group).toEqual({
    life: 'Ha közbejön valami',
    add: 'Hozzáadás',
    change: 'A terv beállításai',
  });
  expect(adjust.option).toEqual({
    away: { title: 'Távollét', sub: 'Pihenő vagy könnyű futás, utána fokozatos visszatérés' },
    altitude: { title: 'Magaslati tartózkodás', sub: 'Lassabb tempók a magasban' },
    ease: { title: 'Nem vagyok 100%-os', sub: 'Könnyebb edzések 3–14 napig' },
    tuneUp: {
      title: 'Felkészülési verseny hozzáadása',
      row: 'Felkészülési verseny',
      sub: 'Előtte taper, utána regenerálódás',
      noRace: 'Csak olyan tervhez, amelynek van célversenye.',
    },
    activity: {
      title: 'Tevékenység hozzáadása',
      row: 'Tevékenység',
      sub: 'Túra, kerékpározás, egy nap síelés',
    },
    raceTime: {
      title: 'Versenyidő frissítése',
      row: 'Versenyidő',
      sub: 'A tempóid is ehhez igazodnak',
    },
    goalTime: { title: 'Célidő', sub: 'A verseny napjára. A tempóid nem változnak' },
    days: {
      title: 'Futónapok módosítása',
      row: 'Futónapok',
      sub: 'Napok, hosszú futás, heti futások száma',
    },
    style: { title: 'Heti táv és nehézség', sub: 'Az egyenletestől a keményig' },
  });
});

it('lists what can be changed about a session', () => {
  expect(adjust.sessionTitle).toBe('Edzés módosítása');
  expect(adjust.sessionOption).toEqual({
    move: {
      title: 'Áthelyezés másik napra',
      sub: 'Legfeljebb egy héttel előbbre vagy későbbre',
      noFreeDay: 'Nincs szabad nap, ahová áthelyezhető',
    },
    shorten: {
      title: 'Rövidítés',
      sub: 'Ugyanaz az edzés, rövidebben',
      timeTrial: 'A felmérő futást nem lehet lerövidíteni',
      shortest: 'Ennél rövidebb már nem lehet',
    },
    heat: {
      title: 'Meleg nap',
      sub: 'Lassabb tempók a meleg miatt',
      off: {
        logged: 'Már naplóztad',
        past: 'Már elmúlt',
        noPaces: 'Nincs benne céltempó',
      },
    },
    startTime: { title: 'Kezdési idő', notSet: 'Nincs megadva' },
  });
});

it('has the labels that several sheets share', () => {
  const { preview, from, to, starting, date } = adjust;
  expect({ preview, from, to, starting, date }).toEqual({
    preview: 'Előnézet',
    from: 'Kezdete',
    to: 'Vége',
    starting: 'Kezdés',
    date: 'Dátum',
  });
});

it('says why a date was turned down', () => {
  expect(adjust.noWeekLeft).toBe('A tervedben nem maradt teljes hét, amelyet módosítani lehetne.');
  expect(adjust.dateProblem).toEqual({
    'date-past': 'Válassz mai vagy későbbi dátumot.',
    'date-outside-plan': 'Válassz a terveden belüli dátumot.',
  });
  expect(adjust.startProblem.past).toBe('Válassz mai vagy későbbi kezdőnapot.');
  expect(adjust.startProblem.beforePlan('2026-12-01')).toBe('A terved dec. 1-jén kezdődik.');
  expect(adjust.startProblem.beforePlan('2026-12-14')).toBe('A terved dec. 14-én kezdődik.');
  expect(adjust.startProblem.beforePlan('2027-02-22')).toBe('A terved febr. 22-én kezdődik.');
  expect(adjust.startProblem.afterPlan).toBe('A terved addigra már véget ér.');
});

it.each([
  [undefined, 'dec. 21., hétfő'],
  ['today', 'dec. 21., hétfő (ma)'],
  ['nextWeek', 'dec. 21., hétfő (jövő hét)'],
] as const)('names the Monday a change starts from: %s', (when, label) => {
  expect(adjust.startMonday('2026-12-21', when)).toBe(label);
});

it('asks about time away, at altitude and not at 100%', () => {
  expect(adjust.away).toEqual({
    runningQuestion: 'Futsz majd, amíg távol vagy?',
    running: { none: 'Nem, szünetet tartok', easy: 'Igen, csak könnyű futások' },
  });
  expect(adjust.altitude.elevation).toEqual({ m: 'Magasság méterben', ft: 'Magasság lábban' });
  expect(adjust.altitude.hint(2500, 'm')).toBe(
    '2500 m felett nincs céltempó, ott intenzitás és pulzus alapján futsz.',
  );
  expect(adjust.altitude.hint(8203, 'ft')).toBe(
    '8203 ft felett nincs céltempó, ott intenzitás és pulzus alapján futsz.',
  );
  expect(adjust.ease).toEqual({
    length: 'Napok száma',
    fewerDays: 'Kevesebb nap',
    moreDays: 'Több nap',
    illHint: 'Ha beteg vagy, inkább tarts teljes szünetet: ehhez a Távollétet válaszd.',
  });
});

it('asks about an activity and a tune-up race', () => {
  expect(adjust.activity).toEqual({
    type: 'Tevékenység',
    minutes: 'Idő percben',
    effortHint: 'Nem kötelező. A kemény azt jelenti, hogy másnap is érezni fogod.',
    note: 'Ha hosszú vagy kemény futás van mellette, azt áttesszük másik napra, vagy lerövidítjük. A változást előbb látod.',
  });
  expect(adjust.tuneUp).toEqual({
    name: 'Név',
    distance: 'Táv',
    other: 'Más',
    otherDistance: { km: 'Más táv kilométerben', mi: 'Más táv mérföldben' },
    goalTime: 'Célidő',
    goalTimeHint: 'Ha üresen hagyod, a becsült időddel számolunk.',
  });
  expect(adjust.raceResult).toBe('A versenyeredményed');
  expect(adjust.goalTime).toEqual({ time: 'Idő', clear: 'Célidő törlése' });
});

it('has whole sentences for each unit', () => {
  expect(adjust.unit).toEqual({
    title: { km: 'A terv is kilométerben legyen?', mi: 'A terv is mérföldben legyen?' },
    body: {
      km: 'A futásokat kerek kilométerekre tervezzük újra, ezért a heti távok kicsit változnak.',
      mi: 'A futásokat kerek mérföldekre tervezzük újra, ezért a heti távok kicsit változnak.',
    },
  });
  expect(adjust.shorten.length).toEqual({ km: 'Táv kilométerben', mi: 'Táv mérföldben' });
  expect(adjust.shorten.minutes).toBe('Idő percben');
});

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

describe('the preview of a change', () => {
  const { proposal } = adjust;

  it.each<[string, readonly Session[], string, string, string]>([
    ['none', [], 'Pihenőnap', '', 'Pihenőnap'],
    ['one', [run], '400 m-es ismétlések', '8 km', '400 m-es ismétlések'],
    [
      'two',
      [hike, race],
      'Túra + 10 km-es verseny',
      '2 óra 30 perc · 10 km',
      'Túra, 10 km-es verseny',
    ],
  ])('names the sessions of a day: %s', (_, sessions, names, sizes, inWeek) => {
    expect(proposal.names(sessions, 'km')).toBe(names);
    expect(proposal.sizes(sessions, 'km')).toBe(sizes);
    expect(adjust.move.day(sessions, 'km')).toBe(inWeek);
  });

  it('sizes them in the unit', () => {
    expect(proposal.sizes([run], 'mi')).toBe('5 mi');
  });

  it('names the weeks that change', () => {
    expect(proposal.weeks(3, 3)).toBe('3. hét');
    expect(proposal.weeks(3, 6)).toBe('3–6. hét');
    expect([1, 2, 5, 10].map(proposal.changesInWeek)).toEqual([
      'Az 1. hét változásai',
      'A 2. hét változásai',
      'Az 5. hét változásai',
      'A 10. hét változásai',
    ]);
    expect([1, 2, 10].map(proposal.moreWeeks)).toEqual([
      'Még 1 hét változik',
      'Még 2 hét változik',
      'Még 10 hét változik',
    ]);
  });

  it('says what it does and what can be done', () => {
    const { title, becomes, nothing, changeGoalTime, outdated, apply, historyNote } = proposal;
    expect({ title, becomes, nothing, changeGoalTime, outdated, apply, historyNote }).toEqual({
      title: 'Javasolt módosítás',
      becomes: 'helyette',
      nothing: 'Semmi nem változik.',
      changeGoalTime: 'Célidő módosítása',
      outdated:
        'Amíg ez nyitva volt, változtak a futásaid vagy a terved. Zárd be, és add meg újra a módosítást.',
      apply: 'Elfogadás',
      historyNote:
        'Az elfogadott módosítások a Terv › Módosítások alatt vannak, ott vissza is vonhatod őket.',
    });
  });

  it('says why a change is checked again', () => {
    const { why, nothing, drop, behind } = proposal.recheck;
    expect(why).toBe(
      'A terved egy másik eszközön megváltozott, mióta ezt a módosítást megadtad. Most ez az eredménye.',
    );
    expect(nothing).toBe(
      'Már semmit nem változtat a terven, így ha elveted, nem veszítesz semmit.',
    );
    expect(drop).toBe('Elvetés');
    expect([1, 2, 5].map(behind)).toEqual([
      '1 későbbi módosítás vár, amíg nem döntesz. Ha ezt elveted, a későbbi megmarad.',
      '2 későbbi módosítás vár, amíg nem döntesz. Ha ezt elveted, a későbbiek megmaradnak.',
      '5 későbbi módosítás vár, amíg nem döntesz. Ha ezt elveted, a későbbiek megmaradnak.',
    ]);
  });
});

describe('shortening a run', () => {
  const { between, enterBetween } = adjust.shorten;

  it('gives the range by distance, the least rounded up', () => {
    const range = { leastM: 2929, mostM: 8000 };
    expect(between(range, 'km')).toBe('3 km és 8 km között');
    expect(enterBetween(range, 'km')).toBe('3 km és 8 km közötti távot adj meg.');
    const miles = { leastM: 3218, mostM: 5632.7 };
    expect(between(miles, 'mi')).toBe('2 mi és 3,5 mi között');
    expect(enterBetween(miles, 'mi')).toBe('2 mi és 3,5 mi közötti távot adj meg.');
  });

  it('gives the range by time, with the unit once', () => {
    expect(between({ leastS: 901, mostS: 3300 }, 'km')).toBe('16 és 55 perc között');
  });
});

it('asks about a hot day', () => {
  const { title, temperature, hint, clear } = adjust.heat;
  expect(title('2026-12-11', '2026-12-11')).toBe('Meleg nap ma');
  expect(title('2026-12-15', '2026-12-11')).toBe('Meleg nap dec. 15-én');
  expect(title('2027-01-02', '2026-12-31')).toBe('Meleg nap jan. 2-án');
  expect(temperature).toEqual({ C: 'Hőmérséklet, °C', F: 'Hőmérséklet, °F' });
  expect(hint(16, 30, 'C')).toBe(
    '16 °C-tól lassabbak a tempók. 30 °C-tól nincs céltempó, intenzitás és pulzus alapján futsz.',
  );
  expect(hint(60, 86, 'F')).toBe(
    '60 °F-tól lassabbak a tempók. 86 °F-tól nincs céltempó, intenzitás és pulzus alapján futsz.',
  );
  expect(clear).toBe('Mégsincs meleg');
});

it('asks about a run to log', () => {
  const { rep, ...labels } = adjust.log;
  expect(labels).toEqual({
    outcome: 'Teljesítetted?',
    where: 'Hol futottál?',
    ranAt: { treadmill: 'Futópadon', outdoors: 'Szabadban' },
    addPaces: 'Ismétlések tempójának megadása',
    addPacesHint: 'A tempójavaslatok ezeket is figyelembe veszik.',
    faster: 'Gyorsabb',
    slower: 'Lassabb',
    effort: 'Intenzitás',
    reason: 'Miért maradt ki?',
  });
  expect([1, 5, 12].map(rep)).toEqual(['1. ismétlés', '5. ismétlés', '12. ismétlés']);
});

it('asks before a new plan replaces the current one', () => {
  expect(adjust.replace).toEqual({
    title: 'Új tervet kezdesz?',
    body: 'A mostani terved félbehagyottként a korábbi tervek közé kerül.',
    confirm: 'Új terv indítása',
  });
});

it('asks for a start time', () => {
  expect(adjust.startTime).toEqual({ time: 'Időpont', remove: 'Időpont törlése' });
});
