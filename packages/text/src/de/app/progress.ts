import type { DistanceUnit, IsoDate, VolumePeriod } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { ChangeText } from '../../en/changes.js';
import type { Format } from '../../format.js';
import { recordDistance } from '../../namedDistances.js';
import { pluralIn } from '../../plural.js';
import type { Text } from '../../text.js';
import { monthName, recordDate, volumeLabels, yearOf } from '../../volumeLabels.js';
import { DISTANCE_TITLES } from '../distances.js';
import { fitnessText, paceCheckText } from './progressFitness.js';
import { progressRunText } from './progressRun.js';

const ALL_TIME = 'Gesamt';

const PERIODS: Record<VolumePeriod, string> = {
  week: 'Woche',
  month: 'Monat',
  year: 'Jahr',
  all: ALL_TIME,
};

const BAR_UNITS: Record<DistanceUnit, string> = { km: 'Kilometer', mi: 'Meilen' };

const PER_BAR: Record<VolumePeriod, string> = {
  week: 'pro Tag',
  month: 'pro Woche',
  year: 'pro Monat',
  all: 'pro Jahr',
};

const plural = pluralIn('de');

// Activity and the pages it leads to, and the check of the plan's paces
export function progressText(f: Format, plan: PlanText, change: ChangeText): Text['progress'] {
  const { title, bar } = volumeLabels(f, ALL_TIME);

  // After the distance, so that it doesn't run into the number of a date
  const inBar = (period: VolumePeriod, start: IsoDate): string => {
    switch (period) {
      case 'week':
        return `am ${f.date(start, 'dayName')}`;
      case 'month':
        return `in der Woche ab ${f.date(start, 'short')}`;
      case 'year':
        return `im ${monthName(f, start, 'long')}`;
      case 'all':
        return `im Jahr ${yearOf(start)}`;
    }
  };

  return {
    run: progressRunText(f, plan),
    fitness: fitnessText(f, change),
    paceCheck: paceCheckText(f),

    unreadable:
      'Deine gespeicherten Läufe ließen sich nicht lesen, deshalb werden neue Läufe nicht gespeichert.',
    dropped: (n) =>
      plural(n, {
        one: `${n} gespeicherter Lauf ließ sich nicht lesen.`,
        other: `${n} gespeicherte Läufe ließen sich nicht lesen.`,
      }),
    monthTotal: (metres, date, unit) =>
      `${f.volume(metres, unit)} im ${monthName(f, date, 'long')}`,
    allTime: ALL_TIME,
    since: (date, fromHealth) =>
      fromHealth
        ? `Hier zählt jeder Lauf in Apple Health seit dem ${f.date(date, 'shortYear')}.`
        : `Hier zählt jeder Lauf seit dem ${f.date(date, 'shortYear')}.`,
    figure: {
      runs: 'Läufe',
      distance: plan.session.figure.distance,
      time: plan.session.figure.time,
    },
    noRuns: 'Noch keine Läufe.',
    recent: 'Zuletzt',
    seeAll: 'Alle Aktivitäten ansehen',

    volume: {
      heading: 'Umfang',
      period: 'Zeitraum',
      periodOption: PERIODS,
      previous: 'Vorheriger Zeitraum',
      next: 'Nächster Zeitraum',
      title,
      bar,
      label: (period, span, bars, unit) => {
        const when = period === 'all' ? 'insgesamt' : title(period, span);
        const volumes = bars.map(
          (b) => `${f.distanceNumber(b.distanceM, unit)} ${inBar(period, b.start)}`,
        );
        return `${BAR_UNITS[unit]} ${PER_BAR[period]}, ${when}: ${volumes.length > 0 ? volumes.join(', ') : 'keine Läufe'}`;
      },
    },

    records: {
      note: 'Deine schnellste Zeit über jede Distanz, auch als Teil eines längeren Laufs draußen, aus Plan Says Run oder einer anderen App.',
      treadmillNote:
        'Läufe auf dem Laufband zählen nicht: Dort wird die Distanz am Handgelenk geschätzt.',
      pending: 'Die Rekorde erscheinen, sobald alle Läufe gelesen sind.',
      distance: (metres) => DISTANCE_TITLES[recordDistance(metres)],
      noDistance: 'Noch kein Lauf, der so lang war.',
      longest: 'Längster Lauf',
      date: recordDate(f),
    },
  };
}
