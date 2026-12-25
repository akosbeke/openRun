import type { DistanceUnit, PaceZones, PhaseName, Problem, Week } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Shared } from '../../en/app/shared.js';
import type { ProblemText } from '../../en/problems.js';
import type { Format } from '../../format.js';
import { capitalArticle, withEnding } from '../grammar.js';
import { PHASE_NAMES } from '../names.js';
import { sessionText } from './planSession.js';

// In the chart, for a phase too short for its name
const PHASE_LETTERS: Record<PhaseName, string> = {
  leadIn: 'B',
  runWalk: 'F',
  base: 'A',
  build: 'É',
  peak: 'Cs',
  taper: 'T',
  recovery: 'R',
};

const ADJUSTMENTS: Record<NonNullable<Week['adjustment']>, string> = {
  shortened: 'Rövidítve',
  away: 'Távollét',
  easing: 'Kímélő hét',
  tuneUp: 'Felkészülési verseny',
  return: 'Fokozatos visszatérés',
};

// How a past plan ended
const OUTCOMES: Record<'completed' | 'abandoned', string> = {
  completed: 'Befejezve',
  abandoned: 'Félbehagyva',
};

const PACE_ZONES: Record<keyof PaceZones, string> = {
  easyCeiling: 'Könnyű',
  marathon: 'Maratoni',
  threshold: 'Küszöb',
  interval: 'Intervall',
  repetition: 'Ismétlés',
};

