import { zoneRanges } from '../../zoneRanges.js';
import type { PlanText } from './plan.js';

const SET_BY_YOU = 'Set by you.';

// The page of the heart rate zones
export function zonesText({ hrZone, hrZones }: PlanText['details']) {
  return {
    title: hrZones,
    unit: 'bpm',
    setByYou: SET_BY_YOU,
    saveFailed: "Couldn't save on this device.",
    // For an error without a problem to name. The sentence of text.problem speaks of the plan
    notSaved: "This setting can't be saved.",

    // The fields, as long as no max heart rate is known
    intro:
      'Zones come from your max heart rate. Give your birth date and Plan Says Run estimates it, or enter the max you know.',
    birthDate: 'Birth date',
    or: 'or',
    use: 'Plan Says Run uses it to split your runs into zones and to measure your activities. It stays on this device, or on your own server if you connect one.',
    // In the web view of a server
    useOnServer:
      'Plan Says Run uses it to split your runs into zones and to measure your activities. It is kept on your own server.',

    maxHr: {
      label: 'Max heart rate',
      lower: 'Lower max heart rate',
      raise: 'Raise max heart rate',
      // fromHealth: Health gave the birth date, not the runner
      fromAge: (age: number, fromHealth: boolean): string =>
        fromHealth ? `From your age (${age}), birth date from Health.` : `From your age (${age}).`,
      clear: 'Clear your max heart rate',
      backToAge: 'Back to the default from your age',
    },
    restHr: {
      label: 'Resting heart rate',
      lower: 'Lower resting heart rate',
      raise: 'Raise resting heart rate',
      notSet: (bpm: number) => `Not set, so ${bpm} is used.`,
      backToDefault: 'Back to the default',
    },

    table: 'Zones',
    column: { zone: 'Zone', range: 'Range', upTo: 'Up to' },
    name: hrZone,
    // For screen readers: the field with the zone's highest heart rate
    limit: (zone: number) => `Zone ${zone} up to`,
    // The lowest zone first
    ranges: zoneRanges(
      (bpm) => `up to ${bpm}`,
      (bpm) => `${bpm} and up`,
    ),
    limitsNote:
      'Zones follow your max heart rate. Change a limit to fit your own; changing max heart rate sets them back.',
  };
}
