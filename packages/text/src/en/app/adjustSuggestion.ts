import type {
  ActivityRecord,
  ActivitySuggestion,
  DistanceUnit,
  IsoDate,
  MissedSuggestion,
  PaceDismissal,
  Session,
  SkipSuggestion,
} from '@plansays/engine';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { activityNoun, distanceNames } from '../names.js';
import { NEAR_DAYS_IN_SENTENCE, SKIP_REASONS_IN_SENTENCE } from './fragments.js';

const RUNS_IN_SENTENCE: Record<ActivitySuggestion['run'], string> = {
  long: 'long run',
  quality: 'workout',
};

const SKIP_QUESTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Take a few days off?',
  easing: 'Ease off for a few days?',
};

const SKIP_ACTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Take days off',
  easing: 'Ease off',
};

// activity: "Your 3 h hike yesterday"
export function comparedWithRun(
  activity: string,
  { comparison, run, runDay }: Pick<ActivitySuggestion, 'comparison' | 'run' | 'runDay'>,
): string {
  const planned = `${RUNS_IN_SENTENCE[run]} ${NEAR_DAYS_IN_SENTENCE[runDay]}`;
  switch (comparison) {
    case 'harder':
      return `${activity} was harder than your ${planned}.`;
    case 'aboutAs':
      return `${activity} was about as hard as your ${planned}.`;
    case 'nearly':
      return `${activity} was nearly as hard as your ${planned}.`;
  }
}

// The cards that offer a change. title: read out by screen readers
export function suggestionText(f: Format, plural: Plural) {
  const { sessionInSentence } = distanceNames(f);
  return {
    activity: {
      title: 'Big activity',
      // when: the day of the activity; runDay: of the run
      summary: (
        { type, durationS }: Pick<ActivityRecord, 'type' | 'durationS'>,
        suggestion: Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>,
      ): string =>
        comparedWithRun(
          `Your ${f.hoursMinutes(durationS)} ${activityNoun(type)} ${NEAR_DAYS_IN_SENTENCE[suggestion.when]}`,
          suggestion,
        ),
      question: 'Go easier on it?',
      shorten: 'Shorten it',
      ease: 'Make it easy',
    },

    missed: {
      title: 'Missed runs',
      summary: ({
        missed,
        since,
        fullWeek,
      }: Pick<MissedSuggestion, 'missed' | 'since' | 'fullWeek'>): string => {
        if (fullWeek) return "You've missed a week of runs.";
        const day = f.date(since, 'weekdayShort');
        return plural(missed, {
          one: `You've missed ${missed} run since ${day}.`,
          other: `You've missed ${missed} runs since ${day}.`,
        });
      },
      question: 'Ease back in?',
      ease: 'Ease back in',
      ranThem: 'I ran them',
    },

    pace: {
      title: 'Pace suggestion',
      // direction: where the fitness goes
      summary: (direction: PaceDismissal['direction'], vdot: number): string =>
        direction === 'up'
          ? `Your last sessions look easier than planned. Update paces to VDOT ${f.vdot(vdot)}?`
          : `Your last sessions look harder than planned. Update paces to VDOT ${f.vdot(vdot)}?`,
      review: 'Review',
      why: 'Why',
    },

    skip: {
      title: 'Skipped run',
      summary: (
        session: Session,
        reason: SkipSuggestion['reason'],
        today: IsoDate,
        unit: DistanceUnit,
      ): string => {
        const what = `${sessionInSentence(session, unit)} because you were ${SKIP_REASONS_IN_SENTENCE[reason]}`;
        return session.date === today
          ? `You skipped today's ${what}.`
          : `You skipped ${f.date(session.date, 'dayName')}'s ${what}.`;
      },
      question: SKIP_QUESTIONS,
      action: SKIP_ACTIONS,
    },
  };
}
