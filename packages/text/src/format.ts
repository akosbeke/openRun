import { kphPer } from '@openrun/engine';
import type { DistanceUnit, IsoDate, StepGoal, Weekday } from '@openrun/engine';

// A formatted value cut at its spaces, so that a screen can set the numbers apart from the words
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

export type DateStyle = 'day' | 'short' | 'long' | 'full' | 'weekday' | 'dayName' | 'dayMonth';

// Paces are in s/km, distances in metres and times in seconds, whatever unit they are shown in
export interface Measures<T> {
  readonly measure: (number: string, unit: string) => T;
  readonly paceWithUnit: (sPerKm: number, unit: DistanceUnit) => T;
  readonly paceCeiling: (sPerKm: number, unit: DistanceUnit) => T;
  readonly paceRange: (pace: PaceRange, unit: DistanceUnit) => T;
  readonly speed: (sPerKm: number, unit: DistanceUnit) => T;
  readonly speedRange: (pace: PaceRange, unit: DistanceUnit) => T;
  readonly distance: (metres: number, unit: DistanceUnit) => T;
  readonly runDistance: (metres: number, unit: DistanceUnit) => T;
  readonly raceDistance: (metres: number, unit: DistanceUnit) => T;
  readonly climb: (metres: number, unit: DistanceUnit) => T;
  readonly stepGoal: (goal: StepGoal, unit: DistanceUnit) => T;
  readonly duration: (seconds: number) => T;
  readonly activityTime: (seconds: number) => T;
  readonly hoursMinutes: (seconds: number) => T;
  readonly about: (seconds: number) => T;
  readonly raceTime: (seconds: number) => T;
  readonly raceRange: (fastS: number, slowS: number) => T;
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
  readonly vdot: (vdot: number) => string;
  readonly date: (iso: IsoDate, style: DateStyle) => string;
  readonly dateRange: (start: IsoDate, end: IsoDate) => string;
  readonly weekday: (day: Weekday, style: 'short' | 'long') => string;
  // index: 0 is January
  readonly month: (index: number, style: 'short' | 'long') => string;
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

function joined(parts: Measure, afterNumber: string): string {
  return parts
    .map(({ text, num }, i) => {
      if (i === 0) return text;
      return `${parts[i - 1]?.num && !num ? afterNumber : ' '}${text}`;
    })
    .join('');
}

// Every measure as text, as unbroken text and in parts
export function allForms(
  measures: Measures<Measure>,
): Measures<string> & MeasureParts & Pick<Format, 'unbroken'> {
  const entries = Object.entries(measures) as [string, (...args: unknown[]) => Measure][];
  const texts = (afterNumber: string) =>
    Object.fromEntries(
      entries.map(([name, parts]) => [
        name,
        (...args: unknown[]) => joined(parts(...args), afterNumber),
      ]),
    ) as unknown as Measures<string>;
  return {
    ...texts(' '),
    ...(Object.fromEntries(
      entries.map(([name, parts]) => [`${name}Parts`, parts]),
    ) as unknown as MeasureParts),
    unbroken: texts('\u00a0'),
  };
}
