import type { Effort, SessionLog, StrengthSession } from '@plansays/engine';
import type { SessionState } from '../../codes.js';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import { sessionLabels } from '../../sessionLabels.js';
import { exercise } from '../exercises.js';
import { INTENSITIES, activityNounOf, inForm } from '../grammar.js';
import { activityName, distanceNames, raceNameHasLength } from '../names.js';
import { SKIP_REASONS_IN_SENTENCE } from './fragments.js';

const EFFORTS_IN_SENTENCE: Record<Effort, string> = {
  1: 'Regeneration',
  2: 'locker',
  3: 'moderat',
  4: 'Schwelle',
  5: 'hart',
};

// The effort of a planned activity, in the three words the runner picks from
const ACTIVITY_EFFORTS: Record<Effort, string> = {
  1: 'Locker',
  2: 'Locker',
  3: 'Moderat',
  4: 'Hart',
  5: 'Hart',
};

const PLANNED_WITH_EFFORT: Record<Effort, string> = {
  1: 'Geplant · locker',
  2: 'Geplant · locker',
  3: 'Geplant · moderat',
  4: 'Geplant · hart',
  5: 'Geplant · hart',
};

const DONE_WITH_EFFORT: Record<Effort, string> = {
  1: 'Erledigt · locker',
  2: 'Erledigt · locker',
  3: 'Erledigt · moderat',
  4: 'Erledigt · hart',
  5: 'Erledigt · hart',
};

const STATES: Record<'done' | 'skipped' | 'waiting' | 'missed', string> = {
  done: 'Erledigt',
  skipped: 'Ausgelassen',
  waiting: 'Aufgezeichnet',
  missed: 'Verpasst',
};

const STATES_IN_LABEL: Record<Exclude<SessionState, 'past'>, string> = {
  done: 'erledigt',
  skipped: 'ausgelassen',
  waiting: 'aufgezeichnet',
  missed: 'verpasst',
  today: 'geplant',
  upcoming: 'geplant',
};

// Nouns, so the same on their own and between other facts
const STRENGTH: Record<StrengthSession['type'], string> = {
  lower: 'Unterkörper',
  upper: 'Oberkörper',
  full: 'Ganzkörper',
  core: 'Rumpf',
};

const WHERE: Record<NonNullable<SessionLog['where']>, string> = {
  treadmill: 'auf dem Laufband',
  outdoors: 'draußen',
};

const plural = pluralIn('de');

// Between other facts too
export const strengthInLabel = ({ type, intensity }: StrengthSession): string =>
  `${STRENGTH[type]}, ${INTENSITIES[intensity]}`;

// A session of the plan: in rows and labels, on its panel and on its page
export function sessionText(f: Format): PlanText['session'] {
  const { sessionName, unbrokenSessionName } = distanceNames(f);

  const labels = sessionLabels(f, {
    sessionName,
    unbrokenSessionName,
    raceNameHasLength,
    activityName,
    forActivity: ({ code, type }) => {
      const activity = inForm(activityNounOf(type), 'your', 'accusative');
      return code === 'MOVED_FOR_ACTIVITY'
        ? `Verschoben für ${activity}`
        : `Gekürzt für ${activity}`;
    },
    tuneUpNote: ({ goal, targetTimeS }) =>
      `Testwettkampf · ${goal ? 'Ziel' : 'Prognose'} ${f.raceTime(targetTimeS)}`,
    strengthNote: strengthInLabel,
    strengthInLabel,
    activity: {
      planned: 'Geplant',
      done: 'Erledigt',
      effort: ACTIVITY_EFFORTS,
      plannedWithEffort: PLANNED_WITH_EFFORT,
      doneWithEffort: DONE_WITH_EFFORT,
    },
    stateInLabel: STATES_IN_LABEL,
    restInLabel: 'Ruhetag',
    outsidePlanInLabel: 'außerhalb dieses Plans',
  });

  return {
    ...labels,
    state: STATES,

    effortShape: (efforts) =>
      `Verlauf der Intensität: ${efforts.map((e) => EFFORTS_IN_SENTENCE[e]).join(', ')}`,
    strengthShape: 'Krafteinheit',

    kicker: {
      race: 'Wettkampf',
      raceDay: 'Wettkampftag',
      tuneUp: 'Testwettkampf',
      strength: 'Krafttraining',
      activity: 'Geplante Aktivität',
      activityDone: 'Geplante Aktivität · erledigt',
    },
    planSays: {
      effort: {
        1: 'Plan says: Regeneration',
        2: 'Plan says: locker',
        3: 'Plan says: moderat',
        4: 'Plan says: Schwelle',
        5: 'Plan says: hart',
      },
      race: 'Plan says: Wettkampf',
      tuneUp: 'Plan says: Testwettkampf',
      strength: 'Plan says: Krafttraining',
      rest: 'Plan says:',
    },
    strengthTitle: STRENGTH,
    strengthLength: ({ minutes, intensity }) => `${f.minutes(minutes)}, ${INTENSITIES[intensity]}`,
    figure: {
      time: 'Zeit',
      pace: 'Pace',
      heartRate: 'Puls',
      distance: 'Distanz',
      effort: 'Intensität',
      goal: 'Ziel',
      fitnessToday: 'Aktuelle Form',
      estimatedFinish: 'Prognose',
    },
    activityEffort: ACTIVITY_EFFORTS,
    tuneUpTarget: ({ goal, targetTimeS }) => [
      { text: goal ? 'Ziel' : 'Prognose', num: false },
      ...f.raceTimeParts(targetTimeS),
    ],

    page: {
      more: 'Mehr',
      whereYouRun: 'Wo du läufst',
      where: { outdoor: 'Draußen', treadmill: 'Laufband' },
      steps: 'Ablauf',
      why: 'Warum diese Einheit',
      editLog: 'Bearbeiten',
      viewRun: 'Lauf ansehen',
      addResult: 'Ergebnis eintragen',
      result: (timeS) => `Dein Ergebnis: ${f.raceTime(timeS)}`,
      editResult: 'Ergebnis bearbeiten',
      removeActivityNote: 'Dafür verschobene Läufe bleiben, wo sie sind',
      notInPastPlan: 'Diese Einheit ist nicht in diesem Plan.',
      notInPlan: 'Diese Einheit ist nicht im aktuellen Plan.',
    },
    log: ({ status, skipReason, where, effort }) =>
      (status === 'skipped'
        ? ['Ausgelassen', ...(skipReason ? [SKIP_REASONS_IN_SENTENCE[skipReason]] : [])]
        : [
            'Erledigt',
            ...(where ? [WHERE[where]] : []),
            ...(effort === undefined ? [] : [`Anstrengung ${effort}`]),
          ]
      ).join(' · '),
    logRun: 'Lauf eintragen',
    addSpeeds: 'Geschwindigkeiten vom Laufband eintragen',
    howDidItFeel: 'Wie hat es sich angefühlt?',
    linkRun: 'Lauf verknüpfen',
    runsOnDay: (n) =>
      plural(n, { one: `${n} Lauf an diesem Tag`, other: `${n} Läufe an diesem Tag` }),

    hrZone: (zone) => `Pulszone ${zone}`,
    times: (n) => `${n}-mal`,
    strengthWarmUp: 'Aufwärmen: 5 min lockeres Cardio und Beinschwünge.',
    strengthItem: (item, { unbroken = false } = {}) => {
      const work = `${exercise(item.exerciseId)} ${(unbroken ? f.unbroken : f).sets(item.sets, item)}`;
      return item.perSide ? `${work} pro Seite` : work;
    },
  };
}
