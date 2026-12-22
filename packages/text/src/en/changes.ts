import type { ChangeNote, DistanceUnit, IsoDate } from '@openrun/engine';
import {
  dateRange,
  dayName,
  distance,
  duration,
  grouped,
  raceDistance,
  raceTime,
  shortDate,
} from './format.js';
import { activityNoun, tuneUpName } from './names.js';
import { runName } from './runNames.js';

// The reader's unit and today
export type ChangeContext = { readonly unit: DistanceUnit; readonly today: IsoDate };

const UNIT_WORDS: Record<DistanceUnit, string> = { km: 'kilometres', mi: 'miles' };

// The title of a change, in its preview, the plan's history and the fitness log
export function changeText(note: ChangeNote, { unit, today }: ChangeContext): string {
  const onDay = (date: IsoDate) => (date === today ? 'today' : `on ${shortDate(date)}`);
  switch (note.kind) {
    case 'move': {
      const name = note.session === 'strength' ? 'strength' : runName(note.session);
      return `Move ${name} to ${dayName(note.toDate)}`;
    }
    case 'movedToRunDay':
      return `Moved ${runName(note.session)} to the day you ran it`;
    case 'shorten': {
      const { target } = note;
      const length =
        'metres' in target ? distance(target.metres, target.unit) : duration(target.seconds);
      return `Shorten ${runName(note.session)} to ${length}`;
    }
    case 'easeOff':
      return `Not feeling 100% · ${note.days} days from ${shortDate(note.start)}`;
    case 'goAway':
      return `Going away ${dateRange(note.start, note.end)}${note.running === 'easy' ? ' · easy runs' : ''}`;
    case 'days':
      return `Change running days: from ${shortDate(note.from)}`;
    case 'style':
      return `Volume and difficulty: from ${shortDate(note.from)}`;
    case 'unit':
      return `Plan in ${UNIT_WORDS[note.unit]}: from ${shortDate(note.from)}`;
    case 'tuneUp':
      return `Tune-up race: ${tuneUpName(note, unit)}, ${shortDate(note.date)}`;
    case 'goalTime':
      return note.timeS === undefined ? 'Goal time cleared' : `Goal time: ${raceTime(note.timeS)}`;
    case 'easeBackIn':
      return 'Ease back in';
    case 'pacesFromTraining':
      return 'Update paces from training';
    case 'addActivity':
      return `Add ${activityNoun(note.type)}`;
    case 'removeActivity':
      return `Remove ${activityNoun(note.type)}`;
    case 'hotDay':
      return `Hot ${onDay(note.date)}: ${note.value} °${note.unit}`;
    case 'notHot':
      return `Not hot ${onDay(note.date)}`;
    case 'altitude':
      return `At ${grouped(note.value)} ${note.unit} ${dateRange(note.start, note.end)}`;
    case 'raceTime':
      return `Update race time: ${raceDistance(note.distanceM, unit)} in ${raceTime(note.timeS)}`;
    case 'shortenAfter':
      return `Shorten after your ${activityNoun(note.type)}`;
    case 'easeAfter':
      return `Ease after your ${activityNoun(note.type)}`;
  }
}
