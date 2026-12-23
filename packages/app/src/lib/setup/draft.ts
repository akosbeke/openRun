import type {
  Distance,
  Fitness,
  IsoDate,
  Level,
  PlanKind,
  PlanRequest,
  RaceResult,
  StrengthPrefs,
  Style,
  Weekday,
} from '@plansays/engine';
import type { SetupStep } from '@plansays/text';

export const SETUP_STEPS = [
  'kind',
  'race',
  'base',
  'recovery',
  'you',
  'week',
  'fitness',
  'runWalk',
  'start',
  'strength',
  'style',
  'preview',
] as const satisfies readonly SetupStep[];

// A result before its date is known: requestToDraft drops dates so a new plan asks again
export interface DraftResult {
  readonly distanceM: number;
  readonly timeS: number;
  readonly date?: IsoDate;
}

// next: the plan lined up to follow the current one
export interface SetupDraft {
  readonly v: 1;
  readonly mode: 'first' | 'new' | 'next';
  readonly kind?: PlanKind;
  readonly race?: {
    readonly name?: string;
    readonly date?: IsoDate;
    readonly distance?: Distance;
    readonly elevation?: 'flat' | 'rolling' | 'hilly';
    // null: the typed text is not a time, which holds the step back
    readonly goalTimeS?: number | null;
  };
  readonly base?: { readonly ceilingKm?: number; readonly weeks?: number | 'open' };
  readonly recovery?: { readonly distance?: Distance; readonly date?: IsoDate };
  readonly you?: {
    readonly level?: Level;
    readonly injuryHistory?: boolean;
    readonly injuryNotes?: string;
    readonly age?: number;
  };
  readonly week?: {
    readonly runsPerWeek?: number;
    readonly availableDays?: readonly Weekday[];
    readonly longRunDay?: Weekday;
  };
  readonly fitness?: {
    readonly result?: DraftResult | 'none';
    readonly longer?: DraftResult;
    readonly weeklyVolumeKm?: number;
    readonly longestRunKm?: number;
  };
  readonly runWalk?: { readonly minutes?: number };
  readonly startDate?: IsoDate;
  readonly strength?: Partial<StrengthPrefs> & { readonly mode?: 'off' | 'checklist' };
  readonly style?: Style;
}

export class IncompleteDraftError extends Error {
  constructor(readonly step: SetupStep) {
    super(`The setup draft is missing the ${step} step`);
    this.name = 'IncompleteDraftError';
  }
}

export function emptyDraft(mode: SetupDraft['mode']): SetupDraft {
  return { v: 1, mode };
}

// A resumed draft takes its mode from whether a plan is stored ('first' or 'new'), keeping a next
// plan while one is. A next plan starts on fixedStart when given; another start date that has
// passed is dropped, and so is today's for a next plan, which starts tomorrow at the earliest
export function resumeDraft(
  stored: SetupDraft | undefined,
  mode: 'first' | 'new',
  today: IsoDate,
  fixedStart?: IsoDate,
): SetupDraft {
  if (stored === undefined) return emptyDraft(mode);
  const resumed = mode === 'new' && stored.mode === 'next' ? 'next' : mode;
  const { goalTimeS, ...race } = stored.race ?? {};
  // A goal time that was not a time is not kept, so the field remounts empty and does not block
  const withoutBadGoal = goalTimeS === null ? { ...stored, race } : stored;
  const { startDate, ...rest } = withoutBadGoal;
  if (resumed === 'next' && fixedStart !== undefined) {
    return { ...rest, mode: resumed, startDate: fixedStart };
  }
  const passed =
    startDate !== undefined && (resumed === 'next' ? startDate <= today : startDate < today);
  return passed ? { ...rest, mode: resumed } : { ...withoutBadGoal, mode: resumed };
}

function need<T>(value: T | undefined, step: SetupStep): T {
  if (value === undefined) throw new IncompleteDraftError(step);
  return value;
}

function trimmed(text: string | undefined): string | undefined {
  const t = text?.trim();
  return t === undefined || t === '' ? undefined : t;
}

function toResult(r: DraftResult): RaceResult {
  return { distanceM: r.distanceM, timeS: r.timeS, date: need(r.date, 'fitness') };
}

type Common = Omit<Extract<PlanRequest, { kind: 'runWalk' }>, 'kind'>;

// Reads only the kind's own answers, so answers left from another kind are ignored
function kindFields(d: SetupDraft, kind: PlanKind): (common: Common) => PlanRequest {
  switch (kind) {
    case 'race': {
      const date = need(d.race?.date, 'race');
      const distance = need(d.race?.distance, 'race');
      const elevation = need(d.race?.elevation, 'race');
      const name = trimmed(d.race?.name);
      const goalTimeS = d.race?.goalTimeS ?? undefined;
      return (c) => ({
        ...c,
        kind,
        race: {
          date,
          distance,
          elevation,
          ...(name !== undefined && { name }),
          ...(goalTimeS !== undefined && { goalTimeS }),
        },
      });
    }
    case 'runWalk':
      return (c) => ({ ...c, kind });
    case 'base': {
      const ceilingKm = need(d.base?.ceilingKm, 'base');
      const weeks = need(d.base?.weeks, 'base');
      return (c) => ({ ...c, kind, base: { ceilingKm, ...(weeks !== 'open' && { weeks }) } });
    }
    case 'recovery': {
      const distance = need(d.recovery?.distance, 'recovery');
      const date = need(d.recovery?.date, 'recovery');
      return (c) => ({ ...c, kind, recoveringFrom: { distance, date } });
    }
  }
}

