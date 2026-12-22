import { sharedText } from './en/app/shared.js';
import { changeText } from './en/changes.js';
import { exercise } from './en/exercises.js';
import { englishFormat } from './en/format.js';
import { activityName, activityNoun, distanceNames, sourceName } from './en/names.js';
import { problemText } from './en/problems.js';
import { reasonTexts } from './en/reasons.js';
import { runName } from './en/runNames.js';
import { watchStep } from './en/watch.js';
import { listIn } from './list.js';
import { pluralIn } from './plural.js';

// region: such as "DE", for the formats of numbers and dates
export function english(region?: string) {
  const format = englishFormat(region);
  const plural = pluralIn('en');
  // Not the region's: the US would add a comma before "and"
  const list = listIn('en-GB');
  return {
    ...distanceNames(format),
    ...reasonTexts(format, plural, list),
    activityName,
    activityNoun,
    change: changeText(format),
    exercise,
    format,
    problem: problemText(format),
    runName,
    shared: sharedText(format, plural),
    sourceName,
    watchStep: watchStep(format),
  };
}

export type Text = ReturnType<typeof english>;

const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
