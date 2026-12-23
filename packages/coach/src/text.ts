import type { DistanceUnit, Session } from '@plansays/engine';
import type { Text } from '@plansays/text';

// Text from the runner or another app, as data on one line: quoted, control characters as spaces
export function runnerText(text: string, max = 100): string {
  // eslint-disable-next-line no-control-regex
  const flat = text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim();
  return JSON.stringify(flat.length > max ? `${flat.slice(0, max - 1)}…` : flat);
}

// Ends with one full stop, also after a short date with its own: "Unterwegs: 14.–18. Dez."
export const sentence = (text: string): string => (text.endsWith('.') ? text : `${text}.`);

export const NO_MAX_HR =
  "No max heart rate in Plan Says Run yet: set one in Plan Says Run's settings to see zones in bpm.";

// A name the runner typed is quoted as data; every other name is Plan Says Run's own
export const quotedName = <T extends { readonly name?: string }>(named: T): T =>
  named.name === undefined ? named : { ...named, name: runnerText(named.name) };

export const quotedSession = (s: Session): Session =>
  s.kind === 'race' || s.kind === 'tuneUp' ? quotedName(s) : s;

// One planned session as a line: "Sat 21 Dec: Intervals 6 × 800 m · 9 km"
export const sessionLine = (text: Text, s: Session, unit: DistanceUnit): string =>
  text.coach.session(quotedSession(s), unit);
