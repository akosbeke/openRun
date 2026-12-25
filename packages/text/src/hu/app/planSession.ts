import type { Effort, SessionLog, StrengthSession } from '@plansays/engine';
import type { SessionState } from '../../codes.js';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { sessionLabels } from '../../sessionLabels.js';
import { exercise } from '../exercises.js';
import { article, withEnding } from '../grammar.js';
import { activityName, activityNoun, distanceNames, raceNameHasLength } from '../names.js';
import { INTENSITIES_IN_SENTENCE, SKIP_REASONS_IN_SENTENCE } from './fragments.js';

const EFFORTS_IN_SENTENCE: Record<Effort, string> = {
  1: 'regeneráló',
  2: 'könnyű',
  3: 'közepes',
  4: 'küszöb',
  5: 'kemény',
};

// The effort of a planned activity, in the three words the runner picks from
const ACTIVITY_EFFORTS: Record<Effort, string> = {
  1: 'Könnyű',
  2: 'Könnyű',
  3: 'Közepes',
  4: 'Kemény',
  5: 'Kemény',
};

const PLANNED_WITH_EFFORT: Record<Effort, string> = {
  1: 'Betervezve · könnyű',
  2: 'Betervezve · könnyű',
  3: 'Betervezve · közepes',
  4: 'Betervezve · kemény',
  5: 'Betervezve · kemény',
};

const DONE_WITH_EFFORT: Record<Effort, string> = {
  1: 'Teljesítve · könnyű',
  2: 'Teljesítve · könnyű',
  3: 'Teljesítve · közepes',
  4: 'Teljesítve · kemény',
  5: 'Teljesítve · kemény',
};

const STATES: Record<'done' | 'skipped' | 'waiting' | 'missed', string> = {
  done: 'Teljesítve',
  skipped: 'Kihagyva',
  waiting: 'Rögzítve',
  missed: 'Elmaradt',
};

const STATES_IN_LABEL: Record<Exclude<SessionState, 'past'>, string> = {
  done: 'teljesítve',
  skipped: 'kihagyva',
  waiting: 'rögzítve',
  missed: 'elmaradt',
  today: 'betervezve',
  upcoming: 'betervezve',
};

const STRENGTH: Record<StrengthSession['type'], string> = {
  lower: 'Alsótest',
  upper: 'Felsőtest',
  full: 'Teljes test',
  core: 'Törzs',
};

const STRENGTH_IN_LABEL: Record<StrengthSession['type'], string> = {
  lower: 'alsótest',
  upper: 'felsőtest',
  full: 'teljes test',
  core: 'törzs',
};

const WHERE: Record<NonNullable<SessionLog['where']>, string> = {
  treadmill: 'futópadon',
  outdoors: 'szabadban',
};

// Between other facts
export const strengthInLabel = ({ type, intensity }: StrengthSession): string =>
  `${STRENGTH_IN_LABEL[type]}, ${INTENSITIES_IN_SENTENCE[intensity]}`;

