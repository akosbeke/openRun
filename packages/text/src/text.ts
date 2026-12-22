import { changeText } from './en/changes.js';
import { exercise } from './en/exercises.js';
import { englishFormat } from './en/format.js';
import { activityName, activityNoun, distanceNames, sourceName } from './en/names.js';
import { problemText } from './en/problems.js';
import { reasonText } from './en/reasons.js';
import { runName } from './en/runNames.js';
import { watchStep } from './en/watch.js';

// region: such as "DE", for the formats of numbers and dates
export function english(region?: string) {
  const format = englishFormat(region);
  return {
    ...distanceNames(format),
    activityName,
    activityNoun,
    change: changeText(format),
    distanceHint: `Write the distance as 5 or ${format.trimmed(7.5, 1)}.`,
    exercise,
    format,
    problem: problemText(format),
    reason: reasonText(format),
    runName,
    sourceName,
    watchStep: watchStep(format),
  };
}

export type Text = ReturnType<typeof english>;

const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
