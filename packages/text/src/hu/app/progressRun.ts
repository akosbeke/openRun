import type { RepVerdict } from '@plansays/engine';
import type { PlanText } from '../../en/app/plan.js';
import type { Format } from '../../format.js';
import { paceTarget } from '../../repSpeeds.js';
import { splitChange, splitName } from '../../splits.js';
import type { Text } from '../../text.js';
import { RUN_GONE } from '../problems.js';
import { runName } from '../runNames.js';
import { ACTIVITY_TAB } from './fragments.js';

const VERDICTS: Record<RepVerdict, string> = {
  inBand: 'rendben',
  fast: 'gyors',
  slow: 'lassú',
};

// The page of a run
export function progressRunText(
  f: Format,
  { details, session: { figure, page } }: PlanText,
): Text['progress']['run'] {
  const staysInActivity = `A futás megmarad ${ACTIVITY_TAB.in}.`;

  return {
    location: { outdoor: page.where.outdoor, indoor: 'Beltéren' },
    figure: {
      distance: figure.distance,
      time: figure.time,
      averagePace: 'Átlagtempó',
      averageHr: 'Átlagpulzus',
      effort: figure.effort,
      climb: 'Szintemelkedés',
      descent: 'Szintcsökkenés',
    },
    effort: (effort) => f.measureParts(String(effort), '/10'),
    planned: 'Tervezett',
    trackUnreadable: 'A futás részletes adatait nem sikerült beolvasni.',
    source: 'Forrás',
    missing: RUN_GONE,

    reps: {
      heading: 'Terv és valóság',
      column: { rep: 'Ismétlés', pace: figure.pace, target: 'Cél', result: 'Eredmény' },
      name: (n) => `${n}.`,
      target: paceTarget(f),
      verdict: VERDICTS,
    },

    splits: {
      heading: 'Részidők',
      unit: { km: 'Km', mi: 'Mérföld' },
      pace: figure.pace,
      hr: figure.heartRate,
      name: splitName(f),
      change: splitChange(f),
    },

    bestEfforts: {
      heading: 'Legjobb idők',
      record: 'Egyéni csúcs',
      indoorNote: 'A távot az órád becsülte, ezért ezek nem számítanak rekordnak.',
    },

    heartRate: {
      heading: figure.heartRate,
      average: 'Átlag',
      max: 'Max.',
      chart: (over, average, max) =>
        `Pulzus ${over === 'distance' ? 'a táv' : 'az idő'} függvényében, átlag ${f.heartRate(average)}, maximum ${f.heartRate(max)}`,
    },

    zones: {
      heading: details.hrZones,
      short: (zone) => `Z${zone}`,
      name: details.hrZone,
      share: (percent) => `${percent}%`,
      edit: 'Zónák módosítása',
      setUp: 'Maximális pulzus megadása',
    },

    link: 'Összekapcsolás tervezett futással',
    unlink: {
      from: (planned) => `Összekapcsolás megszüntetése: ${runName(planned)}`,
      title: 'Megszünteted az összekapcsolást?',
      body: (planned, ownLog) =>
        ownLog
          ? `${runName(planned)}: az edzés teljesítve marad a saját bejegyzéseddel. ${staysInActivity}`
          : `${runName(planned)}: az edzés újra teljesítésre vár. ${staysInActivity}`,
      confirm: 'Megszüntetés',
    },

    delete: {
      open: 'Futás törlése',
      title: 'Törlöd ezt a futást?',
      body: (linked) =>
        linked
          ? 'A részletes adatai és a pulzusadatai is törlődnek. Az edzés teljesítve marad.'
          : 'A részletes adatai és a pulzusadatai is törlődnek.',
      confirm: 'Törlés',
    },
  };
}
