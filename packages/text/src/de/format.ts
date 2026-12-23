import type { IsoDate, Weekday } from '@plansays/engine';
import { dayOf, knownRegion, numbers } from '../format.js';
import type { DateStyle, Format, NameLength } from '../format.js';
import { hoursAndMinutesIn, measure, measuresIn, word } from '../measures.js';
import type { MeasureWords } from '../measures.js';
import { DISTANCE_TITLES } from './distances.js';

type Names = Record<NameLength, string>;

// Short as Duden has them: the names of up to four letters stay whole
export const MONTHS: readonly Names[] = [
  { narrow: 'J', short: 'Jan.', long: 'Januar' },
  { narrow: 'F', short: 'Febr.', long: 'Februar' },
  { narrow: 'M', short: 'März', long: 'März' },
  { narrow: 'A', short: 'Apr.', long: 'April' },
  { narrow: 'M', short: 'Mai', long: 'Mai' },
  { narrow: 'J', short: 'Juni', long: 'Juni' },
  { narrow: 'J', short: 'Juli', long: 'Juli' },
  { narrow: 'A', short: 'Aug.', long: 'August' },
  { narrow: 'S', short: 'Sept.', long: 'September' },
  { narrow: 'O', short: 'Okt.', long: 'Oktober' },
  { narrow: 'N', short: 'Nov.', long: 'November' },
  { narrow: 'D', short: 'Dez.', long: 'Dezember' },
];

const WEEKDAY_NAMES: Record<Weekday, Names> = {
  mon: { narrow: 'M', short: 'Mo', long: 'Montag' },
  tue: { narrow: 'D', short: 'Di', long: 'Dienstag' },
  wed: { narrow: 'M', short: 'Mi', long: 'Mittwoch' },
  thu: { narrow: 'D', short: 'Do', long: 'Donnerstag' },
  fri: { narrow: 'F', short: 'Fr', long: 'Freitag' },
  sat: { narrow: 'S', short: 'Sa', long: 'Samstag' },
  sun: { narrow: 'S', short: 'So', long: 'Sonntag' },
};

// "1 h", "1 h 5 min"
const hoursAndMinutes = hoursAndMinutesIn('h', 'min');

// The symbols, not "Std." and "Min.", whose full stop would double at the end of a sentence
const WORDS: MeasureWords = {
  hour: 'h',
  minute: 'min',
  second: 's',
  duration: hoursAndMinutes,
  activityTime: hoursAndMinutes,
  noFasterThan: (pace) => [...pace, ...word('oder langsamer')],
  upTo: (speed) => [...word('höchstens'), ...speed],
  about: (duration) => [...word('ca.'), ...duration],
  open: 'offen',
  race: {
    '5k': measure('5', 'km'),
    '10k': measure('10', 'km'),
    half: word(DISTANCE_TITLES.half),
    marathon: word(DISTANCE_TITLES.marathon),
  },
};

const weekday: Format['weekday'] = (day, style) => WEEKDAY_NAMES[day][style];

const month: Format['month'] = (index, style) => {
  const names = MONTHS[index];
  if (names === undefined) throw new RangeError(`Not a month: ${index}`);
  return names[style];
};

function date(iso: IsoDate, style: DateStyle): string {
  const at = dayOf(iso);
  const name = (length: NameLength) => weekday(at.weekday, length);
  const dayMonth = (length: NameLength) => `${at.day}. ${month(at.month, length)}`;
  switch (style) {
    case 'day':
      return String(at.day);
    case 'short':
      return dayMonth('short');
    case 'shortYear':
      return `${dayMonth('short')} ${at.year}`;
    case 'dayMonth':
      return dayMonth('long');
    case 'dayMonthYear':
      return `${dayMonth('long')} ${at.year}`;
    case 'monthYear':
      return `${month(at.month, 'long')} ${at.year}`;
    case 'weekday':
      return name('short');
    case 'dayName':
      return name('long');
    case 'weekdayDay':
      return `${name('short')}, ${at.day}.`;
    case 'weekdayShort':
      return `${name('short')}, ${dayMonth('short')}`;
    case 'dayNameShort':
      return `${name('long')}, ${dayMonth('short')}`;
    case 'long':
      return `${name('long')}, ${dayMonth('long')} ${at.year}`;
    case 'full':
      return `${name('long')}, ${dayMonth('long')}`;
  }
}

// "21.–27. Dez.", "28. Dez. – 3. Jan."
function dateRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return date(start, 'short');
  if (start.slice(5, 7) !== end.slice(5, 7))
    return `${date(start, 'short')} – ${date(end, 'short')}`;
  // The same month of two years
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    return `${date(start, 'shortYear')} – ${date(end, 'shortYear')}`;
  }
  return `${date(start, 'day')}.–${date(end, 'short')}`;
}

// The region decides the separators: a point for decimals in Switzerland
export function germanFormat(regionCode?: string): Format {
  const region = knownRegion(regionCode);
  return {
    ...measuresIn(numbers(region === undefined ? 'de' : `de-${region}`), WORDS),
    date,
    dateRange,
    weekday,
    month,
  };
}
