import {
  FEET_PER_METRE,
  InvalidRequestError,
  LOADED_WEEKS_BEFORE_CUTBACK,
  REALIGN_MAX_DAYS_OFF,
  metresPer,
} from '@openrun/engine';
import type {
  DistanceUnit,
  IsoDate,
  PhaseName,
  Purpose,
  Reason,
  StrengthKind,
  StrengthPlacement,
  StrengthSession,
  StyleBasis,
} from '@openrun/engine';
import type { Format } from '../format.js';
import type { List } from '../list.js';
import type { Plural } from '../plural.js';
import { warningLines, weekNumbers } from '../weekWarnings.js';
import type { WeekWarning } from '../weekWarnings.js';
import { INTENSITIES_IN_SENTENCE } from './app/fragments.js';
import { activityNoun } from './names.js';
import { runName } from './runNames.js';

const PHASE_TEXT: Record<PhaseName, string> = {
  leadIn: 'The lead-in days ease you into the plan before the first full week.',
  runWalk: 'Run/walk weeks build the habit and the tissue strength for continuous running.',
  base: 'Base weeks build aerobic volume with mostly easy running.',
  build: 'Build weeks raise volume and add harder sessions for speed and threshold.',
  peak: 'Peak weeks bring the hardest, most race-specific training.',
  taper: 'Taper weeks cut volume so you start the race fresh while keeping some intensity.',
  recovery: 'Recovery weeks let your body absorb the race with short, easy running.',
};

const PURPOSE_TEXT: Record<Purpose, string> = {
  vo2max: 'raises your aerobic ceiling (VO2max)',
  threshold: 'lifts the pace you can hold for a long time (threshold)',
  speed: 'sharpens speed and running economy',
  endurance: 'builds endurance',
  raceSpecific: 'practises the effort of your race',
  recovery: 'helps you recover while keeping you moving',
  aerobic: 'builds your aerobic base at an easy effort',
  test: 'measures your current fitness',
};

const STRENGTH_TEXT: Record<StrengthSession['type'], string> = {
  lower: 'Lower-body strength',
  upper: 'Upper-body strength',
  full: 'Full-body strength',
  core: 'Core strength',
};

const STRENGTH_IN_SENTENCE: Record<StrengthSession['type'], string> = {
  lower: 'lower-body strength',
  upper: 'upper-body strength',
  full: 'full-body strength',
  core: 'core strength',
};

const PLACEMENT_TEXT: Record<StrengthPlacement, string> = {
  withHardRun: 'goes after the hard run, so hard days stay hard and easy days stay easy',
  qualityDay: 'shares a hard-run day, the only free day for it',
  restDay: 'sits on a rest day, away from the hard runs',
  easyDay: 'sits on an easy day, away from the hard runs',
};

const STYLE_TEXT: Record<StyleBasis, string> = {
  runWalk:
    'Run/walk plans grow slowly with mostly easy effort, so this style keeps it comfortable.',
  recovery:
    'Coming back from a race, steady volume at a comfortable effort lets your body rebuild.',
  newer: 'You are newer to running, so volume stays steady and the effort comfortable.',
  injury: 'With an injury history, volume stays steady and the effort comfortable to protect you.',
  regular: 'You run most weeks, so volume grows steadily with a balanced mix of hard sessions.',
  experienced: 'You have a solid running base, so volume grows steadily with more hard sessions.',
};

// The words for a code, which in a stored plan may be one this version does not know
function wordsFor<Code extends string>(
  words: Record<Code, string>,
  code: Code,
  what: string,
): string {
  if (!Object.hasOwn(words, code)) {
    throw new InvalidRequestError('reason.params', `names an unknown strength ${what}`);
  }
  return words[code];
}

const strengthInSentence = (type: StrengthKind['type']): string =>
  wordsFor(STRENGTH_IN_SENTENCE, type, 'type');

// { type: 'lower', intensity: 'moderate' } -> "moderate lower-body strength"
const strengthLabel = ({ type, intensity }: StrengthKind): string =>
  `${wordsFor(INTENSITIES_IN_SENTENCE, intensity, 'intensity')} ${strengthInSentence(type)}`;

