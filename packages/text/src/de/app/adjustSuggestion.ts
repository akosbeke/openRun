import type { ActivitySuggestion, SkipSuggestion } from '@plansays/engine';
import type { Format } from '../../format.js';
import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';
import { activityNounOf, capital, inForm, sessionNouns } from '../grammar.js';
import { NEAR_DAYS_IN_SENTENCE } from './fragments.js';

const YOUR_RUN: Record<ActivitySuggestion['run'], string> = {
  long: 'dein langer Lauf',
  quality: 'deine harte Einheit',
};

const COMPARISONS: Record<ActivitySuggestion['comparison'], string> = {
  harder: 'war anstrengender, als',
  aboutAs: 'war etwa so anstrengend, wie',
  nearly: 'war fast so anstrengend, wie',
};

const SKIPPED_BECAUSE: Record<SkipSuggestion['reason'], string> = {
  ill: 'weil du krank warst',
  injured: 'weil du verletzt warst',
  tiredOrSore: 'weil du müde warst oder Muskelkater hattest',
};

const SKIP_QUESTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Ein paar Tage freinehmen?',
  easing: 'Ein paar Tage kürzertreten?',
};

const SKIP_ACTIONS: Record<SkipSuggestion['kind'], string> = {
  away: 'Tage freinehmen',
  easing: 'Kürzertreten',
};

const plural = pluralIn('de');

// activity: "Deine Wanderung von gestern (3 h)". The run is still to come: "…, als dein langer Lauf
// heute wird"
export const comparedWithRun = (
  activity: string,
  { comparison, run, runDay }: Pick<ActivitySuggestion, 'comparison' | 'run' | 'runDay'>,
): string =>
  `${activity} ${COMPARISONS[comparison]} ${YOUR_RUN[run]} ${NEAR_DAYS_IN_SENTENCE[runDay]} wird.`;

// The cards that offer a change
export function suggestionText(f: Format): Text['adjust']['suggestion'] {
  const { sessionNoun } = sessionNouns(f);
  return {
    activity: {
      title: 'Anstrengende Aktivität',
      summary: ({ type, durationS }, suggestion) => {
        const activity = capital(inForm(activityNounOf(type), 'your', 'nominative'));
        return comparedWithRun(
          `${activity} von ${NEAR_DAYS_IN_SENTENCE[suggestion.when]} (${f.hoursMinutes(durationS)})`,
          suggestion,
        );
      },
      question: 'Soll der Lauf leichter werden?',
      shorten: 'Kürzen',
      ease: 'Leichter machen',
    },

    missed: {
      title: 'Verpasste Läufe',
      summary: ({ missed, since, fullWeek }) => {
        if (fullWeek) return 'Du hast alle Läufe einer Woche verpasst.';
        const day = f.date(since, 'dayNameShort');
        return plural(missed, {
          one: `Seit ${day}, hast du ${missed} Lauf verpasst.`,
          other: `Seit ${day}, hast du ${missed} Läufe verpasst.`,
        });
      },
      question: 'Langsam wieder einsteigen?',
      ease: 'Langsam wieder einsteigen',
      ranThem: 'Bin ich gelaufen',
    },

    pace: {
      title: 'Pace-Vorschlag',
      summary: (direction, vdot) =>
        direction === 'up'
          ? `Deine letzten Einheiten wirken leichter als geplant. Paces auf VDOT ${f.vdot(vdot)} aktualisieren?`
          : `Deine letzten Einheiten wirken anstrengender als geplant. Paces auf VDOT ${f.vdot(vdot)} aktualisieren?`,
      review: 'Ansehen',
      why: 'Warum',
    },

    skip: {
      title: 'Ausgelassener Lauf',
      summary: (session, reason, today, unit) => {
        const day = session.date === today ? 'heute' : `am ${f.date(session.date, 'dayName')}`;
        return `Du hast ${day} ${inForm(sessionNoun(session, unit), 'your', 'accusative')} ausgelassen, ${SKIPPED_BECAUSE[reason]}.`;
      },
      question: SKIP_QUESTIONS,
      action: SKIP_ACTIONS,
    },
  };
}
