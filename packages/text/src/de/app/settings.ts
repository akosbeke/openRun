import type { PlanText } from '../../en/app/plan.js';
import type { Text } from '../../text.js';
import { zonesText } from './settingsZones.js';

// Settings and the heart rate zones. The Watch and Health have their own files
export function settingsText({ details }: PlanText): Text['settings'] {
  return {
    group: {
      you: 'Über dich',
      watchAndHealth: 'Watch und Health',
      appearance: 'Darstellung',
      about: 'Info',
    },
    unit: { label: 'Maßeinheiten', option: { km: 'km', mi: 'Meilen' } },
    planStillIn: { km: 'Dein Plan ist noch in km', mi: 'Dein Plan ist noch in Meilen' },
    changePlanUnit: 'Ändern',
    zonesRow: {
      title: details.hrZones,
      from: { set: 'Von dir festgelegt', age: 'Nach deinem Alter' },
      max: (bpm) => `Max. ${bpm}`,
      notSet: 'Nicht festgelegt',
    },
    noServer: 'Nicht verbunden',
    theme: { label: 'Design', option: { system: 'System', light: 'Hell', dark: 'Dunkel' } },
    language: {
      label: 'Sprache',
      sameAs: { iPhone: 'Wie das Telefon', browser: 'Wie der Browser' },
    },
    source: { title: 'Quellcode und Lizenz', licence: 'MPL-2.0' },
    footer: (version) => `Plan Says Run ${version} · Open Source · kein Tracking`,

    zones: zonesText(details),
  };
}
