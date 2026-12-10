import { WEEKDAYS } from './dates.js';
import { InvalidRequestError } from './errors.js';
import type { Level, PhaseName, Reason, Style, Weekday } from './types.js';

export type DayRole = 'long' | 'quality' | 'easy' | 'rest';
type Role = DayRole | 'race';

export interface WeekLayoutInput {
  readonly availableDays: readonly Weekday[];
  readonly runs: number;
  readonly longRunDay: Weekday;
  readonly quality: number;
  readonly fixed?: Partial<Record<Weekday, Role>>;
}

const EASY_PHASES: readonly PhaseName[] = ['base', 'runWalk', 'leadIn', 'recovery'];

export function qualityCount(input: {
  difficulty: Style['difficulty'];
  level: Level;
  runsPerWeek: number;
  phase: PhaseName;
  isCutback: boolean;
  weekNumber: number;
  maxQuality: number;
}): number {
  if (EASY_PHASES.includes(input.phase)) return 0;
  const twoInOddWeeks =
    input.difficulty === 'challenging' || (input.difficulty === 'balanced' && input.level >= 4);
  const wanted =
    input.phase === 'taper' || input.isCutback || !twoInOddWeeks || input.weekNumber % 2 === 0
      ? 1
      : 2;
  return Math.min(wanted, input.maxQuality, input.runsPerWeek <= 3 ? 1 : Infinity);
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
  readonly qualityDays: number[];
  readonly runDays: number[];
}

function isBetter(a: Candidate, b: Candidate): boolean {
  if (a.gap !== b.gap) return a.gap > b.gap;
  const byQuality = compareLex(a.qualityDays, b.qualityDays);
  if (byQuality !== 0) return byQuality < 0;
  return compareLex(a.runDays, b.runDays) < 0;
}

function bestLayout(input: WeekLayoutInput, quality: number): Record<Weekday, Role> | undefined {
  const fixed = input.fixed ?? {};
  const forced = new Map<Weekday, Role>();
  const blocked = new Set<Weekday>();
  for (const day of WEEKDAYS) {
    const role = fixed[day];
    if (role === 'rest') blocked.add(day);
    else if (role !== undefined) forced.set(day, role);
  }
  const raceWeek = [...forced.values()].includes('race');
  if (!raceWeek && !forced.has(input.longRunDay)) {
    if (blocked.has(input.longRunDay)) return undefined;
    forced.set(input.longRunDay, 'long');
  }

  const pool = input.availableDays.filter((d) => !forced.has(d) && !blocked.has(d));
  const forcedQuality = [...forced.values()].filter((r) => r === 'quality').length;
  const extraQuality = Math.max(0, quality - forcedQuality);
  let best: Candidate | undefined;

  for (const picked of combinations(pool, input.runs - forced.size)) {
    for (const qualityPick of combinations(picked, extraQuality)) {
      const roles = Object.fromEntries(WEEKDAYS.map((d) => [d, 'rest'])) as Record<Weekday, Role>;
      for (const d of picked) roles[d] = qualityPick.includes(d) ? 'quality' : 'easy';
      for (const [d, role] of forced) roles[d] = role;

      const isHard = (d: Weekday) => ['long', 'quality', 'race'].includes(roles[d]);
      const hard = WEEKDAYS.filter(isHard).map(index);
      const legal = WEEKDAYS.every((d, i) => {
        if (!isHard(d)) return true;
        const next = WEEKDAYS[(i + 1) % 7] as Weekday;
        return !isHard(next) && !(roles[next] === 'long' && roles[d] === 'quality');
      });
      if (!legal) continue;

      const candidate: Candidate = {
        roles,
        gap: minCircularGap(hard),
        qualityDays: WEEKDAYS.filter((d) => roles[d] === 'quality').map(index),
        runDays: WEEKDAYS.filter((d) => roles[d] !== 'rest').map(index),
      };
      if (!best || isBetter(candidate, best)) best = candidate;
    }
  }
  return best?.roles;
}

export function layoutWeek(input: WeekLayoutInput): {
  roles: Record<Weekday, Role>;
  reasons: Reason[];
} {
  for (let quality = input.quality; quality >= 0; quality--) {
    const roles = bestLayout(input, quality);
    if (roles) {
      const reasons: Reason[] =
        quality < input.quality
          ? [{ code: 'QUALITY_REDUCED', params: { from: input.quality, to: quality } }]
          : [];
      return { roles, reasons };
    }
  }
  throw new InvalidRequestError(
    'runner.availableDays',
    `No legal arrangement of ${input.runs} runs on the available days`,
  );
}
