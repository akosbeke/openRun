import { FEET_PER_METRE, MILE_M, distanceMetres, kphPer, metresPer } from '@plansays/engine';
import type { DistanceUnit, StandardDistance } from '@plansays/engine';
import { allForms, clock, hoursAndMinutes, minSec, pace, pad2 } from './format.js';
import type { Format, Measure, Measures, Numbers } from './format.js';

// The words in and around a measure
export interface MeasureWords {
  readonly hour: string;
  readonly minute: string;
  readonly second: string;
  // Both with one hour or more: "1 h 05 min", "3 h 02"
  readonly duration: (hours: number, minutes: number) => Measure;
  readonly activityTime: (hours: number, minutes: number) => Measure;
  readonly noFasterThan: (pace: Measure) => Measure;
  readonly upTo: (speed: Measure) => Measure;
  readonly about: (duration: Measure) => Measure;
  // A step that ends when the runner says so
  readonly open: string;
  // Miles runners know the standard races by name
  readonly race: Record<StandardDistance, Measure>;
}

export const word = (text: string): Measure => [{ text, num: false }];
export const number = (text: string): Measure => [{ text, num: true }];
export const measure = (value: string, unit: string): Measure => [...number(value), ...word(unit)];

// "3 h", "2 h 30 min", "50 min"
export const hoursAndMinutesIn =
  (hour: string, minute: string) =>
  (hours: number, minutes: number): Measure => [
    ...(hours > 0 ? measure(String(hours), hour) : []),
    ...(hours === 0 || minutes > 0 ? measure(String(minutes), minute) : []),
  ];

const paceUnit = (unit: DistanceUnit) => (unit === 'mi' ? '/mi' : '/km');
const speedUnit = (unit: DistanceUnit) => (unit === 'mi' ? 'mph' : 'km/h');

// Everything of a format but the names of days and months
export function measuresIn(
  n: Numbers,
  words: MeasureWords,
): Omit<Format, 'date' | 'dateRange' | 'weekday' | 'month'> {
  const { hour, minute, second } = words;
  const races = new Map(
    (Object.keys(words.race) as StandardDistance[]).map((d) => [distanceMetres(d), words.race[d]]),
  );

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
  const duration = (seconds: number) => {
    const { hours, minutes } = hoursAndMinutes(seconds);
    return hours > 0 ? words.duration(hours, minutes) : measure(String(minutes), minute);
  };

  const measures: Measures<Measure> = {
    measure,
    paceWithUnit,
    paceCeiling: (sPerKm, unit) => words.noFasterThan(paceWithUnit(sPerKm, unit)),
    paceRange: ({ fast, slow }, unit) =>
      measure(`${pace(fast, unit)}–${pace(slow, unit)}`, paceUnit(unit)),
    speed,
    speedCeiling: (sPerKm, unit) => words.upTo(speed(sPerKm, unit)),
    speedRange: ({ fast, slow }, unit) =>
      measure(
        `${speedNumber(3600 / slow, unit)}–${speedNumber(3600 / fast, unit)}`,
        speedUnit(unit),
      ),
    distance,
    runDistance: (metres, unit) => measure(n.decimal(metres / metresPer(unit), 2), unit),
    raceDistance: (metres, unit) =>
      (unit === 'mi' ? races.get(metres) : undefined) ?? distance(metres, unit),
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
          if (seconds < 120) return measure(String(seconds), second);
          return measure(seconds % 60 === 0 ? String(seconds / 60) : minSec(seconds), minute);
        }
        case 'open':
          return word(words.open);
      }
    },
    duration,
    minutes: (minutes) => measure(n.trimmed(minutes, 2), minute),
    totalTime: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(seconds);
      return measure(`${hours}:${pad2(minutes)}`, hour);
    },
    activityTime: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(Math.max(60, seconds));
      return hours > 0 ? words.activityTime(hours, minutes) : measure(String(minutes), minute);
    },
    hoursMinutes: (seconds) => {
      const { hours, minutes } = hoursAndMinutes(Math.max(60, seconds));
      return hoursAndMinutesIn(hour, minute)(hours, minutes);
    },
    about: (seconds) => words.about(duration(seconds)),
    raceTime: (seconds) => number(clock(seconds)),
    raceRange: (fastS, slowS) => number(`${clock(fastS)}–${clock(slowS)}`),
    heartRate: (bpm) => measure(String(bpm), 'bpm'),
    heartRateRange: (min, max) => measure(`${min}–${max}`, 'bpm'),
    sets: (sets, of) => [
      ...measure(String(sets), '×'),
      ...('reps' in of ? number(String(of.reps)) : measure(String(of.seconds), second)),
    ],
    temperature: (degrees, unit) => measure(n.trimmed(degrees, 1), `°${unit}`),
    elevation: (height, unit) => measure(n.whole(height), unit),
  };

  return {
    ...n,
    ...allForms(measures),
    pace,
    paceUnit,
    speedNumber,
    speedUnit,
    distanceNumber,
    volumeNumber,
    vdot: (vdot) => n.decimal(vdot, 1),
    timeOfDay: (hours, minutes) => `${pad2(hours)}:${pad2(minutes)}`,
  };
}
