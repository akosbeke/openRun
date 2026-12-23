import type { PlanText } from '../../en/app/plan.js';
import type { Text } from '../../text.js';
import { zoneRanges } from '../../zoneRanges.js';
import { capitalArticle, withEnding } from '../grammar.js';

// The page of the heart rate zones
export function zonesText({ hrZone, hrZones }: PlanText['details']): Text['settings']['zones'] {
  return {
    title: hrZones,
    unit: 'bpm',
    setByYou: 'Te adtad meg.',
    saveFailed: 'Nem sikerült menteni ezen az eszközön.',
    notSaved: 'Ezt a beállítást nem lehet menteni.',

    intro:
      'A zónákat a maximális pulzusodból számoljuk. Add meg a születési dátumodat, és a Plan Says Run megbecsüli, vagy írd be a maximális pulzusodat, ha tudod.',
    birthDate: 'Születési dátum',
    or: 'vagy',
    use: 'A Plan Says Run ez alapján osztja zónákra a futásaidat, és méri a tevékenységeid terhelését. Ez az adat ezen az eszközön marad, vagy a saját szervereden, ha csatlakozol egyhez.',
    useOnServer:
      'A Plan Says Run ez alapján osztja zónákra a futásaidat, és méri a tevékenységeid terhelését. Ez az adat a saját szervereden van.',

    maxHr: {
      label: 'Maximális pulzus',
      lower: 'Maximális pulzus csökkentése',
      raise: 'Maximális pulzus növelése',
      fromAge: (age, fromHealth) =>
        fromHealth
          ? `Az életkorod alapján (${age} év). A születési dátumod az Egészség appból származik.`
          : `Az életkorod alapján (${age} év).`,
      clear: 'Maximális pulzus törlése',
      backToAge: 'Vissza az életkor szerinti értékhez',
    },
    restHr: {
      label: 'Nyugalmi pulzus',
      lower: 'Nyugalmi pulzus csökkentése',
      raise: 'Nyugalmi pulzus növelése',
      notSet: (bpm) => `Nincs megadva, az alapérték ${bpm}.`,
      backToDefault: 'Vissza az alapértékhez',
    },

    table: 'Zónák',
    column: { zone: 'Zóna', range: 'Tartomány', upTo: 'Felső határ' },
    name: hrZone,
    limit: (zone) => `${capitalArticle(zone)} ${hrZone(zone)} felső határa`,
    ranges: zoneRanges(
      (bpm) => withEnding(bpm, '-ig'),
      (bpm) => withEnding(bpm, '-tól'),
    ),
    limitsNote:
      'A zónák a maximális pulzusodhoz igazodnak. A határokat átírhatod a sajátjaidra, de ha módosítod a maximális pulzust, visszaállnak.',
  };
}
