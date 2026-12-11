import { WEEKDAYS, addDays } from './dates.js';
import type { UnscopedReason } from './reasons.js';
import { isHardRole } from './skeleton.js';
import type { Role } from './skeleton.js';
import { sessionId } from './steps.js';
import {
  STRENGTH_CHECKLISTS,
  STRENGTH_CORE_ONLY_PHASES,
  STRENGTH_DOWNGRADED_MINUTES,
  STRENGTH_INTENSITY_BY_PHASE,
  STRENGTH_INTENSITY_ORDER,
  STRENGTH_MIN_HARD_GAP_DAYS,
  STRENGTH_TYPES_BY_FOCUS,
} from './tables.js';
import type { StrengthIntensity, StrengthType } from './tables.js';
import type {
  IsoDate,
  PhaseName,
  Reason,
  StrengthPlacement,
  StrengthMinutes,
  StrengthPrefs,
  StrengthSession,
  Weekday,
} from './types.js';

export interface StrengthInput {
  readonly roles: Record<Weekday, Role>;
  readonly nextWeekFirstHard: Weekday | undefined;
  readonly prevWeekLastRole: Role | undefined;
  readonly prefs: StrengthPrefs;
  readonly phase: PhaseName;
  readonly isCutback: boolean;
  readonly isRaceWeek: boolean;
  readonly weekStart: IsoDate;
}

const index = (d: Weekday): number => WEEKDAYS.indexOf(d);
const isLower = (type: StrengthType): boolean => type === 'lower' || type === 'full';

function sessionIntensity(phase: PhaseName, isCutback: boolean): StrengthIntensity {
  const base = STRENGTH_INTENSITY_ORDER.indexOf(STRENGTH_INTENSITY_BY_PHASE[phase]);
  const step = isCutback ? Math.max(0, base - 1) : base;
  return STRENGTH_INTENSITY_ORDER[step] as StrengthIntensity;
}

function placementReason(type: StrengthType, role: Role): StrengthPlacement {
  if (role === 'quality') return isLower(type) ? 'withHardRun' : 'qualityDay';
  return role === 'rest' ? 'restDay' : 'easyDay';
}

export function strengthSession(
  date: IsoDate,
  type: StrengthType,
  intensity: StrengthIntensity,
  minutes: StrengthMinutes,
  slot: 'A' | 'B',
  why: Reason[],
): StrengthSession {
  return {
    kind: 'strength',
    id: sessionId(date, 'strength', 1),
    date,
    type,
    intensity,
    minutes,
    slot,
    checklist: STRENGTH_CHECKLISTS[type][intensity],
    why,
  };
}

