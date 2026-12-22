import { adjustText } from './en/app/adjust.js';
import { dataText } from './en/app/data.js';
import { healthText } from './en/app/health.js';
import { planText } from './en/app/plan.js';
import { progressText } from './en/app/progress.js';
import { settingsText } from './en/app/settings.js';
import { setupText } from './en/app/setup.js';
import { sharedText } from './en/app/shared.js';
import { SHELL } from './en/app/shell.js';
import { WATCH } from './en/app/watch.js';
import { WELCOME } from './en/app/welcome.js';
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
  const { sessionName, tuneUpName } = distanceNames(format);
  const plural = pluralIn('en');
  // Not the region's: the US would add a comma before "and"
  const list = listIn('en-GB');
  const shared = sharedText(format, plural);
  const problem = problemText(format, plural);
  const setup = setupText(format, plural, list, shared);
  const plan = planText(format, plural, shared, problem);
  const change = changeText(format);
  return {
    ...reasonTexts(format, plural, list),
    activityName,
    activityNoun,
    adjust: adjustText(format, plural, plan),
    change,
    data: dataText(format, plural, shared, change, problem),
    effortName: EFFORT_NAMES,
    exercise,
    format,
    health: healthText(format, plan),
    phaseName: PHASE_NAMES,
    plan,
    problem,
    progress: progressText(format, plural, plan, change),
    runName,
    sessionName,
    settings: settingsText(plan),
    setup,
    shared,
    shell: SHELL,
    sourceName,
    stepName: STEP_NAMES,
    tuneUpName,
    watch: WATCH,
    watchStep: watchStep(format),
    welcome: WELCOME,
  };
}

export type Text = ReturnType<typeof english>;

export const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
