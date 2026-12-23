import { WEEKDAYS, kphPer } from '@plansays/engine';
import type { DistanceUnit, IsoDate, StepGoal, Weekday } from '@plansays/engine';

// A formatted value cut into numbers and words, so that a screen can set them apart
export type Measure = readonly { readonly text: string; readonly num: boolean }[];

export interface Numbers {
  // Always this many decimals: "5.00"
  readonly decimal: (n: number, digits: number) => string;
  // At most this many decimals: "5"
  readonly trimmed: (n: number, maxDigits: number) => string;
  // A whole number in groups: "12,345"
  readonly whole: (n: number) => string;
  readonly decimalSeparator: ',' | '.';
}

export type PaceRange = { readonly fast: number; readonly slow: number };

export type DateStyle =
  | 'day' // "21"
  | 'short' // "21 Dec"
  | 'shortYear' // "21 Dec 2026"
  | 'long' // "Mon 21 Dec 2026"
  | 'full' // "Monday 21 December"
  | 'dayMonth' // "21 December"
  | 'dayMonthYear' // "21 December 2026"
  | 'monthYear' // "December 2026"
  | 'weekday' // "Mon"
  | 'weekdayDay' // "Mon 21"
  | 'weekdayShort' // "Mon 21 Dec"
  | 'dayName' // "Monday"
  | 'dayNameShort'; // "Monday 21 Dec"

// narrow: a letter, for a chart or a row of buttons
export type NameLength = 'narrow' | 'short' | 'long';

// Paces are in s/km, distances in metres and times in seconds, whatever unit they are shown in
export interface Measures<T> {
  readonly measure: (number: string, unit: string) => T;
  readonly paceWithUnit: (sPerKm: number, unit: DistanceUnit) => T;
  readonly paceCeiling: (sPerKm: number, unit: DistanceUnit) => T;
  readonly paceRange: (pace: PaceRange, unit: DistanceUnit) => T;
  readonly speed: (sPerKm: number, unit: DistanceUnit) => T;
  readonly speedCeiling: (sPerKm: number, unit: DistanceUnit) => T;
  readonly speedRange: (pace: PaceRange, unit: DistanceUnit) => T;
  readonly distance: (metres: number, unit: DistanceUnit) => T;
  readonly runDistance: (metres: number, unit: DistanceUnit) => T;
  readonly raceDistance: (metres: number, unit: DistanceUnit) => T;
  // What several runs add up to: with a decimal under a hundred, then whole and in groups
  readonly volume: (metres: number, unit: DistanceUnit) => T;
  readonly climb: (metres: number, unit: DistanceUnit) => T;
  readonly stepGoal: (goal: StepGoal, unit: DistanceUnit) => T;
  readonly duration: (seconds: number) => T;
  // Minutes that never turn into hours
  readonly minutes: (minutes: number) => T;
  // What several runs add up to: "146:20 h"
  readonly totalTime: (seconds: number) => T;
  readonly activityTime: (seconds: number) => T;
  readonly hoursMinutes: (seconds: number) => T;
  readonly about: (seconds: number) => T;
  readonly raceTime: (seconds: number) => T;
  readonly raceRange: (fastS: number, slowS: number) => T;
  readonly heartRate: (bpm: number) => T;
  readonly heartRateRange: (min: number, max: number) => T;
  // "3 × 40 s"
  readonly sets: (sets: number, of: { readonly reps: number } | { readonly seconds: number }) => T;
  // A value already in the unit it is shown in
  readonly temperature: (degrees: number, unit: 'C' | 'F') => T;
  readonly elevation: (height: number, unit: 'm' | 'ft') => T;
}

type MeasureParts = {
  readonly [K in keyof Measures<Measure> as `${K}Parts`]: Measures<Measure>[K];
};

// The same for every language; the words, their order and the dates are the language's own
export interface Format extends Numbers, Measures<string>, MeasureParts {
  // As the plain ones, with a no-break space between a number and its unit
  readonly unbroken: Measures<string>;
  readonly pace: (sPerKm: number, unit: DistanceUnit) => string;
  readonly paceUnit: (unit: DistanceUnit) => string;
  // Takes km/h, unlike `speed`
  readonly speedNumber: (kph: number, unit: DistanceUnit) => string;
  readonly speedUnit: (unit: DistanceUnit) => string;
  readonly distanceNumber: (metres: number, unit: DistanceUnit) => string;
  readonly volumeNumber: (metres: number, unit: DistanceUnit) => string;
  readonly vdot: (vdot: number) => string;
  // Of a clock with 24 hours: "09:05", in Hungarian "9:05"
  readonly timeOfDay: (hours: number, minutes: number) => string;
  readonly date: (iso: IsoDate, style: DateStyle) => string;
  readonly dateRange: (start: IsoDate, end: IsoDate) => string;
  readonly weekday: (day: Weekday, style: NameLength) => string;
  // index: 0 is January
  readonly month: (index: number, style: NameLength) => string;
}