export function placeStrength(input: StrengthInput): {
  sessions: StrengthSession[];
  reasons: UnscopedReason[];
} {
  const { prefs, roles } = input;
  if (!prefs.enabled || prefs.sessionsPerWeek === 0) return { sessions: [], reasons: [] };

  const strengthDays = WEEKDAYS.filter((d) => prefs.availableDays.includes(d));
  const used = new Set<Weekday>();
  const placed: {
    day: Weekday;
    type: StrengthType;
    intensity: StrengthIntensity;
    minutes: StrengthMinutes;
    role: Role;
  }[] = [];
  const reasons: UnscopedReason[] = [];

  const daysToNextHard = (day: Weekday): number => {
    const next = WEEKDAYS.findIndex((d, i) => i > index(day) && isHardRole(roles[d]));
    if (next >= 0) return next - index(day);
    if (input.nextWeekFirstHard) return 7 - index(day) + index(input.nextWeekFirstHard);
    return Infinity;
  };
  const afterLongRun = (day: Weekday): boolean =>
    (index(day) === 0 ? input.prevWeekLastRole : roles[WEEKDAYS[index(day) - 1] as Weekday]) ===
    'long';
  // The day after a race is for rest, never strength
  const afterRace = (day: Weekday): boolean =>
    index(day) > 0 && roles[WEEKDAYS[index(day) - 1] as Weekday] === 'race';
  const free = (day: Weekday): boolean => !used.has(day) && !afterRace(day);

  // Light lower is exempt from the hard-day gap but never follows the long run
  const lowerLegal = (day: Weekday, intensity: StrengthIntensity): boolean =>
    free(day) &&
    !afterLongRun(day) &&
    (intensity === 'light' || daysToNextHard(day) >= STRENGTH_MIN_HARD_GAP_DAYS);

  const byRole = (order: readonly Role[]): Weekday[] =>
    order.flatMap((role) => strengthDays.filter((d) => free(d) && roles[d] === role));

  // A week without a quality day places lower work as if legs went on separate days
  const withHardRuns =
    prefs.legDay === 'withHardRuns' && WEEKDAYS.some((d) => roles[d] === 'quality');
  const lowerCandidates = (): Weekday[] =>
    withHardRuns
      ? strengthDays
          .filter((d) => roles[d] === 'quality')
          .sort((a, b) => daysToNextHard(b) - daysToNextHard(a) || index(a) - index(b))
      : strengthDays.filter((d) => roles[d] === 'easy' || roles[d] === 'rest');

  const place = (
    type: StrengthType,
    intensity: StrengthIntensity,
    minutes: StrengthMinutes,
    day: Weekday,
  ): void => {
    used.add(day);
    placed.push({ day, type, intensity, minutes, role: roles[day] });
  };

  const placeFree = (
    type: StrengthType,
    level: StrengthIntensity,
    minutes: StrengthMinutes,
    aimed?: Weekday,
  ): boolean => {
    const day = aimed && free(aimed) ? aimed : byRole(['rest', 'easy', 'quality'])[0];
    if (!day) return false;
    place(type, level, minutes, day);
    return true;
  };

  const base = sessionIntensity(input.phase, input.isCutback);
  const coreOnly = input.isRaceWeek || STRENGTH_CORE_ONLY_PHASES.includes(input.phase);
  const wanted = STRENGTH_TYPES_BY_FOCUS[prefs.focus][prefs.sessionsPerWeek].map((type) => {
    const downgraded = coreOnly && isLower(type);
    return {
      type: downgraded ? ('core' as const) : type,
      level: coreOnly ? ('light' as const) : base,
      minutes: downgraded ? STRENGTH_DOWNGRADED_MINUTES : prefs.minutes,
      original: type,
    };
  });
  for (const { type, original } of wanted) {
    if (type !== original) {
      reasons.push({
        code: 'STRENGTH_DOWNGRADED',
        params: {
          from: { type: original, intensity: base },
          to: { type: 'core', intensity: 'light' },
        },
      });
    }
  }
  const ofKind = (pick: (t: StrengthType) => boolean) => wanted.filter((w) => pick(w.type));

  for (const { type, level, minutes } of ofKind(isLower)) {
    const candidates = lowerCandidates();
    const day = candidates.find((d) => lowerLegal(d, level));
    if (day) {
      place(type, level, minutes, day);
    } else if (placeFree('core', level, STRENGTH_DOWNGRADED_MINUTES, candidates[0])) {
      reasons.push({
        code: 'STRENGTH_DOWNGRADED',
        params: {
          from: { type, intensity: level },
          to: { type: 'core', intensity: level },
        },
      });
    } else {
      reasons.push({ code: 'STRENGTH_DROPPED', params: { type } });
    }
  }
  for (const kind of ['upper', 'core'] as const) {
    for (const { type, level, minutes } of ofKind((t) => t === kind)) {
      if (!placeFree(type, level, minutes))
        reasons.push({ code: 'STRENGTH_DROPPED', params: { type } });
    }
  }

  const seen = new Set<StrengthType>();
  const sessions = placed
    .sort((a, b) => index(a.day) - index(b.day))
    .map(({ day, type, intensity, minutes, role }): StrengthSession => {
      const date = addDays(input.weekStart, index(day));
      const slot = seen.has(type) ? 'B' : 'A';
      seen.add(type);
      return strengthSession(date, type, intensity, minutes, slot, [
        { code: 'STRENGTH_PLACEMENT', params: { type, reason: placementReason(type, role) } },
      ]);
    });
  return { sessions, reasons };
}