function fitnessFrom(f: SetupDraft['fitness']): Fitness {
  const main = need(f?.result, 'fitness');
  const results =
    main === 'none' ? [] : [toResult(main), ...(f?.longer ? [toResult(f.longer)] : [])];
  return {
    results,
    ...(f?.weeklyVolumeKm !== undefined && { weeklyVolumeKm: f.weeklyVolumeKm }),
    ...(f?.longestRunKm !== undefined && { longestRunKm: f.longestRunKm }),
  };
}

// The engine validates every field, so a plan without strength still carries valid choices
const STRENGTH_OFF: StrengthPrefs = {
  enabled: false,
  sessionsPerWeek: 0,
  availableDays: [],
  legDay: 'withHardRuns',
  focus: 'overall',
  minutes: 45,
  equipment: 'gym',
};

function strengthFrom(s: SetupDraft['strength']): StrengthPrefs {
  if (need(s?.mode, 'strength') === 'off') return STRENGTH_OFF;
  const sessionsPerWeek = need(s?.sessionsPerWeek, 'strength');
  const availableDays = need(s?.availableDays, 'strength');
  if (availableDays.length < sessionsPerWeek) throw new IncompleteDraftError('strength');
  return {
    enabled: true,
    sessionsPerWeek,
    availableDays,
    legDay: need(s?.legDay, 'strength'),
    focus: need(s?.focus, 'strength'),
    minutes: need(s?.minutes, 'strength'),
    equipment: need(s?.equipment, 'strength'),
  };
}

export function draftToRequest(d: SetupDraft): PlanRequest {
  const kind = need(d.kind, 'kind');
  const withKind = kindFields(d, kind);

  const level = need(d.you?.level, 'you');
  const injuryHistory = need(d.you?.injuryHistory, 'you');
  const injuryNotes = injuryHistory ? trimmed(d.you?.injuryNotes) : undefined;

  const runsPerWeek = need(d.week?.runsPerWeek, 'week');
  const availableDays = need(d.week?.availableDays, 'week');
  const longRunDay = need(d.week?.longRunDay, 'week');

  const minutes = kind === 'runWalk' ? need(d.runWalk?.minutes, 'runWalk') : undefined;
  const fitness = kind === 'runWalk' ? { results: [] } : fitnessFrom(d.fitness);

  const startDate = need(d.startDate, 'start');

  const strength = strengthFrom(d.strength);
  const style = need(d.style, 'style');

  return withKind({
    startDate,
    runner: {
      level,
      runsPerWeek,
      availableDays,
      longRunDay,
      injuryHistory,
      ...(injuryNotes !== undefined && { injuryNotes }),
      ...(d.you?.age !== undefined && { age: d.you.age }),
      ...(minutes !== undefined && { canRunContinuouslyMinutes: minutes }),
    },
    fitness,
    style,
    strength,
  });
}

function dropDate(r: RaceResult): DraftResult {
  return { distanceM: r.distanceM, timeS: r.timeS };
}

export function requestToDraft(r: PlanRequest): SetupDraft {
  const { runner, fitness, strength } = r;
  const [main, longer] = fitness.results;
  const kindAnswers = (): Partial<SetupDraft> => {
    switch (r.kind) {
      case 'race':
        return {
          race: {
            distance: r.race.distance,
            elevation: r.race.elevation,
            ...(r.race.name !== undefined && { name: r.race.name }),
            ...(r.race.goalTimeS !== undefined && { goalTimeS: r.race.goalTimeS }),
          },
        };
      case 'runWalk':
        return {};
      case 'base':
        return { base: { ceilingKm: r.base.ceilingKm, weeks: r.base.weeks ?? 'open' } };
      case 'recovery':
        return { recovery: { distance: r.recoveringFrom.distance } };
    }
  };
  return {
    v: 1,
    mode: 'new',
    kind: r.kind,
    ...kindAnswers(),
    you: {
      level: runner.level,
      injuryHistory: runner.injuryHistory,
      ...(runner.injuryNotes !== undefined && { injuryNotes: runner.injuryNotes }),
      ...(runner.age !== undefined && { age: runner.age }),
    },
    week: {
      runsPerWeek: runner.runsPerWeek,
      availableDays: runner.availableDays,
      longRunDay: runner.longRunDay,
    },
    fitness: {
      result: main ? dropDate(main) : 'none',
      ...(longer && { longer: dropDate(longer) }),
      ...(fitness.weeklyVolumeKm !== undefined && { weeklyVolumeKm: fitness.weeklyVolumeKm }),
      ...(fitness.longestRunKm !== undefined && { longestRunKm: fitness.longestRunKm }),
    },
    ...(runner.canRunContinuouslyMinutes !== undefined && {
      runWalk: { minutes: runner.canRunContinuouslyMinutes },
    }),
    strength: strength.enabled ? { mode: 'checklist', ...strength } : { mode: 'off' },
    style: r.style,
  };
}
