import { WEEKDAYS } from './dates.js';
import { InvalidRequestError } from './errors.js';
import {
  BALANCED_FULL_QUALITY_LEVEL,
  LOW_FREQUENCY_MAX_QUALITY,
  LOW_FREQUENCY_RUNS,
  QUALITY_CUTBACK,
  QUALITY_EVEN_WEEK,
  QUALITY_ODD_WEEK,
  QUALITY_TAPER,
  ZERO_QUALITY_PHASES,
} from './tables.js';
import type { UnscopedReason } from './reasons.js';
import type { Level, PhaseName, Style, Weekday } from './types.js';

export type DayRole = 'long' | 'quality' | 'easy' | 'rest';
export type Role = DayRole | 'race';
export const isHardRole = (role: Role): boolean =>
  role === 'long' || role === 'quality' || role === 'race';

export interface WeekLayoutInput {
  readonly availableDays: readonly Weekday[];
  readonly runs: number;
  readonly longRunDay: Weekday;
  readonly quality: number;
  readonly fixed?: Partial<Record<Weekday, Role>>;
  readonly previousSunday?: Role; // the role of the day before this week's Monday
  readonly longRun?: boolean; // false for a week without a long run; default true
  readonly spread?: boolean; // prefer run days apart from each other, e.g. for run/walk beginners
}

export function qualityCount(input: {
  difficulty: Style['difficulty'];
  level: Level;
  runsPerWeek: number;
  phase: PhaseName;
  isCutback: boolean;
  weekNumber: number;
  maxQuality: number;
}): number {
  if (ZERO_QUALITY_PHASES.includes(input.phase)) return 0;
  if (input.phase === 'taper') return Math.min(QUALITY_TAPER, input.maxQuality);
  const twoInOddWeeks =
    input.difficulty === 'challenging' ||
    (input.difficulty === 'balanced' && input.level >= BALANCED_FULL_QUALITY_LEVEL);
  const wanted = input.isCutback
    ? QUALITY_CUTBACK
    : twoInOddWeeks && input.weekNumber % 2 === 1
      ? QUALITY_ODD_WEEK
      : QUALITY_EVEN_WEEK;
  const cap = input.runsPerWeek <= LOW_FREQUENCY_RUNS ? LOW_FREQUENCY_MAX_QUALITY : Infinity;
  return Math.min(wanted, input.maxQuality, cap);
}

function combinations<T>(items: readonly T[], size: number): T[][] {
  if (size < 0 || size > items.length) return [];
  if (size === 0) return [[]];
  const [head, ...rest] = items as [T, ...T[]];
  return [...combinations(rest, size - 1).map((c) => [head, ...c]), ...combinations(rest, size)];
}

const index = (d: Weekday): number => WEEKDAYS.indexOf(d);

function minCircularGap(hard: readonly number[]): number {
  const sorted = [...hard].sort((a, b) => a - b);
  return sorted.reduce((min, day, i) => {
    const next = sorted[(i + 1) % sorted.length] as number;
    const gap = (next - day + 7) % 7 || 7;
    return Math.min(min, gap);
  }, 7);
}

