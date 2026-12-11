import type { IsoDate, StepGoal } from '@openrun/engine';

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
    case 'distance':
      return goal.metres < 1000 ? `${goal.metres} m` : formatKm(goal.metres);
    case 'time':
      if (goal.seconds < 120) return `${goal.seconds} s`;
      return goal.seconds % 60 === 0 ? `${goal.seconds / 60} min` : `${minSec(goal.seconds)} min`;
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

const dateFormats = {
  day: { day: 'numeric' },
  short: { day: 'numeric', month: 'short' },
  long: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  weekday: { weekday: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export function formatDate(iso: IsoDate, style: keyof typeof dateFormats): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...dateFormats[style] })
    .format(new Date(`${iso}T00:00:00Z`))
    .replace(',', '');
}
