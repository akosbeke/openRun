import {
  FEET_PER_METRE,
  MILE_M,
  distanceMetres,
  kphPer,
  metresPer,
  weekdayOf,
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
import type { DateStyle, Format, Measure, Measures } from '../format.js';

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
  [distanceMetres('5k'), { text: '5K', num: true }],
  [distanceMetres('10k'), { text: '10K', num: true }],
  [distanceMetres('half'), { text: 'Half marathon', num: false }],
  [distanceMetres('marathon'), { text: 'Marathon', num: false }],
]);

const short = (name: string, style: 'short' | 'long') =>
  style === 'short' ? name.slice(0, 3) : name;

const weekday: Format['weekday'] = (day, style) => short(DAY_NAMES[day], style);

const month: Format['month'] = (index, style) => {
  const name = MONTHS[index];
  if (name === undefined) throw new RangeError(`Not a month: ${index}`);
  return short(name, style);
};

// The US writes the month before the day
function dates(monthFirst: boolean): Pick<Format, 'date' | 'dateRange'> {
  const date = (iso: IsoDate, style: DateStyle): string => {
    const day = String(Number(iso.slice(8)));
    const dayMonth = (length: 'short' | 'long') => {
      const name = month(Number(iso.slice(5, 7)) - 1, length);
      return monthFirst ? `${name} ${day}` : `${day} ${name}`;
    };
    switch (style) {
      case 'day':
        return day;
      case 'short':
        return dayMonth('short');
      case 'dayMonth':
        return dayMonth('long');
      case 'weekday':
        return weekday(weekdayOf(iso), 'short');
      case 'dayName':
        return weekday(weekdayOf(iso), 'long');
      case 'long': {
        const [name, year] = [weekday(weekdayOf(iso), 'short'), iso.slice(0, 4)];
        return monthFirst
          ? `${name}, ${dayMonth('short')}, ${year}`
          : `${name} ${dayMonth('short')} ${year}`;
      }
      case 'full':
        return `${weekday(weekdayOf(iso), 'long')}${monthFirst ? ',' : ''} ${dayMonth('long')}`;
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
  const distance = (metres: number, unit: DistanceUnit) =>
    measure(distanceNumber(metres, unit), unit);
  const paceWithUnit = (sPerKm: number, unit: DistanceUnit) =>
    measure(pace(sPerKm, unit), paceUnit(unit));
  const wholeMetres = (metres: number) => measure(n.trimmed(metres, 0), 'm');

  const measures: Measures<Measure> = {
    measure,
    paceWithUnit,
    paceCeiling: (sPerKm, unit) => [...word('no faster than'), ...paceWithUnit(sPerKm, unit)],
    paceRange: ({ fast, slow }, unit) =>
      measure(`${pace(fast, unit)}–${pace(slow, unit)}`, paceUnit(unit)),
    speed: (sPerKm, unit) => measure(speedNumber(3600 / sPerKm, unit), speedUnit(unit)),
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
    vdot: (vdot) => n.decimal(vdot, 1),
    weekday,
    month,
  };
}