function compareLex(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const diff = (a[i] as number) - (b[i] as number);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

interface Candidate {
  readonly roles: Record<Weekday, Role>;
  readonly gap: number;
  readonly runGap: number; // smallest gap between run days, scored only when spreading
  readonly qualityDays: number[];
  readonly runDays: number[];
}

function isBetter(a: Candidate, b: Candidate): boolean {
  if (a.gap !== b.gap) return a.gap > b.gap;
  if (a.runGap !== b.runGap) return a.runGap > b.runGap;
  const byQuality = compareLex(a.qualityDays, b.qualityDays);
  if (byQuality !== 0) return byQuality < 0;
  return compareLex(a.runDays, b.runDays) < 0;
}

function bestLayout(input: WeekLayoutInput, quality: number): Record<Weekday, Role> | undefined {
  const fixed = input.fixed ?? {};
  const forced = new Map<Weekday, Role>();
  const raceWeek = Object.values(fixed).includes('race');
  const blocked = new Set<Weekday>();
  for (const day of WEEKDAYS) {
    const role = fixed[day];
    if (role === 'rest') blocked.add(day);
    else if (role !== undefined) forced.set(day, role);
  }
  const hasLong = !raceWeek && input.longRun !== false;
  if (hasLong && !forced.has(input.longRunDay)) forced.set(input.longRunDay, 'long');

  const pool = input.availableDays.filter((d) => !forced.has(d) && !blocked.has(d));
  const forcedQuality = [...forced.values()].filter((r) => r === 'quality').length;
  const extraQuality = Math.max(0, quality - forcedQuality);
  let best: Candidate | undefined;

  for (const picked of combinations(pool, input.runs - forced.size)) {
    for (const qualityPick of combinations(picked, extraQuality)) {
      const roles = Object.fromEntries(WEEKDAYS.map((d) => [d, 'rest'])) as Record<Weekday, Role>;
      for (const d of picked) roles[d] = qualityPick.includes(d) ? 'quality' : 'easy';
      for (const [d, role] of forced) roles[d] = role;

      const isHard = (d: Weekday) => isHardRole(roles[d]);
      // Across the week edge: no hard Monday after a hard Sunday, unless Monday is fixed
      const afterHard = input.previousSunday !== undefined && isHardRole(input.previousSunday);
      if (afterHard && isHard('mon') && !forced.has('mon')) continue;
      const hard = WEEKDAYS.filter(isHard).map(index);
      // Sunday and Monday count as adjacent, as the week repeats
      const legal = WEEKDAYS.every((d, i) => {
        if (!isHard(d)) return true;
        const next = WEEKDAYS[(i + 1) % 7] as Weekday;
        return !isHard(next);
      });
      if (!legal) continue;

      // No extra score for the day after the long run: adjacency already rejects a hard day there
      const candidate: Candidate = {
        roles,
        gap: minCircularGap(hard),
        runGap: input.spread
          ? minCircularGap(WEEKDAYS.filter((d) => roles[d] !== 'rest').map(index))
          : 0,
        qualityDays: WEEKDAYS.filter((d) => roles[d] === 'quality').map(index),
        runDays: WEEKDAYS.filter((d) => roles[d] !== 'rest').map(index),
      };
      if (!best || isBetter(candidate, best)) best = candidate;
    }
  }
  return best?.roles;
}

function validateFixed(input: WeekLayoutInput): void {
  const fixed = input.fixed ?? {};
  const entries = Object.entries(fixed) as [Weekday, Role][];
  if (!entries.some(([, role]) => role === 'race') && input.longRun !== false) {
    const clash = entries.find(
      ([day, role]) =>
        (role === 'long') !== (day === input.longRunDay) &&
        (role === 'long' || day === input.longRunDay),
    );
    if (clash) {
      throw new InvalidRequestError(
        'runner.longRunDay',
        `Fixed ${clash[1]} on ${clash[0]} conflicts with the long run on ${input.longRunDay}`,
        { code: 'no-layout', params: { runs: input.runs } },
      );
    }
  }
  const forcedRuns = entries.filter(([, role]) => role !== 'rest').length;
  if (forcedRuns > input.runs) {
    throw new InvalidRequestError(
      'runner.runsPerWeek',
      `${forcedRuns} fixed run days exceed ${input.runs} runs a week`,
      { code: 'no-layout', params: { runs: input.runs } },
    );
  }
}

export function layoutWeek(input: WeekLayoutInput): {
  roles: Record<Weekday, Role>;
  reasons: UnscopedReason[];
} {
  validateFixed(input);
  for (let quality = input.quality; quality >= 0; quality--) {
    const roles = bestLayout(input, quality);
    if (roles) {
      const reasons: UnscopedReason[] =
        quality < input.quality
          ? [{ code: 'QUALITY_REDUCED', params: { from: input.quality, to: quality } }]
          : [];
      return { roles, reasons };
    }
  }
  throw new InvalidRequestError(
    'runner.availableDays',
    `No legal arrangement of ${input.runs} runs on the available days`,
    { code: 'no-layout', params: { runs: input.runs } },
  );
}
