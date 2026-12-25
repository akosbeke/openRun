import type { DistanceUnit, Level, PlanKind, PlanRequest, StrengthPrefs } from '@plansays/engine';
import type { SetupStep, StartChoice } from '../../codes.js';
import type { Shared } from '../../en/app/shared.js';
import type { Format } from '../../format.js';
import type { List } from '../../list.js';
import type { Rich } from '../../rich.js';
import type { Text } from '../../text.js';
import { article } from '../grammar.js';
import { builtFromText } from './setupBuiltFrom.js';

type Choice = { readonly label: string; readonly detail: string };
type InUnit = Record<DistanceUnit, string>;

const STEPS: Text['setup']['step'] = {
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
};

const KINDS: Record<PlanKind, Choice> = {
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
};

const COURSES: Record<Extract<PlanRequest, { kind: 'race' }>['race']['elevation'], string> = {
  flat: 'Sík',
  rolling: 'Hullámos',
  hilly: 'Dombos',
};

const inBoth = (text: string): InUnit => ({ km: text, mi: text });

const LEVELS: Record<Level, { label: string; detail: InUnit }> = {
  1: {
    label: 'Kezdő',
    detail: {
      km: 'Most kezded, vagy hetente 15 km-nél kevesebbet futsz.',
      mi: 'Most kezded, vagy hetente 10 mérföldnél kevesebbet futsz.',
    },
  },
  2: {
    label: 'Visszatérő',
    detail: inBoth('Korábban már futottál, és most térsz vissza.'),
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
    detail: inBoth('Versenyekre edzel, a legtöbb héten intervallokkal és tempófutással.'),
  },
};

// Answers to "Erősítesz is a futás mellett?"
const STRENGTH_MODES: Record<'off' | 'checklist' | 'openGym', Choice> = {
  off: { label: 'Nem', detail: 'Csak futás.' },
  checklist: {
    label: 'Igen, listával',
    detail: 'Rövid lista az erősítőnapokra. Kipipálod, és kész.',
  },
  openGym: { label: 'Igen, openGymmel', detail: 'Sorozatok és súlyok a saját openGymedből.' },
};

const FOCUSES: Record<StrengthPrefs['focus'], Choice> = {
  running: {
    label: 'Erősítés futáshoz',
    detail: 'Láb, törzs, csípő és lábfej. Felsőtest nélkül.',
  },
  overall: { label: 'Általános erősítés', detail: 'Láb, felsőtest és törzs.' },
};

const EQUIPMENT: Record<StrengthPrefs['equipment'], Choice> = {
  gym: { label: 'Konditerem', detail: 'Súlyzórudak, erőgépek és csigás gépek.' },
  dumbbells: {
    label: 'Kézisúlyzó otthon',
    detail: 'Kézisúlyzó vagy kettlebell, és egy pad vagy szék.',
  },
  none: { label: 'Eszköz nélkül', detail: 'Saját testsúly, egy fal és egy lépcsőfok.' },
};

const LEG_DAYS: Record<StrengthPrefs['legDay'], Choice> = {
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
};

// Links from the preview to the answer that stops the plan
const CHANGE: Record<Exclude<SetupStep, 'kind' | 'preview'>, string> = {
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
};

const optional = (label: string): Rich<'optional'> => [
  `${label} `,
  { mark: 'optional', text: '(nem kötelező)' },
];

const weeks = (n: number) => `${n} hét`;

