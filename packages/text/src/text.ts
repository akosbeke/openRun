import { adjustText } from './en/app/adjust.js';
import { dataText } from './en/app/data.js';
import { planText } from './en/app/plan.js';
import { progressText } from './en/app/progress.js';
import { setupText } from './en/app/setup.js';
import { sharedText } from './en/app/shared.js';
import { changeText } from './en/changes.js';
import { exercise } from './en/exercises.js';
import { englishFormat } from './en/format.js';
import {
  EFFORT_NAMES,
  PHASE_NAMES,
  STEP_NAMES,
  activityName,
  activityNoun,
  distanceNames,
  sourceName,
} from './en/names.js';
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
  const shared = sharedText(format, plural);
  const problem = problemText(format);
  const setup = setupText(format, plural, shared);
  const plan = planText(format, plural, shared, problem, setup);
  const change = changeText(format);
  return {
    ...distanceNames(format),
    ...reasonTexts(format, plural, list),
    activityName,
    activityNoun,
    adjust: adjustText(format, plural, shared, plan),
    change,
    data: dataText(format, plural, shared, change, problem),
    effortName: EFFORT_NAMES,
    exercise,
    format,
    phaseName: PHASE_NAMES,
    plan,
    problem,
    progress: progressText(format, plural, plan, change),
    runName,
    setup,
    shared,
    sourceName,
    stepName: STEP_NAMES,
    watchStep: watchStep(format),
  };
}

export type Text = ReturnType<typeof english>;

const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