// A session of the plan: in rows and labels, on its panel and on its page
export function sessionText(f: Format): PlanText['session'] {
  const { sessionName, unbrokenSessionName } = distanceNames(f);

  const labels = sessionLabels(f, {
    sessionName,
    unbrokenSessionName,
    raceNameHasLength,
    activityName,
    forActivity: ({ code, type }) => {
      const noun = activityNoun(type);
      return `${code === 'MOVED_FOR_ACTIVITY' ? 'Áthelyezve' : 'Lerövidítve'} ${article(noun)} ${noun} miatt`;
    },
    tuneUpNote: ({ goal, targetTimeS }) =>
      `Felkészülési verseny · ${goal ? 'Célidő' : 'Becsült idő'}: ${f.raceTime(targetTimeS)}`,
    strengthNote: ({ type, intensity }) =>
      `${STRENGTH[type]}, ${INTENSITIES_IN_SENTENCE[intensity]}`,
    strengthInLabel,
    activity: {
      planned: 'Betervezve',
      done: 'Teljesítve',
      effort: ACTIVITY_EFFORTS,
      plannedWithEffort: PLANNED_WITH_EFFORT,
      doneWithEffort: DONE_WITH_EFFORT,
    },
    stateInLabel: STATES_IN_LABEL,
    restInLabel: 'pihenőnap',
    outsidePlanInLabel: 'a terven kívül',
  });

  return {
    ...labels,
    state: STATES,

    effortShape: (efforts) =>
      `Az edzés intenzitása: ${efforts.map((e) => EFFORTS_IN_SENTENCE[e]).join(', ')}`,
    strengthShape: 'Erősítés',

    kicker: {
      race: 'Verseny',
      raceDay: 'A verseny napja',
      tuneUp: 'Felkészülési verseny',
      strength: 'Erősítés',
      activity: 'Betervezett tevékenység',
      activityDone: 'Betervezett tevékenység · teljesítve',
    },
    planSays: {
      effort: {
        1: 'Plan says: regeneráló',
        2: 'Plan says: könnyű',
        3: 'Plan says: közepes',
        4: 'Plan says: küszöb',
        5: 'Plan says: kemény',
      },
      race: 'Plan says: verseny',
      tuneUp: 'Plan says: felkészülési verseny',
      strength: 'Plan says: erősítés',
      rest: 'Plan says:',
    },
    strengthTitle: STRENGTH,
    strengthLength: ({ minutes, intensity }) =>
      `${f.minutes(minutes)}, ${INTENSITIES_IN_SENTENCE[intensity]}`,
    figure: {
      time: 'Idő',
      pace: 'Tempó',
      heartRate: 'Pulzus',
      distance: 'Táv',
      effort: 'Intenzitás',
      goal: 'Célidő',
      fitnessToday: 'Mostani edzettség',
      estimatedFinish: 'Becsült idő',
    },
    activityEffort: ACTIVITY_EFFORTS,
    tuneUpTarget: ({ goal, targetTimeS }) => [
      { text: goal ? 'Célidő' : 'Becsült idő', num: false },
      ...f.raceTimeParts(targetTimeS),
    ],

    page: {
      more: 'Továbbiak',
      whereYouRun: 'Hol futsz',
      where: { outdoor: 'Szabadban', treadmill: 'Futópadon' },
      steps: 'Az edzés lépései',
      why: 'Miért ez az edzés?',
      editLog: 'Módosítás',
      viewRun: 'Futás megtekintése',
      addResult: 'Eredmény megadása',
      result: (timeS) => `Az eredményed: ${f.raceTime(timeS)}`,
      editResult: 'Módosítás',
      removeActivityNote: 'A miatta áthelyezett futások az új napjukon maradnak',
      notInPastPlan: 'Ez az edzés nincs ebben a tervben.',
      notInPlan: 'Ez az edzés nincs a mostani tervben.',
    },
    log: ({ status, skipReason, where, effort }) =>
      (status === 'skipped'
        ? ['Kihagyva', ...(skipReason ? [SKIP_REASONS_IN_SENTENCE[skipReason]] : [])]
        : [
            'Teljesítve',
            ...(where ? [WHERE[where]] : []),
            ...(effort === undefined ? [] : [`${withEnding(effort, '-s')} intenzitás`]),
          ]
      ).join(' · '),
    logRun: 'Futás naplózása',
    addSpeeds: 'Futópados sebességek megadása',
    howDidItFeel: 'Milyen volt?',
    linkRun: 'Futás összekapcsolása',
    runsOnDay: (n) => `${n} futás ezen a napon`,

    hrZone: (zone) => `${zone}. pulzuszóna`,
    times: (n) => `${n} ismétlés`,
    strengthWarmUp: 'Bemelegítés: 5 perc könnyű kardió és láblendítés.',
    strengthItem: (item, { unbroken = false } = {}) => {
      const work = `${exercise(item.exerciseId)} ${(unbroken ? f.unbroken : f).sets(item.sets, item)}`;
      return item.perSide ? `${work} oldalanként` : work;
    },
  };
}
