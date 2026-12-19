import { FEET_PER_METRE, MILE_M, distanceMetres, metresPer } from '@openrun/engine';
import type {
  ActivityRecord,
  ActivityType,
  DistanceUnit,
  IsoDate,
  SessionLog,
  SkipReason,
  StepGoal,
} from '@openrun/engine';

interface PaceRange {
  fast: number;
  slow: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function minSec(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  return `${Math.floor(rounded / 60)}:${pad2(rounded % 60)}`;
}

const kmPer = (unit: DistanceUnit) => metresPer(unit) / 1000;

export const paceUnit = (unit: DistanceUnit): '/km' | '/mi' => (unit === 'mi' ? '/mi' : '/km');

export const speedUnit = (unit: DistanceUnit): 'km/h' | 'mph' => (unit === 'mi' ? 'mph' : 'km/h');

export function formatPace(sPerKm: number, unit: DistanceUnit): string {
  return minSec(sPerKm * kmPer(unit));
}

export function formatPaceWithUnit(sPerKm: number, unit: DistanceUnit): string {
  return `${formatPace(sPerKm, unit)} ${paceUnit(unit)}`;
}

export function formatPaceCeiling(sPerKm: number, unit: DistanceUnit): string {
  return `no faster than ${formatPaceWithUnit(sPerKm, unit)}`;
}

export function formatPaceRange(p: PaceRange, unit: DistanceUnit): string {
  return `${formatPace(p.fast, unit)}–${formatPaceWithUnit(p.slow, unit)}`;
}

// A speed in km/h as a number in the unit, without its name
export function speedNumber(kph: number, unit: DistanceUnit): string {
  return (kph / kmPer(unit)).toFixed(1);
}

export function formatSpeed(sPerKm: number, unit: DistanceUnit): string {
  return `${speedNumber(3600 / sPerKm, unit)} ${speedUnit(unit)}`;
}

export function formatSpeedRange(p: PaceRange, unit: DistanceUnit): string {
  return `${speedNumber(3600 / p.slow, unit)}–${formatSpeed(p.fast, unit)}`;
}

// A distance as a number in the unit, with one decimal unless it is whole
export function distanceNumber(metres: number, unit: DistanceUnit): string {
  return String(Number((metres / metresPer(unit)).toFixed(1)));
}

export function formatDistance(metres: number, unit: DistanceUnit): string {
  return `${distanceNumber(metres, unit)} ${unit}`;
}

// A recorded run's distance, with two decimals
export function formatRunDistance(metres: number, unit: DistanceUnit): string {
  return `${(metres / metresPer(unit)).toFixed(2)} ${unit}`;
}

// An activity's distance, or undefined when it has none that shows as more than zero
export function activityDistance(
  metres: number | undefined,
  unit: DistanceUnit,
): string | undefined {
  if (metres === undefined) return undefined;
  return Number((metres / metresPer(unit)).toFixed(2)) === 0
    ? undefined
    : formatRunDistance(metres, unit);
}

// An activity's climb, or undefined when it rounds to zero
export function activityClimb(metres: number | undefined, unit: DistanceUnit): string | undefined {
  if (metres === undefined) return undefined;
  const whole = Math.round(unit === 'mi' ? metres * FEET_PER_METRE : metres);
  return whole === 0 ? undefined : formatClimb(metres, unit);
}

// Climb or descent in whole metres, or whole feet in miles
export function formatClimb(metres: number, unit: DistanceUnit): string {
  return unit === 'mi' ? `${Math.round(metres * FEET_PER_METRE)} ft` : `${Math.round(metres)} m`;
}

const RACE_NAMES: ReadonlyMap<number, string> = new Map([
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'Half marathon'],
  [distanceMetres('marathon'), 'Marathon'],
]);

// A distance that names a race: miles runners know the standard ones by name
export function formatRaceDistance(metres: number, unit: DistanceUnit): string {
  return (unit === 'mi' ? RACE_NAMES.get(metres) : undefined) ?? formatDistance(metres, unit);
}

export function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${pad2(minutes)} min` : `${minutes} min`;
}

// An activity's time: "45 min", "3 h 02"
export function formatActivityTime(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${pad2(minutes)}` : `${minutes} min`;
}

const ACTIVITY_NAMES: Record<ActivityType, string> = {
  walk: 'Walk',
  hike: 'Hike',
  cycle: 'Ride',
  swim: 'Swim',
  row: 'Row',
  elliptical: 'Elliptical',
  stairs: 'Stairs',
  crossCountrySki: 'Cross-country ski',
  downhillSki: 'Downhill ski',
  snowboard: 'Snowboard',
  strength: 'Strength',
  hiit: 'HIIT',
  yoga: 'Yoga',
  pilates: 'Pilates',
  dance: 'Dance',
  climbing: 'Climbing',
  paddle: 'Paddling',
  teamSport: 'Team sport',
  racketSport: 'Racket sport',
  other: 'Workout',
};

export const activityName = (type: ActivityType): string => ACTIVITY_NAMES[type];

