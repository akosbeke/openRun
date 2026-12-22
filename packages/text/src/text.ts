import { changeText } from './en/changes.js';
import { exercise } from './en/exercises.js';
import {
  activityName,
  activityNoun,
  raceName,
  sessionName,
  sourceName,
  tuneUpName,
} from './en/names.js';
import { problemText } from './en/problems.js';
import { reasonText } from './en/reasons.js';
import { runName } from './en/runNames.js';
import { watchStep } from './en/watch.js';

// The region will decide number formats; English wording does not depend on it
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function english(region?: string) {
  return {
    activityName,
    activityNoun,
    change: changeText,
    exercise,
    problem: problemText,
    raceName,
    reason: reasonText,
    runName,
    sessionName,
    sourceName,
    tuneUpName,
    watchStep,
  };
}

export type Text = ReturnType<typeof english>;

const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
