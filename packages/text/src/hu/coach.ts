import { coachLines } from '../coachLines.js';
import type { PlanText } from '../en/app/plan.js';
import type { Format } from '../format.js';
import type { Text } from '../text.js';
import { comparedWithRun } from './app/adjustSuggestion.js';
import { strengthInLabel } from './app/planSession.js';
import { EFFORT_NAMES, STEP_NAMES, distanceNames } from './names.js';
import { runName } from './runNames.js';

// What an assistant shows the runner and the app has no words for
export function coachText(f: Format, { rest, session }: PlanText): Text['coach'] {
  const { runTargetChange, ...lines } = coachLines(f, {
    sessionName: distanceNames(f).sessionName,
    runName,
    tuneUpTime: ({ goal, targetTimeS }) =>
      `${goal ? 'célidő' : 'becsült idő'}: ${f.raceTime(targetTimeS)}`,
    strength: strengthInLabel,
    rest: rest.title,
    effort: EFFORT_NAMES,
    hrZone: session.hrZone,
    upTo: (heartRate) => `legfeljebb ${heartRate}`,
    above: (heartRate) => `${heartRate} fölött`,
    stepOf: (kind, length) => `${STEP_NAMES[kind]}: ${length}`,
    onTreadmill: (speed) => `futópadon ${speed}`,
  });
  const time = (timeS: number | undefined) => (timeS === undefined ? 'nincs' : f.raceTime(timeS));

  return {
    ...lines,
    targetChange: {
      run: runTargetChange,
      goalTime: (beforeS, afterS) => `Célidő: ${time(beforeS)} → ${time(afterS)}`,
      tuneUpTime: (before, after) =>
        `${after.goal ? 'Célidő' : 'Becsült idő'}: ${f.raceTime(before.targetTimeS)} → ${f.raceTime(after.targetTimeS)}`,
    },
    linedUpRebuilt: 'A már beállított következő tervedet is ehhez igazítjuk.',
    newFitness: (vdot) => `Az edzettséged új értéke: VDOT ${f.vdot(vdot)}.`,
    undo: (label) => `Visszavonás: ${label}`,
    hiddenActivity: (suggestion) => comparedWithRun('tevékenység', suggestion),
  };
}
