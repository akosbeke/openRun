import type { ActivitySuggestion, SkipSuggestion } from '@openrun/engine';
import type { Format } from '../../format.js';
import type { Text } from '../../text.js';
import { withEnding } from '../grammar.js';
import { activityNoun, distanceNames } from '../names.js';
import { PREVIEW } from './fragments.js';

const RUNS_IN_SENTENCE: Record<ActivitySuggestion['run'], string> = {
  long: 'hosszú futás',
  quality: 'kemény edzés',
};

const ACTIVITY_DAYS: Record<ActivitySuggestion['when'], string> = {
  yesterday: 'A tegnapi',
  today: 'A mai',
};

const PLANNED_FOR: Record<ActivitySuggestion['runDay'], string> = {
  today: 'a mára tervezett',
  tomorrow: 'a holnapra tervezett',
};

const COMPARISONS: Record<ActivitySuggestion['comparison'], string> = {
  harder: 'megterhelőbb volt, mint',
  aboutAs: 'nagyjából annyira volt megterhelő, mint',
  nearly: 'majdnem annyira volt megterhelő, mint',
};

const SKIPPED_FOR: Record<SkipSuggestion['reason'], string> = {
  ill: 'Betegség miatt',
  injured: 'Sérülés miatt',
  tiredOrSore: 'Fáradtság vagy izomláz miatt',
};

const SKIP_QUESTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Kiveszel pár nap pihenőt?',
  easing: 'Visszaveszel pár napig a terhelésből?',
};

const SKIP_ACTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Pár nap pihenő',
  easing: 'Pár könnyebb nap',
};

// The cards that offer a change
export function suggestionText(f: Format): Text['adjust']['suggestion'] {
  const { sessionName } = distanceNames(f);
  return {
    activity: {
      title: 'Megterhelő tevékenység',
      // "A tegnapi 3 órás túra megterhelőbb volt, mint a mára tervezett hosszú futás."
      summary: ({ type, durationS }, { when, comparison, run, runDay }) =>
        `${ACTIVITY_DAYS[when]} ${withEnding(f.hoursMinutes(durationS), '-s')} ${activityNoun(type)} ${COMPARISONS[comparison]} ${PLANNED_FOR[runDay]} ${RUNS_IN_SENTENCE[run]}.`,
      question: 'Legyen könnyebb a futás?',
      shorten: 'Rövidítés',
      ease: 'Könnyítés',
    },

    missed: {
      title: 'Kimaradt futások',
      summary: ({ missed, since, fullWeek }) =>
        fullWeek
          ? 'Egy hétnyi futásod kimaradt.'
          : `${missed} futásod maradt ki ${f.date(since, 'short')} óta.`,
      question: 'Visszatérsz fokozatosan?',
      ease: 'Fokozatos visszatérés',
      ranThem: 'Lefutottam őket',
    },

    pace: {
      title: 'Tempójavaslat',
      summary: (direction, vdot) =>
        `Az utóbbi edzéseid a tervezettnél ${direction === 'up' ? 'könnyebbnek' : 'nehezebbnek'} tűnnek. Frissíted a tempóidat? Az új érték: VDOT ${f.vdot(vdot)}.`,
      review: PREVIEW,
      why: 'Miért?',
    },

    skip: {
      title: 'Kihagyott futás',
      // Every weekday takes a plain -i
      summary: (session, reason, today, unit) =>
        `${SKIPPED_FOR[reason]} kihagytad a ${session.date === today ? 'mai' : `${f.date(session.date, 'dayName')}i`} edzésedet: ${sessionName(session, unit)}.`,
      question: SKIP_QUESTIONS,
      action: SKIP_ACTIONS,
    },
  };
}
