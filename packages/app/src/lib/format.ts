import type { IsoDate, SessionLog, SkipReason, StepGoal } from '@openrun/engine';

interface PaceRange {
  fast: number;
  slow: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function minSec(totalSeconds: number): string {
  const rounded = Math.round(totalSeconds);
  return `${Math.floor(rounded / 60)}:${pad2(rounded % 60)}`;
}

function km(metres: number): string {
  return String(Number((metres / 1000).toFixed(1)));
}

export const formatPace = minSec;

export function formatPaceCeiling(sPerKm: number): string {
  return `no faster than ${formatPace(sPerKm)} /km`;
}

export function formatPaceRange(p: PaceRange): string {
  return `${formatPace(p.fast)}–${formatPace(p.slow)} /km`;
}

const speed = (sPerKm: number) => (3600 / sPerKm).toFixed(1);

export function formatSpeed(sPerKm: number): string {
  return `${speed(sPerKm)} km/h`;
}

export function formatSpeedRange(p: PaceRange): string {
  return `${speed(p.slow)}–${speed(p.fast)} km/h`;
}

export function formatKm(metres: number): string {
  return `${km(metres)} km`;
}

// A recorded run's distance, to the 10 m
export function formatRunKm(metres: number): string {
  return `${(metres / 1000).toFixed(2)} km`;
}

export function formatDuration(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${pad2(minutes)} min` : `${minutes} min`;
}

export function formatAbout(seconds: number): string {
  return `about ${formatDuration(seconds)}`;
}

export function formatStepGoal(goal: StepGoal): string {
  switch (goal.type) {
    case 'distance': {
      const metres = Math.round(goal.metres);
      return metres < 1000 ? `${metres} m` : formatKm(metres);
    }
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
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatDate(
  iso: IsoDate,
  style: 'day' | 'short' | 'long' | 'weekday' | 'dayName',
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
    case 'weekday':
      return `${weekday}`;
    case 'dayName':
      return `${DAY_NAMES[d.getUTCDay()]}`;
  }
}

export type MeasurePart = { text: string; num: boolean };

const NUMBER = /^[\d:.–]+$/;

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

export function formatDateRange(start: IsoDate, end: IsoDate): string {
  if (start === end) return formatDate(start, 'short');
  const [first, last] = [formatDate(start, 'short'), formatDate(end, 'short')];
  return first.split(' ')[1] === last.split(' ')[1]
    ? `${formatDate(start, 'day')}–${last}`
    : `${first}–${last}`;
}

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
