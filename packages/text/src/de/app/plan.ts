import type { DistanceUnit, PaceZones, PhaseName, Problem, Week } from '@openrun/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Shared } from '../../en/app/shared.js';
import type { ProblemText } from '../../en/problems.js';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import { PHASE_NAMES } from '../names.js';
import { sessionText } from './planSession.js';

// In the chart, for a phase too short for its name
const PHASE_LETTERS: Record<PhaseName, string> = {
  leadIn: 'E',
  runWalk: 'L',
  base: 'G',
  build: 'A',
  peak: 'H',
  taper: 'T',
  recovery: 'R',
};

const ADJUSTMENTS: Record<NonNullable<Week['adjustment']>, string> = {
  shortened: 'Gekürzt',
  away: 'Unterwegs',
  easing: 'Schonung',
  tuneUp: 'Testwettkampf',
  return: 'Wiederaufbau',
};

// How a past plan ended
const OUTCOMES: Record<'completed' | 'abandoned', string> = {
  completed: 'Abgeschlossen',
  abandoned: 'Abgebrochen',
};

const PACE_ZONES: Record<keyof PaceZones, string> = {
  easyCeiling: 'Locker',
  marathon: 'Marathon',
  threshold: 'Schwelle',
  interval: 'Intervalle',
  repetition: 'Wiederholungen',
};

const plural = pluralIn('de');
const weeks = (n: number) => plural(n, { one: `${n} Woche`, other: `${n} Wochen` });

// Today, the plan and the pages of its workouts
export function planText(f: Format, { planName }: Shared, problemText: ProblemText): PlanText {
  // what: a whole sentence. The general problem would only say again that it failed
  const withProblem = (what: string) => (problem: Problem, unit: DistanceUnit) =>
    problem.code === 'general' ? what : `${what} ${problemText(problem, unit)}`;
  // "24,3 von 40 km"
  const distanceDone = (doneM: number, plannedM: number, unit: DistanceUnit) =>
    `${f.distanceNumber(doneM, unit)} von ${f.distance(plannedM, unit)}`;

  return {
    session: sessionText(f),

    today: {
      pickGoal: 'Wähle dein nächstes Ziel',
      addRaceResult: 'Wettkampfergebnis eintragen',
      outsidePlan: (start, end) =>
        `Dieser Tag liegt außerhalb dieses Plans (${f.date(start, 'shortYear')} – ${f.date(end, 'shortYear')}).`,
      goToStart: 'Zum Planstart',
      addActivity: 'Aktivität hinzufügen',
      activities: 'Aktivitäten',
      doneToday: 'Heute erledigt',
      week: 'Woche',
      previousWeek: 'Vorherige Woche',
      nextWeek: 'Nächste Woche',
    },

    rest: {
      title: 'Ruhetag',
      afterHardDay: 'Gestern war hart. Heute zahlt es sich aus.',
      today: 'Heute ist nichts geplant.',
      otherDay: 'Nichts geplant.',
    },

    none: {
      status: 'Zurzeit kein Plan',
      kicker: 'Noch kein Plan',
      title: 'Was kommt als Nächstes?',
      onToday:
        'Ein Wettkampf, eine Grundlage oder der Wiedereinstieg. openRun richtet die Wochen nach deinen Tagen aus.',
      onPlan: 'Hier siehst du deine Wochen, Einheiten und Paces, sobald du einen Plan startest.',
      start: 'Plan starten',
    },

    header: {
      // The date has its year when that is not today's
      race: (request, date, today, unit) =>
        `${planName(request, unit)}, ${f.date(date, date.slice(0, 4) === today.slice(0, 4) ? 'dayMonth' : 'dayMonthYear')}`,
      weeks: (request, n, unit) => `${planName(request, unit)}, ${weeks(n)}`,
      openEnded: (request, unit) => `${planName(request, unit)}, ohne Enddatum`,
    },
    adjust: 'Plan anpassen',

    overview: {
      weeks: 'Wochen',
      week: (index, planned, unit) =>
        `Woche ${index}, ${'metres' in planned ? f.distance(planned.metres, unit) : f.duration(planned.seconds)}`,
      phaseLetter: PHASE_LETTERS,
      phase: (phase, first, last) =>
        first === last
          ? `${PHASE_NAMES[phase]}, Woche ${first}`
          : `${PHASE_NAMES[phase]}, Wochen ${first} bis ${last}`,
      race: 'Wettkampf',
      yourGoal: 'Dein Ziel',
    },

    week: {
      title: (index) => `Woche ${index}`,
      days: (index) => `Tage in Woche ${index}`,
      distanceDone,
      timeDone: (doneS, plannedS) => `${f.duration(doneS)} von ${f.duration(plannedS)}`,
      cutback: 'Entlastungswoche',
      adjustment: ADJUSTMENTS,
      earlier: (n) => plural(n, { one: `${n} frühere Woche`, other: `${n} frühere Wochen` }),
    },

    yourPlans: 'Deine Pläne',
    newPlan: 'Neuer Plan',
    plans: 'Pläne',

    next: {
      heading: 'Nächster Plan',
      setUp: 'Nächsten Plan einrichten',
      change: 'Ändern',
      recovery: (n) => `Regeneration, ${weeks(n)}`,
      easyRunning: 'Lockere Läufe, bis du ein Ziel wählst',
      starts: (request, start, unit) =>
        `${planName(request, unit)}, Start am ${f.date(start, 'short')}`,
      notBuilt: withProblem('Dein nächster Plan ließ sich nicht erstellen.'),
      notExtended: withProblem('Dein Plan ließ sich nicht verlängern.'),
      notRestored: withProblem('Dein vorgemerkter Plan ließ sich nicht wiederherstellen.'),
      missing: 'Auf diesen Plan folgt noch keiner.',
    },

    past: {
      heading: 'Frühere Pläne',
      outcome: OUTCOMES,
      distanceDone,
      raceTime: (timeS) => `Wettkampfzeit ${f.raceTime(timeS)}`,
      noneRead: 'Die früheren Pläne ließen sich nicht lesen.',
      someNotRead: 'Einige frühere Pläne ließen sich nicht lesen.',
      missing: 'Dieser Plan ist nicht unter den früheren Plänen.',
      notRead: 'Dieser Plan ließ sich nicht lesen.',
    },

    details: {
      heading: 'Details zum Plan',
      paceZones: 'Pace-Zonen',
      paceZone: PACE_ZONES,
      hrZones: 'Herzfrequenzzonen',
      hrZone: (zone) => `Zone ${zone}`,
      vdot: (vdot, estimated) => `VDOT ${f.vdot(vdot)}${estimated ? ' (geschätzt)' : ''}`,
      noPaces: 'Ohne Pace-Vorgaben, nach Intensität',
      warnings: 'Hinweise',
    },

    history: {
      heading: 'Verlauf',
      undo: 'Rückgängig',
      undoesLater: (n) =>
        plural(n, {
          one: `Damit machst du auch ${n} spätere Änderung rückgängig.`,
          other: `Damit machst du auch ${n} spätere Änderungen rückgängig.`,
        }),
      undoAll: 'Alle rückgängig machen',
      keep: 'Beibehalten',
    },

    climb: (metres, unit) => `${f.climb(metres, unit)} bergauf`,
  };
}
