import type { PlanText } from '../../en/app/plan.js';
import type { Text } from '../../text.js';
import { zonesText } from './settingsZones.js';

// Settings and the heart rate zones. The Watch and Health have their own files
export function settingsText({ details }: PlanText): Text['settings'] {
  return {
    group: {
      you: 'Rólad',
      watchAndHealth: 'Apple Watch és Egészség',
      appearance: 'Megjelenés',
      about: 'Névjegy',
    },
    unit: { label: 'Mértékegység', option: { km: 'km', mi: 'mérföld' } },
    planStillIn: {
      km: 'A terved még kilométerben van',
      mi: 'A terved még mérföldben van',
    },
    changePlanUnit: 'Módosítás',
    zonesRow: {
      title: details.hrZones,
      from: { set: 'Te adtad meg', age: 'Az életkorod alapján' },
      max: (bpm) => `Max. ${bpm}`,
      notSet: 'Nincs megadva',
    },
    noServer: 'Nincs csatlakoztatva',
    theme: { label: 'Téma', option: { system: 'Auto', light: 'Világos', dark: 'Sötét' } },
    language: {
      label: 'Nyelv',
      sameAs: { iPhone: 'Mint a telefonon', browser: 'Mint a böngészőben' },
    },
    source: { title: 'Forráskód és licenc', licence: 'MPL-2.0' },
    footer: (version) => `Plan Says Run ${version} · nyílt forráskódú · nyomkövetés nélkül`,

    zones: zonesText(details),
  };
}
