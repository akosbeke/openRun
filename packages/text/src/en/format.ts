import type { IsoDate, Weekday } from '@plansays/engine';
import { dayOf, knownRegion, numbers, pad2 } from '../format.js';
import type { DateStyle, Format, NameLength } from '../format.js';
import { measure, measuresIn, number, word } from '../measures.js';
import type { MeasureWords } from '../measures.js';
import { DISTANCE_TITLES } from './distances.js';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DAY_NAMES: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

const WORDS: MeasureWords = {
  hour: 'h',
  minute: 'min',
  second: 's',
  duration: (hours, minutes) => [...measure(String(hours), 'h'), ...measure(pad2(minutes), 'min')],
  activityTime: (hours, minutes) => [...measure(String(hours), 'h'), ...number(pad2(minutes))],
  noFasterThan: (pace) => [...word('no faster than'), ...pace],
  upTo: (speed) => [...word('up to'), ...speed],
  about: (duration) => [...word('about'), ...duration],
  open: 'open',
  race: {
    '5k': number(DISTANCE_TITLES['5k']),
    '10k': number(DISTANCE_TITLES['10k']),
    half: word(DISTANCE_TITLES.half),
    marathon: word(DISTANCE_TITLES.marathon),
  },
};

const LETTERS: Record<NameLength, number | undefined> = { narrow: 1, short: 3, long: undefined };

const cut = (name: string, style: NameLength) => name.slice(0, LETTERS[style]);

const weekday: Format['weekday'] = (day, style) => cut(DAY_NAMES[day], style);

const month: Format['month'] = (index, style) => {
  const name = MONTHS[index];
  if (name === undefined) throw new RangeError(`Not a month: ${index}`);
  return cut(name, style);
};

// The US writes the month before the day
function dates(monthFirst: boolean): Pick<Format, 'date' | 'dateRange'> {
  const date = (iso: IsoDate, style: DateStyle): string => {
    const at = dayOf(iso);
    const [day, year] = [String(at.day), String(at.year)];
    const name = (length: NameLength) => weekday(at.weekday, length);
    const monthName = (length: NameLength) => month(at.month, length);
    const dayMonth = (length: NameLength) =>
      monthFirst ? `${monthName(length)} ${day}` : `${day} ${monthName(length)}`;
    const withYear = (text: string) => `${text}${monthFirst ? ',' : ''} ${year}`;
    const withWeekday = (length: NameLength, text: string) =>
      `${name(length)}${monthFirst ? ',' : ''} ${text}`;
    switch (style) {
      case 'day':
        return day;
      case 'short':
        return dayMonth('short');
      case 'shortYear':
        return withYear(dayMonth('short'));
      case 'dayMonth':
        return dayMonth('long');
      case 'dayMonthYear':
        return withYear(dayMonth('long'));
      case 'monthYear':
        return `${monthName('long')} ${year}`;
      case 'weekday':
        return name('short');
      case 'dayName':
        return name('long');
      case 'weekdayDay':
        return `${name('short')} ${day}`;
      case 'weekdayShort':
        return withWeekday('short', dayMonth('short'));
      case 'dayNameShort':
        return withWeekday('long', dayMonth('short'));
      case 'long':
        return withWeekday('short', withYear(dayMonth('short')));
      case 'full':
        return withWeekday('long', dayMonth('long'));
    }
  };
  // "21–23 Dec", "29 Dec–2 Jan"
  const dateRange = (start: IsoDate, end: IsoDate): string => {
    const [first, last] = [date(start, 'short'), date(end, 'short')];
    if (start === end) return first;
    if (start.slice(5, 7) !== end.slice(5, 7)) return `${first}–${last}`;
    // The same month of two years
    if (start.slice(0, 4) !== end.slice(0, 4)) {
      return `${date(start, 'shortYear')}–${date(end, 'shortYear')}`;
    }
    return monthFirst ? `${first}–${date(end, 'day')}` : `${date(start, 'day')}–${last}`;
  };
  return { date, dateRange };
}

export function englishFormat(regionCode: string | undefined): Format {
  const region = knownRegion(regionCode);
  return {
    ...measuresIn(numbers(region === undefined ? 'en-GB' : `en-${region}`), WORDS),
    ...dates(region === 'US'),
    weekday,
    month,
  };
}
