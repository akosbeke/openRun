import { sameWeek } from '@plansays/engine';
import type { ActivityType, DistanceUnit, IsoDate } from '@plansays/engine';
import type { ChangeText } from '../en/changes.js';
import type { Format } from '../format.js';
import { article, onDay, withEnding } from './grammar.js';
import { ACTIVITY_NAMES, activityNoun, distanceNames } from './names.js';
import { runName } from './runNames.js';

const UNIT_WORDS: Record<DistanceUnit, string> = { km: 'kilométerben', mi: 'mérföldben' };

// An activity at the start of "___ hozzáadása"
const ACTIVITY_TITLES: Record<ActivityType, string> = {
  ...ACTIVITY_NAMES,
  elliptical: 'Ellipszistréneres edzés',
  snowboard: 'Snowboardozás',
  hiit: 'HIIT-edzés',
  other: 'Tevékenység',
};

// "a túra után", "az úszás után"
function afterActivity(type: ActivityType | undefined): string {
  const noun = activityNoun(type);
  return `${article(noun)} ${noun} után`;
}

// The title of a change, in its preview, the plan's history and the fitness log
export function changeText(f: Format): ChangeText {
  const { tuneUpLength } = distanceNames(f);
  const shortDate = (date: IsoDate) => f.date(date, 'short');
  const from = (date: IsoDate) => withEnding(shortDate(date), '-tól');
  return (note, { unit, today }) => {
    switch (note.kind) {
      case 'move': {
        const name = note.session === 'strength' ? 'Erősítés' : runName(note.session);
        const day = withEnding(f.date(note.toDate, 'dayName'), '-ra');
        // A date with its weekday takes no ending, so each gets its own
        const to = sameWeek(note.fromDate, note.toDate)
          ? day
          : `${withEnding(shortDate(note.toDate), '-ra')}, ${day}`;
        return `Áthelyezés ${to}: ${name}`;
      }
      case 'movedToRunDay':
        return `Áthelyezve a futás napjára: ${runName(note.session)}`;
      case 'shorten': {
        const { target } = note;
        const length =
          'metres' in target ? f.distance(target.metres, target.unit) : f.duration(target.seconds);
        return `Rövidítés ${withEnding(length, '-ra')}: ${runName(note.session)}`;
      }
      case 'easeOff':
        return `Nem vagyok 100%-os · ${note.days} nap ${from(note.start)}`;
      case 'goAway':
        return `Távollét: ${f.dateRange(note.start, note.end)}${note.running === 'easy' ? ' · könnyű futások' : ''}`;
      case 'days':
        return `Új futónapok ${from(note.from)}`;
      case 'style':
        return `Új heti táv és nehézség ${from(note.from)}`;
      case 'unit':
        return `Terv ${UNIT_WORDS[note.unit]} ${from(note.from)}`;
      case 'tuneUp':
        return `Felkészülési verseny: ${note.name ?? tuneUpLength(note.distanceM, unit)}, ${shortDate(note.date)}`;
      case 'goalTime':
        return note.timeS === undefined ? 'Célidő törölve' : `Célidő: ${f.raceTime(note.timeS)}`;
      case 'easeBackIn':
        return 'Fokozatos visszatérés';
      case 'pacesFromTraining':
        return 'Tempók frissítése az edzések alapján';
      case 'addActivity':
        return `${ACTIVITY_TITLES[note.type]} hozzáadása`;
      case 'removeActivity':
        return `${ACTIVITY_TITLES[note.type]} törlése`;
      case 'hotDay': {
        const day = note.date === today ? 'ma' : onDay(shortDate(note.date));
        return `Meleg nap ${day}: ${f.temperature(note.value, note.unit)}`;
      }
      case 'notHot':
        return note.date === today
          ? 'Ma nincs meleg'
          : `Nincs meleg ${onDay(shortDate(note.date))}`;
      case 'altitude':
        return `Magaslati tartózkodás: ${f.elevation(note.value, note.unit)}, ${f.dateRange(note.start, note.end)}`;
      case 'raceTime':
        return `Versenyidő frissítése: ${f.raceDistance(note.distanceM, unit)}, ${f.raceTime(note.timeS)}`;
      case 'shortenAfter':
        return `Rövidítés ${afterActivity(note.type)}`;
      case 'easeAfter':
        return `Könnyítés ${afterActivity(note.type)}`;
    }
  };
}