export function reasonTexts(f: Format, plural: Plural, list: List) {
  const dayName = (date: IsoDate) => f.date(date, 'dayName');
  // 16.1 -> "16.1 km" or "10 mi"
  const distanceText = (km: number, unit: DistanceUnit): string =>
    f.measure(f.trimmed(Math.round((km * 10000) / metresPer(unit)) / 10, 1), unit);

  const hardSessions = (n: number) =>
    plural(n, { one: `${n} hard session`, other: `${n} hard sessions` });

  // weeks: every week the warning is about, in order
  const weekWarning = (warning: WeekWarning, weeks: readonly number[]): string => {
    const named = weekNumbers(weeks, list);
    const byCount = (one: string, other: string) => plural(weeks.length, { one, other });
    switch (warning.code) {
      case 'QUALITY_REDUCED': {
        const { from, to } = warning.params;
        return byCount(
          `Week ${named}: instead of ${hardSessions(from)}, your available days allow ${to === 0 ? 'none' : to}, so no two hard days fall back to back.`,
          `Weeks ${named}: instead of ${hardSessions(from)}, your available days allow ${to === 0 ? 'none' : to}, so no two hard days fall back to back.`,
        );
      }
      case 'STRENGTH_DOWNGRADED': {
        const from = strengthLabel(warning.params.from);
        const to = strengthLabel(warning.params.to);
        return byCount(
          `Week ${named}: a ${from} session became ${to} to protect your hard runs.`,
          `Weeks ${named}: a ${from} session became ${to} to protect your hard runs.`,
        );
      }
      case 'STRENGTH_DROPPED': {
        const strength = strengthInSentence(warning.params.type);
        return byCount(
          `Week ${named}: ${strength} was left out, as no day fits it without hurting a hard run.`,
          `Weeks ${named}: ${strength} was left out, as no day fits it without hurting a hard run.`,
        );
      }
      case 'RUNS_REDUCED': {
        const { from, to } = warning.params;
        return byCount(
          `Week ${named} is too small for ${from} runs of a useful length, so it has ${to}.`,
          `Weeks ${named} are too small for ${from} runs of a useful length, so they have ${to}.`,
        );
      }
      case 'TIME_TRIAL_SKIPPED':
        return byCount(
          `Week ${named} is too small for a 5K time trial, so the plan leaves it out. Your paces stay as they are.`,
          `Weeks ${named} are too small for a 5K time trial, so the plan leaves it out. Your paces stay as they are.`,
        );
      case 'QUALITY_FIT_TO_WEEK': {
        const { from, to } = warning.params;
        const left = to === 0 ? 'none' : `${to}; the rest are easy runs`;
        return byCount(
          `Week ${named} is too small for ${hardSessions(from)}, even shortened, so it has ${left}.`,
          `Weeks ${named} are too small for ${hardSessions(from)}, even shortened, so they have ${left}.`,
        );
      }
    }
  };

  const reason = (reason: Reason, unit: DistanceUnit): string => {
    switch (reason.code) {
      case 'PHASE_PURPOSE':
        return PHASE_TEXT[reason.params.phase];
      case 'SESSION_PURPOSE': {
        const { nameId, purpose } = reason.params;
        return `${runName(nameId)} ${PURPOSE_TEXT[purpose]}.`;
      }
      case 'CUTBACK_WEEK':
        return `A lighter week after ${LOADED_WEEKS_BEFORE_CUTBACK} loaded weeks lets your body absorb the training.`;
      case 'TIME_TRIAL_RECALIBRATE':
        return 'A 5K time trial before the next block gives fresh fitness to update your paces.';
      case 'TIME_TRIAL_ESTIMATED_FITNESS':
        return 'Your paces are estimated from your level; an early 5K time trial measures them.';
      case 'TAPER_WEEK':
        return 'Volume drops before the race so you arrive rested.';
      case 'RACE_DAY':
        return 'Race day. Everything in the plan leads to this.';
      case 'RACE_FORECAST':
        return plural(reason.params.weeks, {
          one: `Expected gain over ${reason.params.weeks} week of training at your level. Paces stay on your current fitness.`,
          other: `Expected gain over ${reason.params.weeks} weeks of training at your level. Paces stay on your current fitness.`,
        });
      case 'LEAD_IN_WEEK':
        return 'Easy runs until the first full week of the plan starts on Monday.';
      case 'PLAN_SHORT':
        return `The plan has ${reason.params.weeks} weeks; ${reason.params.recommended} or more are recommended, so it builds less.`;
      case 'RESULT_OLD':
        return `Your result is ${reason.params.days} days old, so your paces may be off. A recent race or time trial will update them.`;
      case 'RUN_WALK_PLAN_SUGGESTED': {
        const { weeksNeeded, weeksAvailable } = reason.params;
        const needed = plural(weeksNeeded, {
          one: `${weeksNeeded} week`,
          other: `${weeksNeeded} weeks`,
        });
        const fits =
          weeksAvailable === 0
            ? 'none fit'
            : plural(weeksAvailable, {
                one: `only ${weeksAvailable} fits`,
                other: `only ${weeksAvailable} fit`,
              });
        return `Building up to continuous running takes about ${needed}, but ${fits} before the race. A run/walk plan first would suit you better.`;
      }
      case 'QUALITY_REDUCED':
      case 'STRENGTH_DOWNGRADED':
      case 'STRENGTH_DROPPED':
      case 'RUNS_REDUCED':
      case 'TIME_TRIAL_SKIPPED':
      case 'QUALITY_FIT_TO_WEEK':
        return weekWarning(reason, [reason.params.week]);
      case 'STRENGTH_PLACEMENT':
        return `${STRENGTH_TEXT[reason.params.type]} ${PLACEMENT_TEXT[reason.params.reason]}.`;
      case 'INJURY_GROWTH_REDUCED':
        return 'Weekly volume grows more slowly because of your injury history.';
      case 'VOLUME_LIMITED_BY_RUNS':
        return plural(reason.params.runsPerWeek, {
          one: `Weekly volume stops growing at what ${reason.params.runsPerWeek} run a week can hold without overlong easy runs. Adding a run day lets it grow further.`,
          other: `Weekly volume stops growing at what ${reason.params.runsPerWeek} runs a week can hold without overlong easy runs. Adding a run day lets it grow further.`,
        });
      case 'AWAY_EASY':
        return "Easy running while you're away.";
      case 'EASING':
        return "Easier while you're not feeling 100%. Run by feel; no pace targets.";
      case 'RETURN':
        return 'Building back after time off.';
      case 'TUNE_UP':
        return 'A tune-up race: a rehearsal and a fitness check.';
      case 'TUNE_UP_BEFORE':
        return 'Easy before your tune-up race.';
      case 'TUNE_UP_AFTER':
        return 'Recovering from your tune-up race.';
      case 'SHORTENED':
        return reason.params.easy
          ? "Shorter than planned, at your request. Too short for its main set, so it's an easy run."
          : 'Shorter than planned, at your request.';
      case 'EASED_FOR_ACTIVITY':
        return 'Made easy after a big activity, at your request.';
      case 'MOVED_FOR_ACTIVITY': {
        const { type, date } = reason.params;
        return `Moved so it doesn't stack with your ${activityNoun(type)} on ${dayName(date)}.`;
      }
      case 'SHORTENED_FOR_ACTIVITY': {
        const { type, date } = reason.params;
        return `Shorter than planned, so it doesn't stack with your ${activityNoun(type)} on ${dayName(date)}.`;
      }
      case 'ACTIVITY_CLASH_KEPT': {
        const { type, date } = reason.params;
        return `Your ${activityNoun(type)} on ${dayName(date)} is close to this hard run, and no move or shortening fits. Take one of them easy.`;
      }
      case 'ACTIVITY_NEAR_RACE': {
        const { type, date } = reason.params;
        return `Your ${activityNoun(type)} on ${dayName(date)} is close to a race. Keep it easy.`;
      }
      case 'PLANNED_ACTIVITY':
        return `A planned ${activityNoun(reason.params.type)}. It doesn't count toward your running volume.`;
      case 'START_VOLUME_RAISED': {
        const { fromKm, toKm, stated } = reason.params;
        const given = distanceText(fromKm, unit);
        const from = stated
          ? `the ${given} you gave`
          : `the ${given} a week your level usually starts from`;
        return `The plan starts at about ${distanceText(toKm, unit)} a week instead of ${from}, the least your weekly runs need at a useful easy length.`;
      }
      case 'RUN_WALK_WEEK':
        return `Run/walk week ${reason.params.row}: the running share grows a little each week.`;
      case 'STYLE_RECOMMENDED':
        return STYLE_TEXT[reason.params.basis];
      case 'MOVED_HARD_ADJACENT':
        return `Hard sessions on ${dayName(reason.params.first)} and ${dayName(reason.params.second)} are now back to back.`;
      case 'MOVED_STRENGTH_AFTER_LONG':
        return `Leg day on ${dayName(reason.params.date)} is now the day after your long run.`;
      case 'MOVED_STRENGTH_BEFORE_HARD':
        return `Leg day on ${dayName(reason.params.date)} is now the day before a hard session.`;
      case 'MOVED_RUN_UNAVAILABLE':
        return `${dayName(reason.params.date)} is a day you said you can't run.`;
      case 'REALIGN_LATE': {
        const { daysOff, goal } = reason.params;
        const advice = goal ? 'Consider a slower goal time.' : 'Expect a slower race than planned.';
        return daysOff > REALIGN_MAX_DAYS_OFF
          ? `After this long off, the plan may need rethinking. ${advice}`
          : `This leaves little time before race day. ${advice}`;
      }
      case 'HOT_DAY': {
        const { celsius, pct, paces } = reason.params;
        const heat =
          unit === 'mi'
            ? f.temperature(Math.round((celsius * 9) / 5 + 32), 'F')
            : f.temperature(celsius, 'C');
        return paces
          ? `Paces eased by ${f.trimmed(pct, 1)}% for ${heat} heat.`
          : `Too hot for pace targets at ${heat}: run by effort and heart rate.`;
      }
      case 'ALTITUDE': {
        const { metres, pct, paces, reps } = reason.params;
        const height =
          unit === 'mi' ? f.elevation(metres * FEET_PER_METRE, 'ft') : f.elevation(metres, 'm');
        return paces
          ? `Paces eased by ${f.trimmed(pct, 1)}% for ${height} altitude.${reps ? ' Short fast reps keep their speed.' : ''}`
          : `At ${height} pace targets stop being useful: run by effort and heart rate.`;
      }
      default:
        // A code without a sentence does not compile. A reason read back from a stored plan may still
        // carry one this engine does not know
        reason satisfies never;
        throw new InvalidRequestError('reason.code', 'is not a known reason code');
    }
  };

  const warnings = (reasons: readonly Reason[], unit: DistanceUnit): string[] =>
    warningLines(reasons, (r) => reason(r, unit), weekWarning);

  return { reason, warnings };
}