// Today, the plan and the pages of its workouts
export function planText(f: Format, { planName }: Shared, problemText: ProblemText): PlanText {
  // what: a whole sentence. The general problem would only say again that it failed
  const withProblem = (what: string) => (problem: Problem, unit: DistanceUnit) =>
    problem.code === 'general' ? what : `${what} ${problemText(problem, unit)}`;
  // "24,3 / 40 km"
  const distanceDone = (doneM: number, plannedM: number, unit: DistanceUnit) =>
    `${f.distanceNumber(doneM, unit)} / ${f.distance(plannedM, unit)}`;

  return {
    session: sessionText(f),

    today: {
      pickGoal: 'Válaszd ki a következő célodat',
      addRaceResult: 'Versenyeredmény megadása',
      outsidePlan: (start, end) =>
        `Ez a nap a terven kívül esik. A terv ${withEnding(f.date(start, 'shortYear'), '-tól')} ${withEnding(f.date(end, 'shortYear'), '-ig')} tart.`,
      goToStart: 'Ugrás a terv elejére',
      addActivity: 'Tevékenység hozzáadása',
      activities: 'Tevékenységek',
      doneToday: 'Ma teljesítve',
      week: 'Hét',
      previousWeek: 'Előző hét',
      nextWeek: 'Következő hét',
    },

    rest: {
      title: 'Pihenőnap',
      afterHardDay: 'Tegnap kemény napod volt. A munka ma, pihenés közben térül meg.',
      today: 'Mára nincs edzésed.',
      otherDay: 'Erre a napra nincs edzésed.',
    },

    none: {
      status: 'Most nincs terved',
      kicker: 'Még nincs terved',
      title: 'Mi jön most?',
      onToday:
        'Verseny, alapozás vagy újrakezdés. A Plan Says Run a te időbeosztásodhoz igazítja a heteket.',
      onPlan: 'Itt látod majd a heteidet, az edzéseidet és a tempóidat, ha elindítasz egy tervet.',
      start: 'Terv indítása',
    },

    header: {
      // The date has its year when that is not today's
      race: (request, date, today, unit) =>
        `${planName(request, unit)}, ${f.date(date, date.slice(0, 4) === today.slice(0, 4) ? 'dayMonth' : 'dayMonthYear')}`,
      weeks: (request, n, unit) => `${planName(request, unit)}, ${n} hét`,
      openEnded: (request, unit) => `${planName(request, unit)}, határozatlan ideig`,
    },
    adjustPanel: {
      title: 'Nem vagy jól, vagy elutazol?',
      sub: 'Add meg itt, és a terved igazodik hozzá.',
      more: 'További lehetőségek',
    },

    overview: {
      weeks: 'Hetek',
      week: (index, planned, unit) =>
        `${index}. hét, ${'metres' in planned ? f.distance(planned.metres, unit) : f.duration(planned.seconds)}`,
      phaseLetter: PHASE_LETTERS,
      phase: (phase, first, last) =>
        `${PHASE_NAMES[phase]}, ${first === last ? first : `${first}–${last}`}. hét`,
      race: 'Verseny',
      yourGoal: 'Célidő',
    },

    week: {
      title: (index) => `${index}. hét`,
      ofPlan: (index, last) => `${index}. hét (összesen ${last})`,
      days: (index) => `${capitalArticle(index)} ${index}. hét napjai`,
      distanceDone,
      timeDone: (doneS, plannedS) => `${f.duration(doneS)} / ${f.duration(plannedS)}`,
      cutback: 'Könnyített hét',
      adjustment: ADJUSTMENTS,
      earlier: (n) => `${n} korábbi hét`,
    },

    allWeeks: { sub: 'Tarts lenyomva egy edzést az áthelyezéshez' },

    newPlan: 'Új terv',

    rows: {
      nextRecovery: (weeks) => `Következik: regeneráció, ${weeks} hét`,
      nextEasyRunning: 'Következik: könnyű futások, amíg nem választasz új célt',
      nextStarts: (request, start, unit) =>
        `Következik: ${planName(request, unit)}, ${withEnding(f.date(start, 'short'), '-tól')}`,
      plans: 'Korábbi és következő tervek',
      fitness: (distanceM, timeS, unit) =>
        `Mostani edzettség: ${f.raceDistance(distanceM, unit)} ${f.raceTime(timeS)} alatt`,
      paces: 'Erre épülnek az edzéseid',
      lastChange: (date) => `Utolsó: ${f.date(date, 'short')}, visszavonható`,
    },

    group: { now: 'Jelenlegi', next: 'Következő', past: 'Korábbi' },

    next: {
      setUp: 'Következő terv beállítása',
      change: 'Módosítás',
      recovery: (weeks) => `Regeneráció, ${weeks} hét`,
      easyRunning: 'Könnyű futások, amíg nem választasz új célt',
      starts: (request, start, unit) =>
        `${planName(request, unit)}, kezdés: ${f.date(start, 'short')}`,
      notBuilt: withProblem('A következő tervedet nem sikerült elkészíteni.'),
      notExtended: withProblem('A tervedet nem sikerült meghosszabbítani.'),
      notRestored: withProblem('A már beállított következő tervedet nem sikerült visszaállítani.'),
      missing: 'Még nincs következő terved.',
    },

    past: {
      heading: 'Korábbi tervek',
      outcome: OUTCOMES,
      distanceDone,
      raceTime: (timeS) => `Versenyidő: ${f.raceTime(timeS)}`,
      noneRead: 'A korábbi terveket nem sikerült beolvasni.',
      someNotRead: 'Néhány korábbi tervet nem sikerült beolvasni.',
      missing: 'Ez a terv nincs a korábbi tervek között.',
      notRead: 'Ezt a tervet nem sikerült beolvasni.',
    },

    details: {
      heading: 'Megjegyzések a tervedhez',
      paceZones: 'Tempózónák',
      paceZone: PACE_ZONES,
      hrZones: 'Pulzuszónák',
      hrZone: (zone) => `${zone}. zóna`,
      vdot: (vdot, estimated) =>
        `A tempóid alapja ez a ${estimated ? 'becsült ' : ''}VDOT-érték: ${f.vdot(vdot)}.`,
      noPaces: 'Az edzéseidnél az intenzitás számít, nem a tempó.',
      warnings: 'Figyelmeztetések',
    },

    changes: {
      none: 'Nincs visszavonható módosítás.',
      undo: 'Visszavonás',
      undoesLater: (n) => `Ezzel ${n} későbbi módosítást is visszavonsz.`,
      undoAll: 'Összes visszavonása',
      keep: 'Megtartás',
    },

    climb: (metres, unit) => `${f.climb(metres, unit)} szint`,
  };
}
