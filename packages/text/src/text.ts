import { adjustText as germanAdjust } from './de/app/adjust.js';
import { dataText as germanData } from './de/app/data.js';
import { demoText as germanDemo } from './de/app/demo.js';
import { CALENDAR as GERMAN_CALENDAR } from './de/app/calendar.js';
import { GARMIN as GERMAN_GARMIN } from './de/app/garmin.js';
import { healthText as germanHealth } from './de/app/health.js';
import { planText as germanPlan } from './de/app/plan.js';
import { progressText as germanProgress } from './de/app/progress.js';
import { settingsText as germanSettings } from './de/app/settings.js';
import { setupText as germanSetup } from './de/app/setup.js';
import { sharedText as germanShared } from './de/app/shared.js';
import { SHELL as GERMAN_SHELL } from './de/app/shell.js';
import { WATCH as GERMAN_WATCH } from './de/app/watch.js';
import { WELCOME as GERMAN_WELCOME } from './de/app/welcome.js';
import { changeText as germanChange } from './de/changes.js';
import { coachText as germanCoach } from './de/coach.js';
import { exercise as germanExercise } from './de/exercises.js';
import { germanFormat } from './de/format.js';
import * as germanNames from './de/names.js';
import { problemText as germanProblem } from './de/problems.js';
import { reasonTexts as germanReasons } from './de/reasons.js';
import { runName as germanRunName } from './de/runNames.js';
import { serverPages as germanServer } from './de/server.js';
import { watchLimit as germanWatchLimit, watchStep as germanWatchStep } from './de/watch.js';
import { adjustText } from './en/app/adjust.js';
import { dataText } from './en/app/data.js';
import { demoText } from './en/app/demo.js';
import { CALENDAR } from './en/app/calendar.js';
import { garminText } from './en/app/garmin.js';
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
import { coachText } from './en/coach.js';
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
import { serverPages } from './en/server.js';
import { watchLimit, watchStep } from './en/watch.js';
import { adjustText as hungarianAdjust } from './hu/app/adjust.js';
import { dataText as hungarianData } from './hu/app/data.js';
import { demoText as hungarianDemo } from './hu/app/demo.js';
import { CALENDAR as HUNGARIAN_CALENDAR } from './hu/app/calendar.js';
import { GARMIN as HUNGARIAN_GARMIN } from './hu/app/garmin.js';
import { healthText as hungarianHealth } from './hu/app/health.js';
import { planText as hungarianPlan } from './hu/app/plan.js';
import { progressText as hungarianProgress } from './hu/app/progress.js';
import { settingsText as hungarianSettings } from './hu/app/settings.js';
import { setupText as hungarianSetup } from './hu/app/setup.js';
import { sharedText as hungarianShared } from './hu/app/shared.js';
import { SHELL as HUNGARIAN_SHELL } from './hu/app/shell.js';
import { WATCH as HUNGARIAN_WATCH } from './hu/app/watch.js';
import { WELCOME as HUNGARIAN_WELCOME } from './hu/app/welcome.js';
import { changeText as hungarianChange } from './hu/changes.js';
import { coachText as hungarianCoach } from './hu/coach.js';
import { exercise as hungarianExercise } from './hu/exercises.js';
import { hungarianFormat } from './hu/format.js';
import * as hungarianNames from './hu/names.js';
import { problemText as hungarianProblem } from './hu/problems.js';
import { reasonTexts as hungarianReasons } from './hu/reasons.js';
import { runName as hungarianRunName } from './hu/runNames.js';
import { serverPages as hungarianServer } from './hu/server.js';
import { watchLimit as hungarianWatchLimit, watchStep as hungarianWatchStep } from './hu/watch.js';
import type { Format } from './format.js';
import type { Language } from './languages.js';
import { listIn } from './list.js';
import { pluralIn } from './plural.js';

