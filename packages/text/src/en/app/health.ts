import type { IsoDate, PaceSuggestion, RunNameId } from '@plansays/engine';
import type { Format } from '../../format.js';
import { runNameInSentence } from '../runNames.js';
import type { PlanText } from './plan.js';

type Notification = { title: string; body: string };

const PACES = 'New pace suggestion';

const PACE_NOTIFICATIONS: Record<PaceSuggestion['direction'], Notification> = {
  up: { title: PACES, body: 'Your recent runs suggest faster paces. Have a look.' },
  down: { title: PACES, body: 'Your recent runs suggest slower paces. Have a look.' },
};

// The way iOS names it
const HEALTH_ACCESS = 'iOS Settings › Apps › Health › Data Access & Devices › Plan Says Run';

const FILLS_IN = "Runs fill in as they're read; you can keep using Plan Says Run.";

// Apple Health: the access, past runs, and what the import of finished runs says
export function healthText(f: Format, { session }: PlanText) {
  return {
    title: 'Apple Health',
    // Shown by iOS when it asks for the access. The InfoPlist.strings of the iOS app have a copy
    purpose:
      'Plan Says Run reads your runs and other workouts, with heart rate and effort, to log them and check your paces, and your date of birth to estimate your maximum heart rate.',
    // The row in Settings and its sheet
    access: {
      asked: 'Asked',
      allow: 'Allow',
      finishedRuns:
        'Plan Says Run reads your finished runs from Apple Health to log them in your plan.',
      pastRuns: 'It also reads your past runs for Activity.',
      whereToChange: `iOS doesn't tell apps whether you allowed this. To check or change it, go to ${HEALTH_ACCESS}.`,
    },

    // The runs from before Plan Says Run, in Activity
    history: {
      ask: {
        title: 'See your past runs',
        body: 'Plan Says Run reads every run in Apple Health, from any app and as far back as it goes, to show your totals and records. Only workouts, distance and heart rate are read, and they stay on this phone or your own server. Only if you turn on the calendar, or make a calendar link on your server, do their times and distances go to a calendar too.',
        action: 'Read my runs',
      },
      reading: {
        label: 'Reading your runs',
        status: 'Reading your runs from Apple Health',
        count: (read: number, total: number) => `${read}/${total}`,
        // at: a day in the month being read, once that is known
        note: (at: IsoDate | undefined): string =>
          at === undefined ? FILLS_IN : `Now at ${f.date(at, 'monthYear')}. ${FILLS_IN}`,
      },
      noneFound: `No runs were found in Apple Health. If you didn't allow Plan Says Run to read workouts, turn it on in ${HEALTH_ACCESS}.`,
      failed: "Some past runs couldn't be read. Plan Says Run tries again next time you open it.",
    },

    // hours, minutes: the time of day it was last tried
    importFailed: (what: 'runs' | 'activities', hours: number, minutes: number): string => {
      const time = f.timeOfDay(hours, minutes);
      return what === 'runs'
        ? `Your runs couldn't be imported. The last try was at ${time}.`
        : `Your activities couldn't be imported. The last try was at ${time}.`;
    },

    // Posted by iOS after an import
    notification: {
      effort: (run: RunNameId): Notification => ({
        title: session.howDidItFeel,
        body: `Add the effort for your ${runNameInSentence(run)}.`,
      }),
      treadmill: (run: RunNameId): Notification => ({
        title: 'Log your treadmill run',
        body: `Add the speeds you ran for your ${runNameInSentence(run)}.`,
      }),
      unlogged: {
        title: "Couldn't log your run",
        body: "Plan Says Run couldn't fit it into your plan. Log it by hand.",
      },
      paces: PACE_NOTIFICATIONS,
      // The iOS app lost its record of the runs it has read
      missedRuns: {
        title: 'Check your run log',
        body: (time: string, day: string): string =>
          `Plan Says Run may have missed runs before ${time} on ${day}. Check your log.`,
      },
    },
  };
}
