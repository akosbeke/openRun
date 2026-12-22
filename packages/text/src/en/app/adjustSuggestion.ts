import type {
  ActivityRecord,
  ActivitySuggestion,
  DistanceUnit,
  IsoDate,
  MissedSuggestion,
  PaceDismissal,
  Session,
  SkipSuggestion,
} from '@openrun/engine';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import { activityNoun, distanceNames } from '../names.js';
import type { Shared } from './shared.js';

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

// The cards that offer a change. title: read out by screen readers
export function suggestionText(
  f: Format,
  plural: Plural,
  { nearDayInSentence, skipReasonInSentence }: Shared,
) {
  const { sessionName } = distanceNames(f);
  return {
    activity: {
      title: 'Big activity',
      // when: the day of the activity; runDay: of the run
      summary: (
        { type, durationS }: Pick<ActivityRecord, 'type' | 'durationS'>,
        {
          when,
          comparison,
          run,
          runDay,
        }: Pick<ActivitySuggestion, 'when' | 'comparison' | 'run' | 'runDay'>,
      ): string => {
        const activity = `${f.hoursMinutes(durationS)} ${activityNoun(type)} ${nearDayInSentence[when]}`;
        const planned = `${RUNS_IN_SENTENCE[run]} ${nearDayInSentence[runDay]}`;
        switch (comparison) {
          case 'harder':
            return `Your ${activity} was harder than your ${planned}.`;
          case 'aboutAs':
            return `Your ${activity} was about as hard as your ${planned}.`;
          case 'nearly':
            return `Your ${activity} was nearly as hard as your ${planned}.`;
        }
      },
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
        if (fullWeek) return 'You’ve missed a week of runs.';
        const day = f.date(since, 'weekdayShort');
        return plural(missed, {
          one: `You’ve missed ${missed} run since ${day}.`,
          other: `You’ve missed ${missed} runs since ${day}.`,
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
        const what = `${sessionName(session, unit)} · ${skipReasonInSentence[reason]}`;
        return session.date === today
          ? `Skipped today’s ${what}`
          : `Skipped ${f.date(session.date, 'dayName')}’s ${what}`;
      },
      question: SKIP_QUESTIONS,
      action: SKIP_ACTIONS,
    },
  };
}