// A two-letter country or a three-digit UN area; anything else is no region
export const knownRegion = (region: string | undefined): string | undefined =>
  region !== undefined && /^([A-Z]{2}|\d{3})$/.test(region) ? region : undefined;

function makeNumbers(locale: string): Numbers {
  const made = new Map<string, Intl.NumberFormat>();
  const ungrouped = (minimumFractionDigits: number, maximumFractionDigits: number) => {
    const key = `${minimumFractionDigits}-${maximumFractionDigits}`;
    const format =
      made.get(key) ??
      new Intl.NumberFormat(locale, {
        minimumFractionDigits,
        maximumFractionDigits,
        useGrouping: false,
        numberingSystem: 'latn',
      });
    made.set(key, format);
    return format;
  };
  const grouped = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
    useGrouping: true,
    numberingSystem: 'latn',
  });
  // Intl rounds 0.35 up and toFixed, which knows its exact value, down. + 0 turns -0 into 0
  const rounded = (n: number, digits: number) => Number(n.toFixed(digits)) + 0;
  return {
    decimal: (n, digits) => ungrouped(digits, digits).format(rounded(n, digits)),
    trimmed: (n, maxDigits) => ungrouped(0, maxDigits).format(rounded(n, maxDigits)),
    whole: (n) => grouped.format(Math.round(n) + 0),
    decimalSeparator: ungrouped(1, 1).format(1.5).includes(',') ? ',' : '.',
  };
}

const NUMBERS = new Map<string, Numbers>();

// Kept per locale, as Intl objects are slow to make
export function numbers(locale: string): Numbers {
  const made = NUMBERS.get(locale) ?? makeNumbers(locale);
  NUMBERS.set(locale, made);
  return made;
}

// month: 0 is January
export type Day = {
  readonly day: number;
  readonly month: number;
  readonly year: number;
  readonly weekday: Weekday;
};

// A day that does not exist rolls over, not throws: a page can show it next to its problem. A month
// alone, such as 2026-12, is its first day
export function dayOf(iso: IsoDate): Day {
  const at = new Date(
    Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8)) || 1),
  );
  return {
    day: at.getUTCDate(),
    month: at.getUTCMonth(),
    year: at.getUTCFullYear(),
    weekday: WEEKDAYS[(at.getUTCDay() + 6) % 7] as Weekday,
  };
}

export const pad2 = (n: number): string => String(n).padStart(2, '0');

export function minSec(seconds: number): string {
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${pad2(rounded % 60)}`;
}

export const pace = (sPerKm: number, unit: DistanceUnit): string => minSec(sPerKm * kphPer(unit));

// "25:00", "1:02:05"
export function clock(seconds: number): string {
  const rounded = Math.round(seconds);
  const hours = Math.floor(rounded / 3600);
  const rest = rounded % 3600;
  return hours > 0 ? `${hours}:${pad2(Math.floor(rest / 60))}:${pad2(rest % 60)}` : minSec(rest);
}

export function hoursAndMinutes(seconds: number): { hours: number; minutes: number } {
  const total = Math.round(seconds / 60);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

// kept: the space between a number and its unit, and between sets and their reps
function joined(parts: Measure, kept: string): string {
  return parts
    .map(({ text, num }, i) => {
      const before = parts[i - 1];
      if (!before) return text;
      return `${(before.num && !num) || before.text === '×' ? kept : ' '}${text}`;
    })
    .join('');
}

// Every measure as text, as unbroken text and in parts
export function allForms(
  measures: Measures<Measure>,
): Measures<string> & MeasureParts & Pick<Format, 'unbroken'> {
  const entries = Object.entries(measures) as [string, (...args: unknown[]) => Measure][];
  const texts = (kept: string) =>
    Object.fromEntries(
      entries.map(([name, parts]) => [name, (...args: unknown[]) => joined(parts(...args), kept)]),
    ) as unknown as Measures<string>;
  return {
    ...texts(' '),
    ...(Object.fromEntries(
      entries.map(([name, parts]) => [`${name}Parts`, parts]),
    ) as unknown as MeasureParts),
    unbroken: texts('\u00a0'),
  };
}
