import type { DistanceUnit, ResolvedZones } from '@plansays/engine';
import type { Device, ThemeChoice } from '../../codes.js';
import type { PlanText } from './plan.js';
import { zonesText } from './settingsZones.js';

const UNITS: Record<DistanceUnit, string> = { km: 'km', mi: 'miles' };

// By the unit of the plan, not the one just chosen
const PLAN_STILL_IN: Record<DistanceUnit, string> = {
  km: 'Your plan is still in km',
  mi: 'Your plan is still in miles',
};

const ZONES_FROM: Record<ResolvedZones['maxHrFrom'], string> = {
  set: 'Set by you',
  age: 'From your age',
};

const THEMES: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' };

// The language that the device is set to
const SAME_AS: Record<Device, string> = { iPhone: 'Same as phone', browser: 'Same as browser' };

// Settings and the heart rate zones. The Watch and Health have their own files
export function settingsText({ details }: PlanText) {
  return {
    group: {
      you: 'You',
      watchAndHealth: 'Watch and Health',
      appearance: 'Appearance',
      about: 'About',
    },
    unit: { label: 'Units', option: UNITS },
    planStillIn: PLAN_STILL_IN,
    changePlanUnit: 'Change',
    zonesRow: {
      title: details.hrZones,
      from: ZONES_FROM,
      max: (bpm: number) => `Max ${bpm}`,
      notSet: 'Not set',
    },
    noServer: 'Not connected',
    theme: { label: 'Theme', option: THEMES },
    language: { label: 'Language', sameAs: SAME_AS },
    source: { title: 'Source code and licence', licence: 'MPL-2.0' },
    footer: (version: string) => `Plan Says Run ${version} · open source · no tracking`,

    zones: zonesText(details),
  };
}
