import { distanceMetres, metresPer, weekdayOf } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Weekday } from '@openrun/engine';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const DAY_NAMES: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

const RACE_DISTANCES: ReadonlyMap<number, string> = new Map([
  [distanceMetres('5k'), '5K'],
  [distanceMetres('10k'), '10K'],
  [distanceMetres('half'), 'Half marathon'],
  [distanceMetres('marathon'), 'Marathon'],
]);

const pad2 = (n: number) => String(n).padStart(2, '0');

export const dayName = (date: IsoDate): string => DAY_NAMES[weekdayOf(date)];

const dayOf = (date: IsoDate): number => Number(date.slice(8));

// "21 Dec"
export const shortDate = (date: IsoDate): string =>
  `${dayOf(date)} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;

// "21–23 Dec", "29 Dec–2 Jan"
export function dateRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return shortDate(start);
  const sameMonth = start.slice(5, 7) === end.slice(5, 7);
  return `${sameMonth ? dayOf(start) : shortDate(start)}–${shortDate(end)}`;
}

// "15 km" or "9.3 mi", with a decimal only when needed
export const distance = (metres: number, unit: DistanceUnit): string =>
  `${Number((metres / metresPer(unit)).toFixed(1))} ${unit}`;

// Miles runners know the standard races by name
export const raceDistance = (metres: number, unit: DistanceUnit): string =>
  (unit === 'mi' ? RACE_DISTANCES.get(metres) : undefined) ?? distance(metres, unit);

// "40 min", "1 h 05 min"
export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${pad2(minutes % 60)} min` : `${minutes} min`;
}

// "25:00", "1:02:05"
export function raceTime(seconds: number): string {
  const total = Math.round(seconds);
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60)];
  const rest = pad2(total % 60);
  return hours > 0 ? `${hours}:${pad2(minutes)}:${rest}` : `${minutes}:${rest}`;
}

// "1,500"
export const grouped = (n: number): string => n.toLocaleString('en-US');
