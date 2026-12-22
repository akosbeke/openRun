import type { DistanceUnit, IsoDate, VolumePeriod } from '@openrun/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { ChangeText } from '../../en/changes.js';
import type { Format } from '../../format.js';
import { recordDistance } from '../../namedDistances.js';
import type { Text } from '../../text.js';
import { monthName, volumeLabels, yearOf } from '../../volumeLabels.js';
import { DISTANCE_TITLES } from '../distances.js';
import { onDay, withEnding } from '../grammar.js';
import { ALL_ACTIVITIES } from './fragments.js';
import { fitnessText, paceCheckText } from './progressFitness.js';
import { progressRunText } from './progressRun.js';

const ALL_TIME = 'Összesen';

const PERIODS: Record<VolumePeriod, string> = {
  week: 'Hét',
  month: 'Hónap',
  year: 'Év',
  all: 'Mind',
};

const BAR_UNITS: Record<DistanceUnit, string> = { km: 'Kilométer', mi: 'Mérföld' };

const PER_BAR: Record<VolumePeriod, string> = {
  week: 'naponta',
  month: 'hetente',
  year: 'havonta',
  all: 'évente',
};

// Activity and the pages it leads to, and the check of the plan's paces
export function progressText(f: Format, plan: PlanText, change: ChangeText): Text['progress'] {
  const { title, bar } = volumeLabels(f, ALL_TIME);

  const spokenBar = (period: VolumePeriod, start: IsoDate): string => {
    switch (period) {
      case 'week':
        return f.date(start, 'dayName');
      case 'month':
        return `${onDay(f.date(start, 'short'))} kezdődő hét`;
      case 'year':
        return monthName(f, start, 'long');
      case 'all':
        return yearOf(start);
    }
  };

  return {
    run: progressRunText(f, plan),
    fitness: fitnessText(f, change),
    paceCheck: paceCheckText(f),

    unreadable: 'A mentett futásaidat nem sikerült beolvasni, ezért az új futásokat sem mentjük.',
    dropped: (n) => `${n} mentett futást nem sikerült beolvasni.`,
    // "52,5 km decemberben"
    monthTotal: (metres, date, unit) =>
      `${f.volume(metres, unit)} ${withEnding(monthName(f, date, 'long'), '-ban')}`,
    allTime: ALL_TIME,
    since: (date, fromHealth) => {
      const from = withEnding(f.date(date, 'shortYear'), '-tól');
      return fromHealth
        ? `Az Egészség app összes futása beleszámít ${from}.`
        : `Az összes futásod beleszámít ${from}.`;
    },
    figure: {
      runs: 'Futások',
      distance: plan.session.figure.distance,
      time: plan.session.figure.time,
    },
    noRuns: 'Még nincs futásod.',
    recent: 'Legutóbbiak',
    seeAll: ALL_ACTIVITIES,

    volume: {
      heading: 'Lefutott táv',
      period: 'Időszak',
      periodOption: PERIODS,
      previous: 'Előző időszak',
      next: 'Következő időszak',
      title,
      bar,
      label: (period, span, bars, unit) => {
        const when = period === 'all' ? 'összesen' : title(period, span);
        const volumes = bars.map(
          (b) => `${spokenBar(period, b.start)} ${f.distanceNumber(b.distanceM, unit)}`,
        );
        return `${BAR_UNITS[unit]} ${PER_BAR[period]}, ${when}: ${volumes.length > 0 ? volumes.join(', ') : 'nincs futás'}`;
      },
    },

    records: {
      note: 'A leggyorsabb időd az egyes távokon, bármelyik szabadtéri futásodon belül, akár az openRun, akár más app rögzítette.',
      treadmillNote:
        'A futópados futások nem számítanak: ott a csuklód mozgásából becsüli a távot az óra.',
      pending: 'A rekordok akkor jelennek meg, ha már minden futást beolvastunk.',
      distance: (metres) => DISTANCE_TITLES[recordDistance(metres)],
      noDistance: 'Ilyen hosszú futásod még nincs.',
      longest: 'Leghosszabb futás',
      date: (date, today) => f.date(date, yearOf(date) === yearOf(today) ? 'short' : 'shortYear'),
    },
  };
}
