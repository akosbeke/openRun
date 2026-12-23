import type { ActivitySuggestion, TuneUpSession } from '@plansays/engine';
import { coachLines } from '../coachLines.js';
import type { Format } from '../format.js';
import { comparedWithRun } from './app/adjustSuggestion.js';
import { NEAR_DAYS_IN_SENTENCE } from './app/fragments.js';
import type { PlanText } from './app/plan.js';
import { strengthInLabel } from './app/planSession.js';
import { EFFORT_NAMES, STEP_NAMES, distanceNames } from './names.js';
import { runName } from './runNames.js';

type TuneUpTime = Pick<TuneUpSession, 'targetTimeS' | 'goal'>;

// What an assistant shows the runner and the app has no words for. A name the runner typed comes
// quoted, in the session or the label
export function coachText(f: Format, { rest, session }: PlanText) {
  const { runTargetChange, ...lines } = coachLines(f, {
    sessionName: distanceNames(f).sessionName,
    runName,
    tuneUpTime: ({ goal, targetTimeS }) =>
      goal ? `goal ${f.raceTime(targetTimeS)}` : `predicted ${f.raceTime(targetTimeS)}`,
    strength: strengthInLabel,
    rest: rest.title,
    effort: EFFORT_NAMES,
    hrZone: session.hrZone,
    upTo: (heartRate) => `up to ${heartRate}`,
    above: (heartRate) => `above ${heartRate}`,
    stepOf: (kind, length) => `${STEP_NAMES[kind]} ${length}`,
    onTreadmill: (speed) => `treadmill ${speed}`,
  });
  const time = (timeS: number | undefined) => (timeS === undefined ? 'none' : f.raceTime(timeS));

  return {
    ...lines,
    // What a session is run to, before a change and after it. The caller leaves out one that reads
    // the same
    targetChange: {
      run: runTargetChange,
      // undefined: the race has no goal time
      goalTime: (beforeS: number | undefined, afterS: number | undefined): string =>
        `Goal time: ${time(beforeS)} → ${time(afterS)}`,
      // The runner's goal for a tune-up race, or the predicted time
      tuneUpTime: (before: TuneUpTime, after: TuneUpTime) =>
        `Target time: ${f.raceTime(before.targetTimeS)} → ${f.raceTime(after.targetTimeS)}`,
    },
    linedUpRebuilt: 'Your lined-up plan is rebuilt to follow.',
    newFitness: (vdot: number) => `Your fitness value becomes VDOT ${f.vdot(vdot)}.`,
    // label: of the change, quoted
    undo: (label: string) => `Undo: ${label}`,
    // For an assistant that may not see activities. text.adjust.suggestion.activity: with its name
    hiddenActivity: (
      suggestion: Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>,
    ): string =>
      comparedWithRun(`A recent activity ${NEAR_DAYS_IN_SENTENCE[suggestion.when]}`, suggestion),
  };
}
