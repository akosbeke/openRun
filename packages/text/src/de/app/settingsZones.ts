import type { PlanText } from '../../en/app/plan.js';
import type { Text } from '../../text.js';
import { zoneRanges } from '../../zoneRanges.js';

// The page of the heart rate zones
export function zonesText({ hrZone, hrZones }: PlanText['details']): Text['settings']['zones'] {
  return {
    title: hrZones,
    unit: 'bpm',
    setByYou: 'Von dir festgelegt.',
    saveFailed: 'Das Speichern auf diesem Gerät hat nicht geklappt.',
    notSaved: 'Diese Einstellung lässt sich nicht speichern.',

    intro:
      'Die Zonen richten sich nach deiner maximalen Herzfrequenz. Gib dein Geburtsdatum ein, dann schätzt Plan Says Run sie. Oder gib deinen Maximalwert ein, wenn du ihn kennst.',
    birthDate: 'Geburtsdatum',
    or: 'oder',
    use: 'Plan Says Run teilt damit deine Läufe in Zonen ein und misst, wie anstrengend deine Aktivitäten waren. Die Angabe bleibt auf diesem Gerät oder auf deinem eigenen Server, wenn du einen verbindest.',
    useOnServer:
      'Plan Says Run teilt damit deine Läufe in Zonen ein und misst, wie anstrengend deine Aktivitäten waren. Die Angabe liegt auf deinem eigenen Server.',

    maxHr: {
      label: 'Maximale Herzfrequenz',
      lower: 'Maximale Herzfrequenz senken',
      raise: 'Maximale Herzfrequenz erhöhen',
      fromAge: (age, fromHealth) =>
        fromHealth
          ? `Nach deinem Alter (${age}), mit dem Geburtsdatum aus Health.`
          : `Nach deinem Alter (${age}).`,
      clear: 'Maximale Herzfrequenz entfernen',
      backToAge: 'Zurück zum Wert nach deinem Alter',
    },
    restHr: {
      label: 'Ruhepuls',
      lower: 'Ruhepuls senken',
      raise: 'Ruhepuls erhöhen',
      notSet: (bpm) => `Nicht festgelegt, deshalb gilt ${bpm}.`,
      backToDefault: 'Zurück zum Standardwert',
    },

    table: 'Zonen',
    column: { zone: 'Zone', range: 'Bereich', upTo: 'Bis' },
    name: hrZone,
    limit: (zone) => `${hrZone(zone)} bis`,
    ranges: zoneRanges(
      (bpm) => `bis ${bpm}`,
      (bpm) => `ab ${bpm}`,
    ),
    limitsNote:
      'Die Zonen richten sich nach deiner maximalen Herzfrequenz. Du kannst die Grenzen an deine eigenen anpassen. Wenn du die maximale Herzfrequenz änderst, werden sie zurückgesetzt.',
  };
}
