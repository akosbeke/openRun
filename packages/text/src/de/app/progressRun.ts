import type { RepVerdict } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { paceTarget } from '../../repSpeeds.js';
import { splitChange, splitName } from '../../splits.js';
import type { Text } from '../../text.js';
import { RUN_GONE } from '../problems.js';
import { runName } from '../runNames.js';

const VERDICTS: Record<RepVerdict, string> = {
  inBand: 'passt',
  fast: 'schnell',
  slow: 'langsam',
};

const STAYS_IN_ACTIVITY = 'Der Lauf bleibt unter „Aktivität“.';

const TRACK_REMOVED = 'Strecke und Herzfrequenz dieses Laufs werden entfernt.';

// The page of a run
export function progressRunText(
  f: Format,
  { details, session: { figure, page } }: PlanText,
): Text['progress']['run'] {
  return {
    location: { outdoor: page.where.outdoor, indoor: 'Drinnen' },
    figure: {
      distance: figure.distance,
      time: figure.time,
      averagePace: 'Ø Pace',
      averageHr: 'Ø Puls',
      effort: 'Anstrengung',
      climb: 'Anstieg',
      descent: 'Abstieg',
    },
    effort: (effort) => f.measureParts(String(effort), '/10'),
    planned: 'Geplant',
    trackUnreadable: 'Die Details dieses Laufs ließen sich nicht lesen.',
    source: 'Quelle',
    missing: RUN_GONE,

    reps: {
      heading: 'Geplant und gelaufen',
      column: { rep: 'Wdh.', pace: figure.pace, target: 'Ziel', result: 'Ergebnis' },
      name: (n) => `${n}.`,
      target: paceTarget(f),
      verdict: VERDICTS,
    },

    splits: {
      heading: 'Zwischenzeiten',
      unit: { km: 'km', mi: 'Meile' },
      pace: figure.pace,
      hr: figure.heartRate,
      name: splitName(f),
      change: splitChange(f),
    },

    bestEfforts: {
      heading: 'Bestzeiten',
      record: 'Dein Rekord',
      indoorNote:
        'Die Distanz kommt von deiner Uhr, deshalb zählen diese Zeiten nicht als Rekorde.',
    },

    heartRate: {
      heading: figure.heartRate,
      average: 'Schnitt',
      max: 'Max.',
      chart: (over, average, max) =>
        over === 'distance'
          ? `Puls über die Distanz, im Schnitt ${f.heartRate(average)}, maximal ${f.heartRate(max)}`
          : `Puls über die Zeit, im Schnitt ${f.heartRate(average)}, maximal ${f.heartRate(max)}`,
    },

    zones: {
      heading: details.hrZones,
      short: (zone) => `Z${zone}`,
      name: details.hrZone,
      share: (percent) => `${percent} %`,
      edit: 'Zonen bearbeiten',
      setUp: 'Maximale Herzfrequenz festlegen',
    },

    link: 'Mit einem geplanten Lauf verknüpfen',
    unlink: {
      from: (planned) => `Verknüpfung lösen: ${runName(planned)}`,
      title: 'Verknüpfung dieses Laufs lösen?',
      body: (planned, ownLog) =>
        ownLog
          ? `${runName(planned)}: Die Einheit bleibt erledigt, mit deinem eigenen Eintrag. ${STAYS_IN_ACTIVITY}`
          : `${runName(planned)}: Die Einheit ist dann wieder offen. ${STAYS_IN_ACTIVITY}`,
      confirm: 'Verknüpfung lösen',
    },

    delete: {
      open: 'Lauf löschen',
      title: 'Diesen Lauf löschen?',
      body: (linked) => (linked ? `${TRACK_REMOVED} Die Einheit bleibt erledigt.` : TRACK_REMOVED),
      confirm: 'Löschen',
    },
  };
}
