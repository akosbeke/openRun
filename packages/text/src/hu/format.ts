import type { IsoDate, Weekday } from '@plansays/engine';
import { dayOf, numbers, pad2 } from '../format.js';
import type { DateStyle, Format, NameLength, Numbers } from '../format.js';
import { hoursAndMinutesIn, measure, measuresIn, word } from '../measures.js';
import type { MeasureWords } from '../measures.js';
import { DISTANCE_TITLES } from './distances.js';

type Names = Record<NameLength, string>;

export const MONTHS: readonly Names[] = [
  { narrow: 'J', short: 'jan.', long: 'január' },
  { narrow: 'F', short: 'febr.', long: 'február' },
  { narrow: 'M', short: 'márc.', long: 'március' },
  { narrow: 'Á', short: 'ápr.', long: 'április' },
  { narrow: 'M', short: 'máj.', long: 'május' },
  { narrow: 'J', short: 'jún.', long: 'június' },
  { narrow: 'J', short: 'júl.', long: 'július' },
  { narrow: 'A', short: 'aug.', long: 'augusztus' },
  { narrow: 'Sz', short: 'szept.', long: 'szeptember' },
  { narrow: 'O', short: 'okt.', long: 'október' },
  { narrow: 'N', short: 'nov.', long: 'november' },
  { narrow: 'D', short: 'dec.', long: 'december' },
];

const WEEKDAY_NAMES: Record<Weekday, Names> = {
  mon: { narrow: 'H', short: 'h', long: 'hétfő' },
  tue: { narrow: 'K', short: 'k', long: 'kedd' },
  wed: { narrow: 'Sz', short: 'sze', long: 'szerda' },
  thu: { narrow: 'Cs', short: 'cs', long: 'csütörtök' },
  fri: { narrow: 'P', short: 'p', long: 'péntek' },
  sat: { narrow: 'Sz', short: 'szo', long: 'szombat' },
  sun: { narrow: 'V', short: 'v', long: 'vasárnap' },
};

// "1 óra", "1 óra 5 perc"
const hoursAndMinutes = hoursAndMinutesIn('óra', 'perc');

const WORDS: MeasureWords = {
  hour: 'óra',
  minute: 'perc',
  second: 'mp',
  duration: hoursAndMinutes,
  activityTime: hoursAndMinutes,
  noFasterThan: (pace) => [...pace, ...word('vagy lassabb')],
  upTo: (speed) => [...word('legfeljebb'), ...speed],
  about: (duration) => [...word('kb.'), ...duration],
  open: 'kötetlen',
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

// From the largest to the smallest: year, month, day, weekday
function date(iso: IsoDate, style: DateStyle): string {
  const at = dayOf(iso);
  const name = (length: NameLength) => weekday(at.weekday, length);
  const monthDay = (length: NameLength) => `${month(at.month, length)} ${at.day}.`;
  switch (style) {
    case 'day':
      return String(at.day);
    case 'short':
      return monthDay('short');
    case 'shortYear':
      return `${at.year}. ${monthDay('short')}`;
    case 'dayMonth':
      return monthDay('long');
    case 'dayMonthYear':
      return `${at.year}. ${monthDay('long')}`;
    case 'monthYear':
      return `${at.year}. ${month(at.month, 'long')}`;
    case 'weekday':
      return name('short');
    case 'dayName':
      return name('long');
    case 'weekdayDay':
      return `${at.day}., ${name('short')}`;
    // The day in full: one letter reads thin
    case 'weekdayShort':
    case 'dayNameShort':
      return `${monthDay('short')}, ${name('long')}`;
    case 'long':
      return `${at.year}. ${monthDay('short')}, ${name('long')}`;
    case 'full':
      return `${monthDay('long')}, ${name('long')}`;
  }
}

// "dec. 21–27.", "dec. 28.–jan. 3."
function dateRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return date(start, 'short');
  if (start.slice(5, 7) !== end.slice(5, 7)) return `${date(start, 'short')}–${date(end, 'short')}`;
  // The same month of two years
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    return `${date(start, 'shortYear')}–${date(end, 'shortYear')}`;
  }
  const [first, last] = [dayOf(start), dayOf(end)];
  return `${month(first.month, 'short')} ${first.day}–${last.day}.`;
}

// In groups from five digits on: "1234", "12 345". Older versions of Intl group four digits too
function hungarianNumbers(): Numbers {
  const n = numbers('hu');
  return {
    ...n,
    whole: (value) => {
      const rounded = Math.round(value);
      return Math.abs(rounded) < 10_000 ? n.trimmed(rounded, 0) : n.whole(rounded);
    },
  };
}

// The same in every region
export const hungarianFormat: (region?: string) => Format = () => ({
  ...measuresIn(hungarianNumbers(), WORDS),
  date,
  dateRange,
  weekday,
  month,
  timeOfDay: (hours, minutes) => `${hours}:${pad2(minutes)}`,
});
