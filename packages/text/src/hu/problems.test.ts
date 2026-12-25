import type { Problem, ProblemCode } from '@plansays/engine';
import { hungarianFormat } from './format.js';
import { problemText } from './problems.js';

type ParamsOf<C extends ProblemCode> =
  Extract<Problem, { code: C }> extends { params: infer P } ? P : undefined;
type Case<P> = readonly [params: P, km: string, mi?: string];

const NONE = undefined;

// Every code: what a runner reads in km, and in miles where it differs
const SENTENCES: { readonly [C in ProblemCode]: readonly Case<ParamsOf<C>>[] } = {
  general: [[NONE, 'Ezt a módosítást nem lehet végrehajtani. A terved nem változott.']],
  'bad-date': [
    [{ date: 'date', why: 'format' }, 'Ez a dátum érvénytelen. Válassz másikat.'],
    [{ date: 'start', why: 'format' }, 'A kezdés dátuma érvénytelen. Válassz másikat.'],
    [{ date: 'planStart', why: 'calendar' }, 'A kezdés dátuma érvénytelen. Válassz másikat.'],
    [{ date: 'race', why: 'calendar' }, 'A verseny dátuma érvénytelen. Válassz másikat.'],
    [{ date: 'result', why: 'calendar' }, 'Az eredmény dátuma érvénytelen. Válassz másikat.'],
    [{ date: 'run', why: 'calendar' }, 'A futás dátuma érvénytelen. Válassz másikat.'],
  ],
  'date-year': [
    [
      { date: 'race', maxYear: 9000 },
      'A verseny dátuma túl messze van. Válassz olyat, amely legkésőbb 9000-ben van.',
    ],
  ],
  'date-past': [
    [{ date: 'start' }, 'A kezdés dátuma a múltban van. Válassz mai vagy későbbi dátumot.'],
    [{ date: 'date' }, 'Ez a dátum a múltban van. Válassz mai vagy későbbi dátumot.'],
  ],
  'date-outside-plan': [
    [
      { date: 'start' },
      'A kezdés dátuma a terveden kívül esik. Válassz a terveden belüli dátumot.',
    ],
  ],
  'plan-too-short': [
    [
      { minWeeks: 4, availableWeeks: 2 },
      'Ehhez a versenyhez legalább 4 hét edzés kell, de a versenyig csak 2 teljes hét van.',
    ],
    [
      { minWeeks: 10, availableWeeks: 5 },
      'Ehhez a versenyhez legalább 10 hét edzés kell, de a versenyig csak 5 teljes hét van.',
    ],
    [
      { minWeeks: 6, availableWeeks: 1 },
      'Ehhez a versenyhez legalább 6 hét edzés kell, de a versenyig csak 1 teljes hét van.',
    ],
    [
      { minWeeks: 4, availableWeeks: 0 },
      'Ehhez a versenyhez legalább 4 hét edzés kell, de a versenyig egy teljes hét sincs.',
    ],
  ],
  'plan-too-long': [
    [
      { start: '2027-11-01' },
      'A verseny túl messze van. A tervet legkorábban ekkor érdemes kezdeni: 2027. nov. 1., hétfő.',
    ],
  ],
  'race-before-start': [[NONE, 'A verseny dátuma a kezdés dátuma után legyen.']],
  'recovery-before-race': [
    [NONE, 'A terv nem kezdődhet korábban, mint a verseny, amely után regenerálódsz.'],
  ],
  'race-distance-range': [
    [
      { maxM: 50_000 },
      'Legfeljebb 50 km-es versenytávot adj meg.',
      'Legfeljebb 31 mi-es versenytávot adj meg.',
    ],
  ],
  'race-time-unknown': [
    [NONE, 'Erre a versenytávra a Plan Says Run nem tud időt becsülni. Adj meg másik távot.'],
  ],
  'goal-pace': [
    [
      { fastSPerKm: 150, slowSPerKm: 900 },
      'Olyan célidőt adj meg, amelyhez 2:30 és 15:00 /km közötti tempó tartozik.',
      'Olyan célidőt adj meg, amelyhez 4:02 és 24:08 /mi közötti tempó tartozik.',
    ],
  ],
  'name-too-long': [[{ maxChars: 500 }, 'A verseny neve legfeljebb 500 karakter lehet.']],
  'notes-too-long': [[{ maxChars: 500 }, 'A sérüléseidről legfeljebb 500 karaktert írhatsz.']],
  'weekly-volume-max': [
    [{ maxKm: 300 }, 'Legfeljebb heti 300 km-t adj meg.', 'Legfeljebb heti 186 mi-et adj meg.'],
  ],
  'longest-run-max': [
    [
      { maxKm: 100 },
      'A leghosszabb futásod legfeljebb 100 km lehet.',
      'A leghosszabb futásod legfeljebb 62 mi lehet.',
    ],
  ],
  'runs-exceed-days': [
    [
      NONE,
      'Több futásod van egy héten, mint ahány napon futni tudsz. Adj hozzá egy napot, vagy fuss ritkábban.',
    ],
  ],
  'race-min-runs': [[{ min: 2 }, 'Egy versenytervhez legalább heti 2 futás kell.']],
  'long-run-day': [[NONE, 'A hosszú futás olyan napra essen, amikor tudsz futni.']],
  'strength-exceeds-days': [
    [
      NONE,
      'Több erősítésed van egy héten, mint ahány napon erősíteni tudsz. Adj hozzá egy napot, vagy erősíts ritkábban.',
    ],
  ],
  'no-layout': [
    [
      { runs: 4 },
      'Heti 4 futás nem fér el azokon a napokon, amikor futni tudsz. Válassz más napokat, vagy fuss ritkábban.',
    ],
    [
      { runs: 1 },
      'Heti 1 futás nem fér el azokon a napokon, amikor futni tudsz. Válassz más napokat, vagy fuss ritkábban.',
    ],
  ],
  'result-distance': [
    [
      { maxM: 100_000 },
      'Az eredmény távja legfeljebb 100 km lehet.',
      'Az eredmény távja legfeljebb 62 mi lehet.',
    ],
  ],
  'result-time': [[{ maxS: 172_800 }, 'Az eredmény ideje legfeljebb 48 óra lehet.']],
  'result-unrealistic': [
    [
      NONE,
      'Ebből a távból és időből a Plan Says Run nem tud tempókat számolni. Ellenőrizd mindkettőt.',
    ],
  ],
  'result-after-race': [[NONE, 'Az eredmény nem lehet későbbi, mint a versenyed napja.']],
  'result-is-goal-race': [[NONE, 'Ez a célversenyed eredménye. A verseny saját oldalán add meg.']],
  'no-paces': [[NONE, 'A futás-séta tervben nincsenek tempók, amelyeket frissíteni lehetne.']],
  'no-week-left': [
    [{ after: 'today' }, 'A tervedben nem maradt teljes hét, amelyet módosítani lehetne.'],
    [
      { after: 'result' },
      'Az eredmény után nem marad hét a tervedben, ezért nincs mit frissíteni.',
    ],
  ],
  'session-not-in-plan': [[NONE, 'Ez az edzés már nincs a tervedben.']],
  'session-past': [[NONE, 'Ez az edzés a múltban van.']],
  'move-after-plan': [
    [{ until: '2026-11-22' }, 'Ez a terv nov. 22-ig tart. Válassz egy napot a terv végéig.'],
    [{ until: '2026-11-01' }, 'Ez a terv nov. 1-jéig tart. Válassz egy napot a terv végéig.'],
  ],
  'move-race': [[NONE, 'A versenyt nem lehet áthelyezni.']],
  'move-tune-up': [[NONE, 'A felkészülési versenyt nem lehet áthelyezni.']],
  'move-activity': [
    [NONE, 'A betervezett tevékenységet nem lehet áthelyezni. Töröld, és add hozzá újra.'],
  ],
  'move-logged': [[NONE, 'A naplózott edzést nem lehet áthelyezni.']],
  'start-time-logged': [[NONE, 'A naplózott edzés kezdési idejét nem lehet módosítani.']],
  'move-same-day': [[NONE, 'Ez az edzés már azon a napon van. Válassz másik napot.']],
  'move-other-week': [
    [
      NONE,
      'Az edzést csak a saját hetére, az azt megelőző vagy az azt követő hétre lehet áthelyezni.',
    ],
  ],
  'move-race-week': [
    [NONE, 'A versenyed a hét elején van, ezért arra a hétre nem fér be más edzés.'],
  ],
  'move-past-race': [[NONE, 'Válassz a versenyed előtti napot.']],
  'move-on-tune-up': [[NONE, 'Azon a napon felkészülési verseny van. Válassz másik napot.']],
  'move-on-logged': [[NONE, 'Azon a napon már van naplózott edzés. Válassz másik napot.']],
  'only-run': [
    [{ action: 'shorten' }, 'Csak futást lehet lerövidíteni.'],
    [{ action: 'ease' }, 'Csak futást lehet könnyebbé tenni.'],
  ],
  'time-trial': [
    [{ action: 'shorten' }, 'A felmérő futást nem lehet lerövidíteni.'],
    [{ action: 'ease' }, 'A felmérő futást nem lehet könnyebbé tenni.'],
  ],
  'session-logged': [
    [{ action: 'shorten' }, 'A naplózott edzést nem lehet lerövidíteni.'],
    [{ action: 'ease' }, 'A naplózott edzést nem lehet könnyebbé tenni.'],
  ],
  'cannot-shorten': [[NONE, 'Ezt az edzést nem lehet lerövidíteni.']],
  'shorten-not-positive': [[NONE, '0-nál nagyobb számot adj meg.']],
  'shorten-no-distance': [[NONE, 'Ennek az edzésnek nincs távja, amelyet rövidíteni lehetne.']],
  'shorten-not-shorter': [[NONE, 'Kevesebbet adj meg, mint amennyi most az edzés.']],
  'shorten-min-time': [[{ minutes: 15 }, 'Legalább 15 percet adj meg.']],
  'shorten-min-distance': [
    [{ metres: 3401 }, 'Legalább 3,5 km-t adj meg.', 'Legalább 2,2 mi-et adj meg.'],
    [{ metres: 10_000 }, 'Legalább 10 km-t adj meg.', 'Legalább 6,3 mi-et adj meg.'],
  ],
  'shorten-min-run-walk': [[NONE, 'Ez a futás-séta nem lehet ilyen rövid. Adj meg hosszabb időt.']],
  'trip-end-before-start': [[NONE, 'A távollét vége nem lehet korábban, mint a kezdete.']],
  'trip-too-long': [
    [{ days: 28 }, 'A távollét legfeljebb 28 nap lehet. Ha hosszabb, kezdj új tervet.'],
  ],
  'trip-on-race': [[NONE, 'A verseny napja nem eshet a távollétedbe.']],
  'trip-on-tune-up': [[NONE, 'A verseny napja nem eshet a távollétedbe.']],
  'ease-days': [[{ min: 3, max: 14 }, '3 és 14 nap között válassz.']],
  'ease-back-kind': [
    [NONE, 'Fokozatosan visszatérni csak versenytervben vagy alapozó tervben lehet.'],
  ],
  'ease-back-too-soon': [
    [{ days: 7 }, 'Fokozatosan visszatérni legalább 7 nap kihagyás után lehet.'],
  ],
  'no-suggestion': [[NONE, 'Ez a javaslat már nem érvényes.']],
  'heat-range': [
    [
      { minC: 16, maxC: 50 },
      '16 °C és 50 °C közötti hőmérsékletet adj meg.',
      '60 °F és 122 °F közötti hőmérsékletet adj meg.',
    ],
  ],
  'no-hot-day': [[NONE, 'Az a nap nincs meleg napnak jelölve.']],
  'second-hot-day': [[{ date: '2026-12-21' }, 'A tervben már van egy meleg nap: dec. 21.']],
  'stay-too-long': [[{ days: 28 }, 'A magaslati tartózkodás legfeljebb 28 nap lehet.']],
  'altitude-range': [
    [
      { minM: 1001, maxM: 5000 },
      '1001 és 5000 m közötti magasságot adj meg.',
      '3283 és 16\u00a0405 ft közötti magasságot adj meg.',
    ],
  ],
  'altitude-overlap': [
    [NONE, 'Ez a tartózkodás átfedésben van egy másik magaslati tartózkodással.'],
  ],
  'not-monday': [[NONE, 'Válassz egy mai vagy későbbi hétfőt a terveden belül.']],
  'start-before-log': [[NONE, 'Válassz egy mai vagy későbbi hétfőt a terveden belül.']],
  'changes-nothing': [[NONE, 'Legalább egy dolgot változtass meg.']],
  'no-effect': [[NONE, 'Ez a módosítás nem érinti a terved hátralévő heteit.']],
  'days-moved-runs': [
    [
      NONE,
      'Több futást tettél át abból a hétből, mint amennyi benne lenne. Előbb tegyél vissza egyet, vagy kezdd a változtatást egy héttel később.',
    ],
  ],
  'repeated-week': [
    [
      { what: 'days' },
      'A tervedben van megismételt hét, ezért a futónapokat nem lehet megváltoztatni.',
    ],
    [
      { what: 'style' },
      'A tervedben van megismételt hét, ezért a heti távot és a nehézséget nem lehet megváltoztatni.',
    ],
    [
      { what: 'unit' },
      'A tervedben van megismételt hét, ezért a mértékegységet nem lehet megváltoztatni.',
    ],
  ],
  'no-goal-race': [
    [{ for: 'goalTime' }, 'Célidő csak olyan tervben lehet, amelynek van célversenye.'],
    [{ for: 'tuneUp' }, 'Felkészülési verseny csak olyan tervben lehet, amelynek van célversenye.'],
  ],
  'no-goal-time': [[NONE, 'A tervedben nincs célidő, amelyet törölni lehetne.']],
  'tune-up-near-race': [
    [
      { days: 14 },
      'A felkészülési verseny és a versenyed között legalább két hét legyen. Válassz korábbi dátumot.',
    ],
    [
      { days: 21 },
      'A felkészülési verseny és a versenyed között legalább 3 hét legyen. Válassz korábbi dátumot.',
    ],
    [
      { days: 10 },
      'A felkészülési verseny és a versenyed között legalább 10 nap legyen. Válassz korábbi dátumot.',
    ],
  ],
  'tune-up-on-activity': [
    [NONE, 'Arra a napra már terveztél egy tevékenységet. Válassz másik dátumot.'],
  ],
  'tune-up-in-taper': [[NONE, 'Válassz a taper kezdete előtti dátumot.']],
  'tune-up-near-another': [
    [
      { days: 7 },
      'Két felkészülési verseny között legalább egy hét legyen. Válassz másik dátumot.',
    ],
  ],
  'tune-up-on-log': [[NONE, 'Azon a napon már futottál. Válassz másik dátumot.']],
  'tune-up-after-hard-day': [
    [NONE, 'A naplód szerint az előző nap kemény volt. Válassz másik dátumot.'],
  ],
  'tune-up-too-short': [
    [
      { minM: 1000 },
      'Legalább 1 km-es, de a versenyednél rövidebb távot válassz.',
      'Legalább 0,7 mi-es, de a versenyednél rövidebb távot válassz.',
    ],
  ],
  'tune-up-not-shorter': [
    [
      { minM: 1000, raceM: 10_000 },
      'Legalább 1 km-es, de a versenyednél rövidebb távot válassz.',
      'Legalább 0,7 mi-es, de a versenyednél rövidebb távot válassz.',
    ],
  ],
  'tune-up-name': [[{ minChars: 1, maxChars: 60 }, 'A verseny neve 1–60 karakter legyen.']],
  'tune-up-no-fitness': [
    [NONE, 'A tervedben nincs edzettségi adat, amelyből versenyidőt lehetne becsülni.'],
  ],
  'activity-minutes': [[{ min: 10, max: 1440 }, '10 és 1440 perc közötti időt adj meg.']],
  'activity-on-race-day': [[NONE, 'Azon a napon versenyed van. Válassz másik dátumot.']],
  'activity-day-full': [[{ max: 2 }, 'Azon a napon már 2 tevékenység van. Válassz másik dátumot.']],
  'activity-after-plan': [[NONE, 'Az a dátum a terved vége után van. Válassz korábbit.']],
  'only-activity': [[NONE, 'Csak betervezett tevékenységet lehet törölni.']],
  'birth-date': [[NONE, 'Ellenőrizd a születési dátumot.']],
  'max-hr-range': [[{ min: 100, max: 230 }, 'A maximális pulzus 100 és 230 között legyen.']],
  'rest-hr-range': [[{ min: 30, max: 100 }, 'A nyugalmi pulzus 30 és 100 között legyen.']],
  'zone-limit-range': [[{ min: 60, max: 230 }, '60 és 230 közötti számot adj meg.']],
  'zones-order': [[NONE, 'Minden zóna felső határa legyen magasabb, mint az előzőé.']],
  'zones-above-max': [[NONE, 'A 4. zóna felső határa legyen a maximális pulzusod alatt.']],
  'link-no-run': [[NONE, 'Ez a futás már nincs meg.']],
  'link-run-taken': [[NONE, 'Ez a futás már össze van kapcsolva egy edzéssel.']],
  'link-run-copy': [
    [NONE, 'Ez egy olyan futás másolata, amely már össze van kapcsolva egy edzéssel.'],
  ],
  'link-not-a-run': [[NONE, 'Ez az edzés már nem futásként szerepel a tervedben.']],
  'link-session-taken': [
    [NONE, 'Ezt az edzést kihagytad, vagy már tartozik hozzá rögzített futás.'],
  ],
  'link-session-waiting': [[NONE, 'Ennek az edzésnek még hiányoznak a futópados sebességei.']],
  'link-other-week': [
    [
      NONE,
      'Futást csak ugyanannak a hétnek, az előzőnek vagy a következőnek az edzésével lehet összekapcsolni.',
    ],
  ],
  'link-speeds-missing': [[NONE, 'Az összekapcsoláshoz add meg a futópados sebességeket.']],
  'link-speeds-not-asked': [[NONE, 'Ehhez az edzéshez nem kellenek futópados sebességek.']],
  'run-not-linked': [[NONE, 'Ez a futás nincs összekapcsolva a terved egyik edzésével sem.']],
  'log-session-gone': [[NONE, 'Ez az edzés már nincs a tervedben.']],
  'log-other-date': [[NONE, 'A futást csak az edzés napjára lehet naplózni.']],
  'log-after-today': [[NONE, 'Ez a futás még hátravan. Az edzés napjától naplózhatod.']],
  'skip-reason-missing': [[NONE, 'Válaszd ki, miért hagytad ki.']],
  'effort-missing': [[NONE, 'Add meg a futás intenzitását.']],
  'effort-range': [[{ min: 1, max: 10 }, '1 és 10 közötti intenzitást válassz.']],
  'rep-speeds-missing': [[NONE, 'Add meg minden ismétlés sebességét.']],
  'rep-speeds-not-asked': [[NONE, 'Ehhez a futáshoz nem kell megadni az ismétlések sebességét.']],
  'rep-speeds-too-many': [[{ count: 3 }, '3 sebességet adj meg, minden ismétléshez egyet.']],
  'rep-speeds-count': [
    [{ count: 1 }, 'Egy sebességet adj meg, mert csak egy ismétlés van.'],
    [{ count: 10 }, '10 sebességet adj meg, minden ismétléshez egyet.'],
  ],
  'rep-speed-range': [
    [
      { minKph: 3, maxKph: 25 },
      'Az ismétlések sebessége 3 és 25 km/h között legyen.',
      'Az ismétlések sebessége 1,9 és 15,5 mph között legyen.',
    ],
  ],
  'rep-speed-step': [
    [{ step: 0.1, unit: 'km' }, 'Az ismétlések sebességét 0,1 km/h-s lépésekben lehet megadni.'],
    [{ step: 0.1, unit: 'mi' }, 'Az ismétlések sebességét 0,1 mph-s lépésekben lehet megadni.'],
  ],
  'lined-start': [[NONE, 'Válassz holnapi vagy későbbi kezdőnapot.']],
  'next-moved-session': [
    [
      NONE,
      'Áttettél egy edzést azokból a hetekből, amelyeket a következő terved felvált. Előbb tedd vissza.',
    ],
  ],
  'undo-loses-run': [
    [
      NONE,
      'Ezt a módosítást nem lehet visszavonni, mert elveszne vele egy már teljesített futásod.',
    ],
  ],
  'change-not-found': [[NONE, 'Ez a módosítás már nincs a módosítások között.']],
};

const rows = Object.entries(SENTENCES).flatMap(([code, cases]) =>
  (cases as readonly Case<unknown>[]).map(([params, km, mi]) => ({
    problem: (params === undefined ? { code } : { code, params }) as Problem,
    km,
    mi: mi ?? km,
  })),
);

describe('Hungarian problems', () => {
  const say = problemText(hungarianFormat());

  it.each(rows)('$problem.code: $km', ({ problem, km, mi }) => {
    expect(say(problem, 'km')).toBe(km);
    expect(say(problem, 'mi')).toBe(mi);
  });
});