// The activity in a sentence: "Your 2 h ___ yesterday", "Ease after your ___"
const ACTIVITY_NOUNS: Record<ActivityType, string> = {
  walk: 'walk',
  hike: 'hike',
  cycle: 'ride',
  swim: 'swim',
  row: 'row',
  elliptical: 'elliptical session',
  stairs: 'stair climb',
  crossCountrySki: 'cross-country ski',
  downhillSki: 'ski day',
  snowboard: 'snowboard day',
  strength: 'strength session',
  hiit: 'HIIT session',
  yoga: 'yoga session',
  pilates: 'pilates session',
  dance: 'dance session',
  climbing: 'climbing session',
  paddle: 'paddle',
  teamSport: 'team sport game',
  racketSport: 'racket sport game',
  other: 'activity',
};

export const activityNoun = (type: ActivityType): string => ACTIVITY_NOUNS[type];

// "Add hike", "Remove ski day"
export const activityLabel = (verb: 'Add' | 'Remove', type: ActivityType): string =>
  `${verb} ${activityNoun(type)}`;

// A time in whole hours and minutes: "3 h", "2 h 30 min", "50 min"
export function formatHoursMinutes(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

// How much of it there was: its distance, or its time without one
export const activitySize = (
  { distanceM, durationS }: Pick<ActivityRecord, 'distanceM' | 'durationS'>,
  unit: DistanceUnit,
): string => activityDistance(distanceM, unit) ?? formatActivityTime(durationS);

export function formatAbout(seconds: number): string {
  return `about ${formatDuration(seconds)}`;
}

function formatStepDistance(goalM: number, unit: DistanceUnit): string {
  const metres = Math.round(goalM);
  if (unit === 'km') return metres < 1000 ? `${metres} m` : formatDistance(metres, unit);
  // Track reps keep their metres, as "800 m" says more than "0.5 mi"
  if (metres < MILE_M && metres % 100 === 0) return `${metres} m`;
  return formatDistance(goalM, unit);
}

export function formatStepGoal(goal: StepGoal, unit: DistanceUnit): string {
  switch (goal.type) {
    case 'distance':
      return formatStepDistance(goal.metres, unit);
    case 'time': {
      const seconds = Math.round(goal.seconds);
      if (seconds < 120) return `${seconds} s`;
      return seconds % 60 === 0 ? `${seconds / 60} min` : `${minSec(seconds)} min`;
    }
    case 'open':
      return 'open';
  }
}

export function formatRaceTime(seconds: number): string {
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const rest = rounded % 3600;
  return hours > 0 ? `${hours}:${pad2(Math.floor(rest / 60))}:${pad2(rest % 60)}` : minSec(rest);
}

export function formatRaceRange(fastS: number, slowS: number): string {
  return `${formatRaceTime(fastS)}–${formatRaceTime(slowS)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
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
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDate(
  iso: IsoDate,
  style: 'day' | 'short' | 'long' | 'full' | 'weekday' | 'dayName' | 'dayMonth',
): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const day = d.getUTCDate();
  const month = MONTHS[d.getUTCMonth()];
  const weekday = WEEKDAYS[d.getUTCDay()];
  switch (style) {
    case 'day':
      return String(day);
    case 'short':
      return `${day} ${month}`;
    case 'long':
      return `${weekday} ${day} ${month} ${d.getUTCFullYear()}`;
    case 'full':
      return `${DAY_NAMES[d.getUTCDay()]} ${day} ${MONTH_NAMES[d.getUTCMonth()]}`;
    case 'dayMonth':
      return `${day} ${MONTH_NAMES[d.getUTCMonth()]}`;
    case 'weekday':
      return `${weekday}`;
    case 'dayName':
      return `${DAY_NAMES[d.getUTCDay()]}`;
  }
}

export type MeasurePart = { text: string; num: boolean };

// A race name such as 5K and a grouped number such as 1,418 count as numbers
const NUMBER = /^[\d:.,–]+K?$/;

// Splits a formatted value so numbers can be set in mono and units or qualifiers in text.
export function splitMeasure(text: string): { prefix: string; parts: MeasurePart[] } {
  const words = text.split(' ');
  const first = words.findIndex((w) => NUMBER.test(w));
  if (first === -1) return { prefix: '', parts: [{ text, num: false }] };
  return {
    prefix: words.slice(0, first).join(' '),
    parts: words.slice(first).map((w) => ({ text: w, num: NUMBER.test(w) })),
  };
}

// Keeps a number on one line with its unit, and sets with their reps
export const unbroken = (text: string): string =>
  text
    .replace(/(\d) (?=(?:\/?(?:km|mi)|m|min|s|h|bpm|mph)\b|×)/g, '$1\u00a0')
    .replace(/× (?=\d)/g, '×\u00a0');

export function formatDateRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return formatDate(start, 'short');
  const [first, last] = [formatDate(start, 'short'), formatDate(end, 'short')];
  return first.split(' ')[1] === last.split(' ')[1]
    ? `${formatDate(start, 'day')}–${last}`
    : `${first}–${last}`;
}

export const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const SKIP_WORDS: Record<SkipReason, string> = {
  ill: 'ill',
  injured: 'injured',
  noTime: 'no time',
  tiredOrSore: 'tired or sore',
  other: 'other',
};

export function formatLog(log: SessionLog): string {
  if (log.status === 'skipped') {
    return ['Skipped', log.skipReason && SKIP_WORDS[log.skipReason]].filter(Boolean).join(' · ');
  }
  return ['Done', log.where, log.effort !== undefined && `effort ${log.effort}`]
    .filter(Boolean)
    .join(' · ');
}
