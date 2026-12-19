import { distanceMetres, metresPer } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, Session } from '@openrun/engine';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad2 = (n: number) => String(n).padStart(2, '0');
const kmPer = (unit: DistanceUnit) => metresPer(unit) / 1000;

function minSec(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  return `${Math.floor(rounded / 60)}:${pad2(rounded % 60)}`;
}

export function dateText(iso: IsoDate, style: 'short' | 'day'): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const short = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return style === 'day' ? `${WEEKDAYS[d.getUTCDay()]} ${short}` : short;
}

export function dateRangeText(start: IsoDate, end: IsoDate): string {
  if (start === end) return dateText(start, 'short');
  const [first, last] = [dateText(start, 'short'), dateText(end, 'short')];
  return first.split(' ')[1] === last.split(' ')[1]
    ? `${first.split(' ')[0]}–${last}`
    : `${first}–${last}`;
}

export const distanceText = (metres: number, unit: DistanceUnit): string =>
  `${(metres / metresPer(unit)).toFixed(1)} ${unit}`;

const paceUnit = (unit: DistanceUnit) => (unit === 'mi' ? '/mi' : '/km');

const paceNumber = (sPerKm: number, unit: DistanceUnit) => minSec(sPerKm * kmPer(unit));

export const paceText = (sPerKm: number, unit: DistanceUnit): string =>
  `${paceNumber(sPerKm, unit)} ${paceUnit(unit)}`;

export const paceRangeText = (p: { fast: number; slow: number }, unit: DistanceUnit): string =>
  `${paceNumber(p.fast, unit)}–${paceText(p.slow, unit)}`;

export const speedText = (kph: number, unit: DistanceUnit): string =>
  `${(kph / kmPer(unit)).toFixed(1)} ${unit === 'mi' ? 'mph' : 'km/h'}`;

export function timeText(seconds: number): string {
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const rest = rounded % 3600;
  return hours > 0 ? `${hours}:${pad2(Math.floor(rest / 60))}:${pad2(rest % 60)}` : minSec(rest);
}

const RACE_NAMES: ReadonlyMap<number, string> = new Map([
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'Half marathon'],
  [distanceMetres('marathon'), 'Marathon'],
]);

// Miles runners know the standard races by name
const raceDistanceText = (metres: number, unit: DistanceUnit): string =>
  (unit === 'mi' ? RACE_NAMES.get(metres) : undefined) ?? distanceText(metres, unit);

const ACTIVITY_NAMES: Record<string, string> = {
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

export const activityText = (type: string): string => ACTIVITY_NAMES[type] ?? 'Workout';

function hoursMinutesText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

// An unnamed race of another length is named by its distance, as the plan header names it
function raceName(s: { name: string }, plan: Plan, unit: DistanceUnit): string {
  const { request } = plan;
  if (request.kind === 'race' && !request.race.name && typeof request.race.distance !== 'string') {
    return `${raceDistanceText(distanceMetres(request.race.distance), unit)} race`;
  }
  return s.name;
}

// One planned session as a line: "Sat 21 Dec: Intervals 6 × 800 m · 9.0 km"
export function sessionLine(s: Session, plan: Plan, unit: DistanceUnit): string {
  const day = dateText(s.date, 'day');
  switch (s.kind) {
    case 'run': {
      const size =
        s.estimatedDistanceM !== undefined
          ? distanceText(s.estimatedDistanceM, unit)
          : hoursMinutesText(Math.round(s.estimatedDurationS / 60));
      return `${day}: ${s.name} · ${size}`;
    }
    case 'race':
      return `${day}: ${raceName(s, plan, unit)} · ${raceDistanceText(s.distanceM, unit)}`;
    case 'tuneUp':
      return `${day}: ${s.name} · ${raceDistanceText(s.distanceM, unit)} · ${s.goal ? 'goal' : 'predicted'} ${timeText(s.targetTimeS)}`;
    case 'strength':
      return `${day}: Strength · ${s.minutes} min · ${s.type} body, ${s.intensity}`;
    case 'activity':
      return `${day}: ${activityText(s.type)} · ${hoursMinutesText(s.minutes)}`;
  }
}
