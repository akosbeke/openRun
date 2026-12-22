import {
  FEET_PER_METRE,
  MILE_M,
  WEEKDAYS,
  distanceMetres,
  kphPer,
  metresPer,
} from '@openrun/engine';
import type { DistanceUnit, IsoDate, Weekday } from '@openrun/engine';
import {
  allForms,
  clock,
  hoursAndMinutes,
  knownRegion,
  minSec,
  numbers,
  pace,
  pad2,
} from '../format.js';
import { DISTANCE_TITLES } from './distances.js';
import type { DateStyle, Format, Measure, Measures, NameLength } from '../format.js';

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

const RACE_DISTANCES: ReadonlyMap<number, Measure[number]> = new Map([
  [distanceMetres('5k'), { text: DISTANCE_TITLES['5k'], num: true }],
  [distanceMetres('10k'), { text: DISTANCE_TITLES['10k'], num: true }],
  [distanceMetres('half'), { text: DISTANCE_TITLES.half, num: false }],
  [distanceMetres('marathon'), { text: DISTANCE_TITLES.marathon, num: false }],
]);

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
    // A day that does not exist rolls over, not throws: a page can show it next to its problem. A
    // month alone, such as 2026-12, is its first day
    const at = new Date(
      Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8)) || 1),
    );
    const [day, year] = [String(at.getUTCDate()), String(at.getUTCFullYear())];
    const name = (length: NameLength) =>
      weekday(WEEKDAYS[(at.getUTCDay() + 6) % 7] as Weekday, length);
    const monthName = (length: NameLength) => month(at.getUTCMonth(), length);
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
    return monthFirst ? `${first}–${date(end, 'day')}` : `${date(start, 'day')}–${last}`;
  };
  return { date, dateRange };
}

const word = (text: string): Measure => [{ text, num: false }];
const number = (text: string): Measure => [{ text, num: true }];
const measure = (value: string, unit: string): Measure => [...number(value), ...word(unit)];

const paceUnit = (unit: DistanceUnit) => (unit === 'mi' ? '/mi' : '/km');
const speedUnit = (unit: DistanceUnit) => (unit === 'mi' ? 'mph' : 'km/h');

// "40 min", "1 h 05 min"
function duration(seconds: number): Measure {
  const { hours, minutes } = hoursAndMinutes(seconds);
  return hours > 0
    ? [...measure(String(hours), 'h'), ...measure(pad2(minutes), 'min')]
    : measure(String(minutes), 'min');
}

export function englishFormat(regionCode: string | undefined): Format {
  const region = knownRegion(regionCode);
  const n = numbers(region === undefined ? 'en-GB' : `en-${region}`);

  const speedNumber: Format['speedNumber'] = (kph, unit) => n.decimal(kph / kphPer(unit), 1);
  // With one decimal unless it is whole
  const distanceNumber: Format['distanceNumber'] = (metres, unit) =>
    n.trimmed(metres / metresPer(unit), 1);
  const volumeNumber: Format['volumeNumber'] = (metres, unit) => {
    const tenths = Math.round(metres / (metresPer(unit) / 10));
    return tenths < 1000 ? n.decimal(tenths / 10, 1) : n.whole(metres / metresPer(unit));
  };
  const distance = (metres: number, unit: DistanceUnit) =>
    measure(distanceNumber(metres, unit), unit);
  const paceWithUnit = (sPerKm: number, unit: DistanceUnit) =>
    measure(pace(sPerKm, unit), paceUnit(unit));
  const speed = (sPerKm: number, unit: DistanceUnit) =>
    measure(speedNumber(3600 / sPerKm, unit), speedUnit(unit));
  const wholeMetres = (metres: number) => measure(n.trimmed(metres, 0), 'm');

  const measures: Measures<Measure> = {
    measure,
    paceWithUnit,
    paceCeiling: (sPerKm, unit) => [...word('no faster than'), ...paceWithUnit(sPerKm, unit)],
    paceRange: ({ fast, slow }, unit) =>
      measure(`${pace(fast, unit)}–${pace(slow, unit)}`, paceUnit(unit)),
    speed,
    speedCeiling: (sPerKm, unit) => [...word('up to'), ...speed(sPerKm, unit)],
    speedRange: ({ fast, slow }, unit) =>
      measure(
        `${speedNumber(3600 / slow, unit)}–${speedNumber(3600 / fast, unit)}`,
        speedUnit(unit),
      ),
    distance,
    runDistance: (metres, unit) => measure(n.decimal(metres / metresPer(unit), 2), unit),
    // Miles runners know the standard races by name
    raceDistance: (metres, unit) => {
      const name = unit === 'mi' ? RACE_DISTANCES.get(metres) : undefined;
      return name ? [name] : distance(metres, unit);
    },
    volume: (metres, unit) => measure(volumeNumber(metres, unit), unit),
    climb: (metres, unit) =>
      unit === 'mi'
        ? measure(n.trimmed(Math.round(metres * FEET_PER_METRE), 0), 'ft')
        : wholeMetres(Math.round(metres)),
    stepGoal: (goal, unit) => {
      switch (goal.type) {
        case 'distance': {
          const metres = Math.round(goal.metres);
          if (unit === 'km') return metres < 1000 ? wholeMetres(metres) : distance(metres, unit);
          // Track reps keep their metres, as "800 m" says more than "0.5 mi"
          return metres < MILE_M && metres % 100 === 0
            ? wholeMetres(metres)
            : distance(goal.metres, unit);
        }
        case 'time': {
          const seconds = Math.round(goal.seconds);
          if (seconds < 120) return measure(String(seconds), 's');
          return measure(seconds % 60 === 0 ? String(seconds / 60) : minSec(seconds), 'min');
        }
        case 'open':
          return word('open');
      }
    },
    duration,
    minutes: (minutes) => measure(String(minutes), 'min'),
    totalTime: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(seconds);
      return measure(`${hours}:${pad2(minutes)}`, 'h');
    },
    // "45 min", "3 h 02"
    activityTime: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(Math.max(60, seconds));
      return hours > 0
        ? [...measure(String(hours), 'h'), ...number(pad2(minutes))]
        : measure(String(minutes), 'min');
    },
    // "3 h", "2 h 30 min", "50 min"
    hoursMinutes: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(Math.max(60, seconds));
      return [
        ...(hours > 0 ? measure(String(hours), 'h') : []),
        ...(hours === 0 || minutes > 0 ? measure(String(minutes), 'min') : []),
      ];
    },
    about: (seconds) => [...word('about'), ...duration(seconds)],
    raceTime: (seconds) => number(clock(seconds)),
    raceRange: (fastS, slowS) => number(`${clock(fastS)}–${clock(slowS)}`),
    heartRate: (bpm) => measure(String(bpm), 'bpm'),
    heartRateRange: (min, max) => measure(`${min}–${max}`, 'bpm'),
    sets: (sets, of) => [
      ...measure(String(sets), '×'),
      ...('reps' in of ? number(String(of.reps)) : measure(String(of.seconds), 's')),
    ],
    temperature: (degrees, unit) => measure(n.trimmed(degrees, 1), `°${unit}`),
    elevation: (height, unit) => measure(n.whole(height), unit),
  };

  return {
    ...n,
    ...allForms(measures),
    ...dates(region === 'US'),
    pace,
    paceUnit,
    speedNumber,
    speedUnit,
    distanceNumber,
    volumeNumber,
    vdot: (vdot) => n.decimal(vdot, 1),
    timeOfDay: (hours, minutes) => `${pad2(hours)}:${pad2(minutes)}`,
    weekday,
    month,
  };
}
