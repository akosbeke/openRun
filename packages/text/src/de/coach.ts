import { coachLines } from '../coachLines.js';
import type { PlanText } from '../en/app/plan.js';
import type { Format } from '../format.js';
import type { Text } from '../text.js';
import { comparedWithRun } from './app/adjustSuggestion.js';
import { NEAR_DAYS_IN_SENTENCE } from './app/fragments.js';
import { strengthInLabel } from './app/planSession.js';
import { EFFORT_NAMES, STEP_NAMES, distanceNames } from './names.js';
import { runName } from './runNames.js';

// What an assistant shows the runner and the app has no words for
export function coachText(f: Format, { rest, session }: PlanText): Text['coach'] {
  const { runTargetChange, ...lines } = coachLines(f, {
    sessionName: distanceNames(f).sessionName,
    runName,
    tuneUpTime: ({ goal, targetTimeS }) =>
      `${goal ? 'Ziel' : 'Prognose'} ${f.raceTime(targetTimeS)}`,
    strength: strengthInLabel,
    rest: rest.title,
    effort: EFFORT_NAMES,
    hrZone: session.hrZone,
    upTo: (heartRate) => `bis ${heartRate}`,
    above: (heartRate) => `über ${heartRate}`,
    stepOf: (kind, length) => `${STEP_NAMES[kind]} ${length}`,
    onTreadmill: (speed) => `Laufband ${speed}`,
  });
  const time = (timeS: number | undefined) => (timeS === undefined ? 'keine' : f.raceTime(timeS));

  return {
    ...lines,
    targetChange: {
      run: runTargetChange,
      goalTime: (beforeS, afterS) => `Zielzeit: ${time(beforeS)} → ${time(afterS)}`,
      tuneUpTime: (before, after) =>
        `${after.goal ? 'Zielzeit' : 'Prognose'}: ${f.raceTime(before.targetTimeS)} → ${f.raceTime(after.targetTimeS)}`,
    },
    linedUpRebuilt: 'Dein vorgemerkter Plan wird passend dazu neu erstellt.',
    newFitness: (vdot) => `Dein Formwert ist danach VDOT ${f.vdot(vdot)}.`,
    undo: (label) => `Rückgängig: ${label}`,
    hiddenActivity: (suggestion) =>
      comparedWithRun(`Eine Aktivität von ${NEAR_DAYS_IN_SENTENCE[suggestion.when]}`, suggestion),
  };
}