function englishWith(format: Format) {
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
    calendar: CALENDAR,
    change,
    coach: coachText(format, plan),
    data: dataText(format, plural, shared, change, problem),
    demo: demoText,
    effortName: EFFORT_NAMES,
    exercise,
    format,
    garmin: garminText(plural),
    health: healthText(format, plan),
    language: 'en' as Language,
    phaseName: PHASE_NAMES,
    plan,
    problem,
    progress: progressText(format, plural, plan, change),
    runName,
    server: serverPages(plural),
    sessionName,
    settings: settingsText(plan),
    setup,
    shared,
    shell: SHELL,
    sourceName,
    stepName: STEP_NAMES,
    tuneUpName,
    watch: WATCH,
    watchLimit,
    watchStep: watchStep(format),
    welcome: WELCOME,
  };
}

export type Text = ReturnType<typeof englishWith>;

// region: such as "DE", for the formats of numbers and dates
export const english = (region?: string): Text => englishWith(englishFormat(region));

// region: as in english
export function hungarian(region?: string): Text {
  const format = hungarianFormat(region);
  const { sessionName, tuneUpName } = hungarianNames.distanceNames(format);
  const shared = hungarianShared(format);
  const problem = hungarianProblem(format);
  const plan = hungarianPlan(format, shared, problem);
  const change = hungarianChange(format);
  return {
    ...hungarianReasons(format),
    activityName: hungarianNames.activityName,
    activityNoun: hungarianNames.activityNoun,
    adjust: hungarianAdjust(format, plan),
    calendar: HUNGARIAN_CALENDAR,
    change,
    coach: hungarianCoach(format, plan),
    data: hungarianData(format, shared, change, problem),
    demo: hungarianDemo,
    effortName: hungarianNames.EFFORT_NAMES,
    exercise: hungarianExercise,
    format,
    garmin: HUNGARIAN_GARMIN,
    health: hungarianHealth(format, plan),
    language: 'hu',
    phaseName: hungarianNames.PHASE_NAMES,
    plan,
    problem,
    progress: hungarianProgress(format, plan, change),
    runName: hungarianRunName,
    server: hungarianServer(format),
    sessionName,
    settings: hungarianSettings(plan),
    setup: hungarianSetup(format, listIn('hu'), shared),
    shared,
    shell: HUNGARIAN_SHELL,
    sourceName: hungarianNames.sourceName,
    stepName: hungarianNames.STEP_NAMES,
    tuneUpName,
    watch: HUNGARIAN_WATCH,
    watchLimit: hungarianWatchLimit,
    watchStep: hungarianWatchStep(format),
    welcome: HUNGARIAN_WELCOME,
  };
}

// region: as in english
export function german(region?: string): Text {
  const format = germanFormat(region);
  const { sessionName, tuneUpName } = germanNames.distanceNames(format);
  const shared = germanShared(format);
  const problem = germanProblem(format);
  const plan = germanPlan(format, shared, problem);
  const change = germanChange(format);
  return {
    ...germanReasons(format),
    activityName: germanNames.activityName,
    activityNoun: germanNames.activityNoun,
    adjust: germanAdjust(format, plan),
    calendar: GERMAN_CALENDAR,
    change,
    coach: germanCoach(format, plan),
    data: germanData(format, shared, change, problem),
    demo: germanDemo,
    effortName: germanNames.EFFORT_NAMES,
    exercise: germanExercise,
    format,
    garmin: GERMAN_GARMIN,
    health: germanHealth(format, plan),
    language: 'de',
    phaseName: germanNames.PHASE_NAMES,
    plan,
    problem,
    progress: germanProgress(format, plan, change),
    runName: germanRunName,
    server: germanServer(format),
    sessionName,
    settings: germanSettings(plan),
    setup: germanSetup(format, shared),
    shared,
    shell: GERMAN_SHELL,
    sourceName: germanNames.sourceName,
    stepName: germanNames.STEP_NAMES,
    tuneUpName,
    watch: GERMAN_WATCH,
    watchLimit: germanWatchLimit,
    watchStep: germanWatchStep(format),
    welcome: GERMAN_WELCOME,
  };
}

export const LANGUAGES = { en: english, hu: hungarian, de: german } satisfies Record<
  Language,
  unknown
>;

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