// The questions a new plan is made from, and its preview
export function setupText(f: Format, list: List, { nearDayTitle }: Shared): Text['setup'] {
  const START_CHOICES: Record<StartChoice, string> = {
    today: nearDayTitle.today,
    tomorrow: nearDayTitle.tomorrow,
    nextMonday: 'Következő hétfő',
    earliest: 'Legkorábbi ajánlott kezdés',
  };

  return {
    step: STEPS,
    nextPlan: {
      eyebrow: 'Következő terv',
      startTitle: 'A következő terved kezdete',
      startWhy: 'Akkor kezdődik, amikor a mostani terved véget ér.',
    },
    progress: (step, steps) => `${steps} lépésből ${article(step)} ${step}.`,
    recommended: 'Ajánlott',

    kind: KINDS,

    race: {
      name: optional('Név'),
      date: 'Dátum',
      distance: 'Táv',
      customDistance: 'Más',
      distanceIn: { km: 'Táv kilométerben', mi: 'Táv mérföldben' },
      course: 'Pálya',
      courseOption: COURSES,
      goalTime: optional('Célidő'),
    },

    base: {
      ceiling: { km: 'Heti felső határ, km', mi: 'Heti felső határ, mérföld' },
      lowerCeiling: 'Alacsonyabb határ',
      higherCeiling: 'Magasabb határ',
      length: 'Időtartam',
      weeks,
      openEnded: { label: 'Határozatlan ideig', detail: 'Addig tart, amíg új tervet nem kezdesz.' },
    },

    recovery: { distance: 'Táv', date: 'A verseny dátuma' },

    you: {
      level: 'Szint',
      levelOption: LEVELS,
      injuryQuestion: 'Volt futósérülésed az elmúlt egy évben?',
      injuryWhy: 'Ha igen, óvatosabban növeljük a terhelést, és több könnyű nap marad.',
      injuries: 'Sérülés az elmúlt egy évben',
      no: 'Nem',
      yes: 'Igen',
      injuryNotes: optional('Mi történt?'),
    },

    fitness: {
      noResult: 'Nincs eredmény',
      noRecentTime: {
        label: 'Nincs friss eredmény',
        detail:
          'A szinted alapján megbecsüljük az edzettségedet, és a becslést a terv elején egy felmérő futással ellenőrizzük.',
      },
      longerRace: optional('Hosszabb verseny'),
      addLongerRace: 'Hosszabb verseny hozzáadása (nem kötelező)',
      weeklyDistance: { km: 'Heti km, elmúlt 4 hét', mi: 'Heti mérföld, elmúlt 4 hét' },
      longestRun: { km: 'Leghosszabb futás, km', mi: 'Leghosszabb futás, mérföld' },
      timeHint: 'Így írd be az időt: 52:00 vagy 1:45:30.',
      futureDate: 'Ez a dátum a jövőben van.',
    },

    runWalk: {
      minutes: 'Perc, könnyű tempóban',
      fewerMinutes: 'Kevesebb perc',
      moreMinutes: 'Több perc',
      commonAnswers: 'Gyakori válaszok',
      notYet: { label: 'Még nem megy', detail: 'Rövid kocogásokkal kezdünk, köztük sétával.' },
      canRun: (n) => `${n} perc`,
    },

    start: {
      date: 'A kezdés napja',
      choice: START_CHOICES,
      planLength: weeks,
      noStartFits: [
        'Ehhez a versenyhez egyik kezdőnap sem jó. ',
        { mark: 'link', text: 'Válassz másik versenydátumot' },
      ],
    },

    strength: {
      mode: 'Erősítés',
      modeOption: STRENGTH_MODES,
      later: 'Később',
      focus: 'Cél',
      focusOption: FOCUSES,
      equipment: 'Eszközök',
      equipmentOption: EQUIPMENT,
      sessionLength: 'Egy erősítés hossza',
      sessionsPerWeek: 'Heti erősítések száma',
      fewerSessions: 'Kevesebb erősítés',
      moreSessions: 'Több erősítés',
      days: 'Lehetséges erősítőnapok',
      tooFewDays: (sessions, picked) =>
        `${sessions} erősítéshez ${sessions} nap kell, de csak ${picked} napot választottál. Adj hozzá egy napot, vagy erősíts ritkábban.`,
      legDay: 'Mikor legyen a lábnap?',
      legDayOption: LEG_DAYS,
    },

    preview: {
      create: 'Terv létrehozása',
      dates: f.dateRange,
      planLength: weeks,
      openEnded: 'határozatlan ideig',
      warnings: 'Figyelmeztetések',
      leftOut: (session, date) =>
        `${session}, ${f.date(date, 'weekdayShort')}: ez az edzés kimarad, mert akkor már a következő terved tart. Ha meg szeretnéd tartani, előbb tedd át egy korábbi napra.`,
      builtFrom: 'A válaszaid',
      change: CHANGE,
    },

    builtFrom: builtFromText(f, list),

    problem: { general: 'Ezekből a válaszokból nem lehet tervet készíteni.' },
    // Beside a start date
    startProblem: {
      'plan-too-short': ({ params }) =>
        `Ez a kezdőnap túl közel van a versenyhez, amelyhez legalább ${params.minWeeks} hét edzés kell. Válassz későbbi versenydátumot.`,
      'race-before-start':
        'A verseny erre a napra vagy még korábbra esik. Válassz későbbi versenydátumot.',
    },
    nextPlanProblem: {
      'plan-too-short':
        'Ez a verseny túl hamar lesz ahhoz, hogy a mostani terved után még felkészülj rá. Válassz későbbi versenyt.',
      'plan-too-long':
        'Ez a verseny túl messze van ahhoz, hogy a felkészülés rögtön a mostani terved után kezdődjön. Válassz közelebbi versenyt, vagy állítsd be ezt később, amikor a mostani terved után már csak könnyű futásaid vannak.',
    },
  };
}
