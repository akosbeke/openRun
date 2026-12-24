import type { DistanceUnit, IsoDate } from '@plansays/engine';
import type { ChangeText } from '../en/changes.js';
import type { Format } from '../format.js';
import { moveDayStyle } from '../moveDay.js';
import { tuneUpDistance } from '../namedDistances.js';
import { DISTANCE_TITLES } from './distances.js';
import { STRENGTH, activityNounOf, capital, inForm, runNoun } from './grammar.js';
import type { Noun } from './grammar.js';

const UNIT_WORDS: Record<DistanceUnit, string> = { km: 'Kilometern', mi: 'Meilen' };

// "Lockeren Lauf", at the start of "___ kürzen"
const object = (noun: Noun): string => capital(inForm(noun, 'none', 'accusative'));

const yourDative = (noun: Noun): string => inForm(noun, 'your', 'dative');

// The title of a change, in its preview, the plan's history and the fitness log
export function changeText(f: Format): ChangeText {
  const shortDate = (date: IsoDate) => f.date(date, 'short');
  return (note, { unit, today }) => {
    switch (note.kind) {
      case 'move': {
        const noun = note.session === 'strength' ? STRENGTH : runNoun(note.session);
        return `${object(noun)} auf ${f.date(note.toDate, moveDayStyle(note))} verschieben`;
      }
      case 'movedToRunDay':
        return `${object(runNoun(note.session))} auf den Tag verschoben, an dem du gelaufen bist`;
      case 'shorten': {
        const { target } = note;
        const length =
          'metres' in target ? f.distance(target.metres, target.unit) : f.duration(target.seconds);
        return `${object(runNoun(note.session))} auf ${length} kürzen`;
      }
      case 'easeOff': {
        const from = shortDate(note.start);
        return `Nicht ganz fit · ${note.days} Tage ab ${from}`;
      }
      case 'goAway':
        return `Unterwegs: ${f.dateRange(note.start, note.end)}${note.running === 'easy' ? ' · lockere Läufe' : ''}`;
      case 'days':
        return `Lauftage ändern: ab ${shortDate(note.from)}`;
      case 'style':
        return `Umfang und Schwierigkeit: ab ${shortDate(note.from)}`;
      case 'unit':
        return `Plan in ${UNIT_WORDS[note.unit]}: ab ${shortDate(note.from)}`;
      case 'tuneUp': {
        const race = tuneUpDistance(note.distanceM);
        const length = race ? DISTANCE_TITLES[race] : f.distance(note.distanceM, unit);
        return `Testwettkampf: ${note.name ?? length}, ${shortDate(note.date)}`;
      }
      case 'goalTime':
        return note.timeS === undefined
          ? 'Zielzeit entfernt'
          : `Zielzeit: ${f.raceTime(note.timeS)}`;
      case 'easeBackIn':
        return 'Langsam wieder einsteigen';
      case 'pacesFromTraining':
        return 'Paces anhand des Trainings aktualisieren';
      case 'addActivity':
        return `${object(activityNounOf(note.type))} hinzufügen`;
      case 'removeActivity':
        return `${object(activityNounOf(note.type))} entfernen`;
      case 'hotDay': {
        const heat = f.temperature(note.value, note.unit);
        return note.date === today
          ? `Hitze heute: ${heat}`
          : `Hitze am ${shortDate(note.date)}: ${heat}`;
      }
      case 'notHot':
        return note.date === today ? 'Heute keine Hitze' : `Keine Hitze am ${shortDate(note.date)}`;
      case 'altitude':
        return `Auf ${f.elevation(note.value, note.unit)} Höhe: ${f.dateRange(note.start, note.end)}`;
      case 'raceTime':
        return `Wettkampfzeit aktualisieren: ${f.raceDistance(note.distanceM, unit)} in ${f.raceTime(note.timeS)}`;
      case 'shortenAfter':
        return `Nach ${yourDative(activityNounOf(note.type))} kürzen`;
      case 'easeAfter':
        return `Nach ${yourDative(activityNounOf(note.type))} leichter machen`;
    }
  };
}
