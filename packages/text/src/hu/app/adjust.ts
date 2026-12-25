import type { DistanceUnit, Trip } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { leastDistance } from '../../limits.js';
import type { Text } from '../../text.js';
import { onDay, withEnding } from '../grammar.js';
import { distanceNames } from '../names.js';
import { NO_WEEK_LEFT } from '../problems.js';
import { proposalText } from './adjustProposal.js';
import { suggestionText } from './adjustSuggestion.js';
import { PREVIEW } from './fragments.js';

type RangeM = { readonly leastM: number; readonly mostM: number };
type RangeS = { readonly leastS: number; readonly mostS: number };

const RUNNING: Record<Trip['running'], string> = {
  none: 'Nem, szünetet tartok',
  easy: 'Igen, csak könnyű futások',
};

// The sheets that change the plan or log a run, the preview of a change, and the suggestions
export function adjustText(f: Format, plan: PlanText): Text['adjust'] {
  const { sessionName } = distanceNames(f);

  const distances = ({ leastM, mostM }: RangeM, unit: DistanceUnit) =>
    `${f.measure(f.trimmed(leastDistance(leastM, unit), 1), unit)} és ${f.distance(mostM, unit)}`;
  const times = ({ leastS, mostS }: RangeS) =>
    `${Math.ceil(leastS / 60)} és ${f.minutes(Math.round(mostS / 60))}`;

  return {
    proposal: proposalText(f, plan),
    suggestion: suggestionText(f),

    title: 'Terv módosítása',
    note: 'Minden változást látsz, mielőtt életbe lép.',
    group: {
      life: 'Ha közbejön valami',
      add: 'Hozzáadás',
      change: 'A terv beállításai',
    },
    option: {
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
        title: plan.today.addActivity,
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
    },

    sessionTitle: 'Edzés módosítása',
    sessionOption: {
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
    },
    sessionRecorded: 'Már rögzítve',

    preview: PREVIEW,
    // The first and the last day of time away or at altitude
    from: 'Kezdete',
    to: 'Vége',
    starting: 'Kezdés',
    date: 'Dátum',
    noWeekLeft: NO_WEEK_LEFT,
    dateProblem: {
      'date-past': 'Válassz mai vagy későbbi dátumot.',
      'date-outside-plan': 'Válassz a terveden belüli dátumot.',
    },
    startProblem: {
      past: 'Válassz mai vagy későbbi kezdőnapot.',
      beforePlan: (planStart) => `A terved ${onDay(f.date(planStart, 'short'))} kezdődik.`,
      afterPlan: 'A terved addigra már véget ér.',
    },
    startMonday: (date, when) => {
      const day = f.date(date, 'weekdayShort');
      if (when === 'today') return `${day} (ma)`;
      return when === 'nextWeek' ? `${day} (jövő hét)` : day;
    },

    away: {
      runningQuestion: 'Futsz majd, amíg távol vagy?',
      running: RUNNING,
    },

    altitude: {
      elevation: { m: 'Magasság méterben', ft: 'Magasság lábban' },
      hint: (noPacesAbove, unit) =>
        `${f.elevation(noPacesAbove, unit)} felett nincs céltempó, ott intenzitás és pulzus alapján futsz.`,
    },

    ease: {
      length: 'Napok száma',
      fewerDays: 'Kevesebb nap',
      moreDays: 'Több nap',
      illHint: 'Ha beteg vagy, inkább tarts teljes szünetet: ehhez a Távollétet válaszd.',
    },

    activity: {
      type: 'Tevékenység',
      minutes: 'Idő percben',
      effortHint: 'Nem kötelező. A kemény azt jelenti, hogy másnap is érezni fogod.',
      note: 'Ha hosszú vagy kemény futás van mellette, azt áttesszük másik napra, vagy lerövidítjük. A változást előbb látod.',
    },

    tuneUp: {
      name: 'Név',
      distance: 'Táv',
      other: 'Más',
      otherDistance: { km: 'Más táv kilométerben', mi: 'Más táv mérföldben' },
      goalTime: 'Célidő',
      goalTimeHint: 'Ha üresen hagyod, a becsült időddel számolunk.',
    },

    raceResult: 'A versenyeredményed',

    goalTime: { time: 'Idő', clear: 'Célidő törlése' },

    unit: {
      title: { km: 'A terv is kilométerben legyen?', mi: 'A terv is mérföldben legyen?' },
      body: {
        km: 'A futásokat kerek kilométerekre tervezzük újra, ezért a heti távok kicsit változnak.',
        mi: 'A futásokat kerek mérföldekre tervezzük újra, ezért a heti távok kicsit változnak.',
      },
    },

    move: {
      day: (sessions, unit) =>
        sessions.length === 0
          ? plan.rest.title
          : sessions.map((s) => sessionName(s, unit)).join(', '),
    },

    shorten: {
      length: { km: 'Táv kilométerben', mi: 'Táv mérföldben' },
      minutes: 'Idő percben',
      between: (range, unit) =>
        `${'leastM' in range ? distances(range, unit) : times(range)} között`,
      enterBetween: (range, unit) => `${distances(range, unit)} közötti távot adj meg.`,
    },

    heat: {
      title: (date, today) => `Meleg nap ${date === today ? 'ma' : onDay(f.date(date, 'short'))}`,
      temperature: { C: 'Hőmérséklet, °C', F: 'Hőmérséklet, °F' },
      hint: (from, noPacesFrom, unit) =>
        `${withEnding(f.temperature(from, unit), '-tól')} lassabbak a tempók. ${withEnding(f.temperature(noPacesFrom, unit), '-tól')} nincs céltempó, intenzitás és pulzus alapján futsz.`,
      clear: 'Mégsincs meleg',
    },

    startTime: { time: 'Időpont', remove: 'Időpont törlése' },

    log: {
      outcome: 'Teljesítetted?',
      where: 'Hol futottál?',
      ranAt: { treadmill: plan.session.page.where.treadmill, outdoors: 'Szabadban' },
      addPaces: 'Ismétlések tempójának megadása',
      addPacesHint: 'A tempójavaslatok ezeket is figyelembe veszik.',
      rep: (n) => `${n}. ismétlés`,
      faster: 'Gyorsabb',
      slower: 'Lassabb',
      effort: plan.session.figure.effort,
      reason: 'Miért maradt ki?',
    },

    replace: {
      title: 'Új tervet kezdesz?',
      body: 'A mostani terved félbehagyottként a korábbi tervek közé kerül.',
      confirm: 'Új terv indítása',
    },
  };
}
