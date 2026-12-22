import { InvalidRequestError } from './errors.js';
import { EARLY_LONG_RUN_WEEKS, HILLY_QUALITY_EVERY, QUALITY_PURPOSE_ROTATION } from './tables.js';
import type { DayRole } from './skeleton.js';
import { MILE_M } from './units.js';
import type {
  DistanceUnit,
  Level,
  PhaseName,
  Purpose,
  Reason,
  RunNameId,
  StandardDistance,
  TemplateId,
} from './types.js';

export type TemplateParams =
  | {
      kind: 'reps';
      repM?: number; // fixed rep distance in metres
      repS?: number; // fixed rep time in seconds
      count: [number, number]; // [min, max] reps
      recoverS: number;
      recoverWalk: boolean;
    }
  | { kind: 'ladder'; repsM: readonly number[]; recoverS: number; recoverWalk: boolean }
  | {
      kind: 'blockThenReps'; // threshold block followed by short interval reps
      blockS: [number, number];
      repS: number;
      count: [number, number];
      recoverS: number;
    }
  | { kind: 'continuous'; mainS: [number, number] } // [min, max] seconds of the main block
  | { kind: 'mixed'; segments: { zone: 'E' | 'M' | 'T' | 'I' | 'R'; share: number }[] }
  | {
      kind: 'easyWithReps';
      repS: number;
      count: [number, number];
      recoverS: number;
      zone: 'R' | 'I' | 'effort';
    }
  | { kind: 'none' };

export interface Template {
  id: TemplateId;
  name: string;
  purpose: Purpose;
  zone: 'E' | 'M' | 'T' | 'I' | 'R' | 'effort' | 'test'; // hardest zone in the session
  quality: boolean;
  phases: readonly PhaseName[];
  distances: readonly StandardDistance[] | 'all';
  minLevel: Level;
  role: DayRole | 'race';
  params: TemplateParams;
}

export interface SelectInput {
  role: 'quality' | 'long';
  phase: PhaseName;
  distance?: StandardDistance;
  level: Level;
  elevation: 'flat' | 'rolling' | 'hilly';
  planBy: 'time' | 'distance';
  isCutback: boolean;
  weekNumber: number;
  history: readonly TemplateId[]; // earlier picks for this role, oldest first
}

const ALL_PHASES: readonly PhaseName[] = [
  'leadIn',
  'runWalk',
  'base',
  'build',
  'peak',
  'taper',
  'recovery',
];
const BUILD_PEAK: readonly PhaseName[] = ['build', 'peak'];
const HILL_FIRST: readonly TemplateId[] = ['hill-repeats', 'hill-sprints'];
const NEVER_SELECTED: readonly TemplateId[] = ['time-trial-5k', 'run-walk'];

function reps(
  repM: number | undefined,
  repS: number | undefined,
  count: [number, number],
  recoverS: number,
  recoverWalk = true,
): TemplateParams {
  return {
    kind: 'reps',
    ...(repM === undefined ? {} : { repM }),
    ...(repS === undefined ? {} : { repS }),
    count,
    recoverS,
    recoverWalk,
  };
}

export const LIBRARY: readonly Template[] = [
  {
    id: 'easy',
    name: 'Easy run',
    purpose: 'aerobic',
    zone: 'E',
    quality: false,
    phases: ALL_PHASES,
    distances: 'all',
    minLevel: 1,
    role: 'easy',
    params: { kind: 'none' },
  },
  {
    id: 'recovery-run',
    name: 'Recovery run',
    purpose: 'recovery',
    zone: 'E',
    quality: false,
    phases: ['recovery', 'taper'],
    distances: 'all',
    minLevel: 1,
    role: 'easy',
    params: { kind: 'none' },
  },
  {
    id: 'easy-strides',
    name: 'Easy run with strides',
    purpose: 'speed',
    zone: 'R',
    quality: false,
    phases: ['base', 'build'],
    distances: 'all',
    minLevel: 2,
    role: 'easy',
    params: { kind: 'easyWithReps', repS: 20, count: [4, 8], recoverS: 60, zone: 'R' },
  },
  {
    id: 'fartlek-light',
    name: 'Light fartlek',
    purpose: 'aerobic',
    zone: 'effort',
    quality: false,
    phases: ['base'],
    distances: 'all',
    minLevel: 1,
    role: 'easy',
    params: { kind: 'easyWithReps', repS: 60, count: [4, 8], recoverS: 90, zone: 'effort' },
  },
  {
    id: 'hill-sprints',
    name: 'Short hill sprints',
    purpose: 'speed',
    zone: 'R',
    quality: false,
    phases: ['base', 'build'],
    distances: 'all',
    minLevel: 2,
    role: 'easy',
    params: { kind: 'easyWithReps', repS: 10, count: [4, 8], recoverS: 90, zone: 'R' },
  },
  {
    id: 'fartlek-structured',
    name: 'Structured fartlek',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: ['build'],
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: reps(undefined, 120, [5, 10], 90, false),
  },
  {
    id: 'hill-repeats',
    name: 'Hill repeats',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 2,
    role: 'quality',
    params: reps(undefined, 90, [5, 10], 120),
  },
  {
    id: 'reps-200',
    name: '200 m reps',
    purpose: 'speed',
    zone: 'R',
    quality: true,
    phases: BUILD_PEAK,
    distances: ['5k', '10k'],
    minLevel: 3,
    role: 'quality',
    params: reps(200, undefined, [8, 16], 90),
  },
  {
    id: 'reps-400',
    name: '400 m reps',
    purpose: 'speed',
    zone: 'R',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 3,
    role: 'quality',
    params: reps(400, undefined, [6, 12], 150),
  },
  {
    id: 'intervals-800',
    name: '800 m intervals',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 3,
    role: 'quality',
    params: reps(800, undefined, [4, 8], 120),
  },
  {
    id: 'intervals-1000',
    name: 'Kilometre intervals',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 3,
    role: 'quality',
    params: reps(1000, undefined, [3, 6], 120),
  },
  {
    id: 'intervals-1200',
    name: '1200 m intervals',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 4,
    role: 'quality',
    params: reps(1200, undefined, [3, 5], 120),
  },
  {
    id: 'intervals-3min',
    name: 'Three-minute intervals',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 2,
    role: 'quality',
    params: reps(undefined, 180, [4, 6], 120),
  },
  {
    id: 'pyramid',
    name: 'Pyramid',
    purpose: 'vo2max',
    zone: 'I',
    quality: true,
    phases: ['peak'],
    distances: 'all',
    minLevel: 4,
    role: 'quality',
    params: { kind: 'ladder', repsM: [400, 800, 1200, 800, 400], recoverS: 120, recoverWalk: true },
  },
  {
    id: 'cruise-1k',
    name: 'Cruise kilometres',
    purpose: 'threshold',
    zone: 'T',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: reps(1000, undefined, [3, 6], 60),
  },
  {
    id: 'cruise-2k',
    name: 'Cruise 2 km',
    purpose: 'threshold',
    zone: 'T',
    quality: true,
    phases: BUILD_PEAK,
    distances: ['half', 'marathon'],
    minLevel: 3,
    role: 'quality',
    params: reps(2000, undefined, [2, 4], 90),
  },
  {
    id: 'tempo-continuous',
    name: 'Continuous tempo',
    purpose: 'threshold',
    zone: 'T',
    quality: true,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: { kind: 'continuous', mainS: [1200, 2400] },
  },
  {
    id: 'tempo-split',
    name: 'Split tempo',
    purpose: 'threshold',
    zone: 'T',
    quality: true,
    phases: ['build'],
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: reps(undefined, 600, [2, 4], 120),
  },
  {
    id: 'threshold-speed',
    name: 'Threshold, then speed',
    purpose: 'raceSpecific',
    zone: 'I',
    quality: true,
    phases: ['peak'],
    distances: ['5k', '10k'],
    minLevel: 4,
    role: 'quality',
    params: { kind: 'blockThenReps', blockS: [600, 1200], repS: 60, count: [3, 6], recoverS: 60 },
  },
  {
    id: 'progression',
    name: 'Progression run',
    purpose: 'threshold',
    zone: 'T',
    quality: true,
    phases: ['build'],
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: {
      kind: 'mixed',
      segments: [
        { zone: 'E', share: 0.5 },
        { zone: 'M', share: 0.3 },
        { zone: 'T', share: 0.2 },
      ],
    },
  },
  {
    id: 'marathon-pace',
    name: 'Marathon-pace run',
    purpose: 'raceSpecific',
    zone: 'M',
    quality: true,
    phases: BUILD_PEAK,
    distances: ['marathon'],
    minLevel: 3,
    role: 'quality',
    params: { kind: 'continuous', mainS: [2400, 6000] },
  },
  {
    id: 'long-easy',
    name: 'Long run',
    purpose: 'endurance',
    zone: 'E',
    quality: false,
    phases: ALL_PHASES,
    distances: 'all',
    minLevel: 1,
    role: 'long',
    params: { kind: 'none' },
  },
  {
    id: 'long-progressive',
    name: 'Progressive long run',
    purpose: 'endurance',
    zone: 'M',
    quality: false,
    phases: BUILD_PEAK,
    distances: 'all',
    minLevel: 2,
    role: 'long',
    params: {
      kind: 'mixed',
      segments: [
        { zone: 'E', share: 0.75 },
        { zone: 'M', share: 0.25 },
      ],
    },
  },
  {
    id: 'long-fast-finish',
    name: 'Long run, fast finish',
    purpose: 'raceSpecific',
    zone: 'T',
    quality: false,
    phases: ['peak'],
    distances: ['10k', 'half'],
    minLevel: 3,
    role: 'long',
    params: {
      kind: 'mixed',
      segments: [
        { zone: 'E', share: 0.87 },
        { zone: 'T', share: 0.13 },
      ],
    },
  },
  {
    id: 'long-mp-blocks',
    name: 'Long run with marathon-pace blocks',
    purpose: 'raceSpecific',
    zone: 'M',
    quality: false,
    phases: BUILD_PEAK,
    distances: ['half', 'marathon'],
    minLevel: 3,
    role: 'long',
    params: {
      kind: 'mixed',
      segments: [
        { zone: 'E', share: 0.6 },
        { zone: 'M', share: 0.4 },
      ],
    },
  },
  {
    id: 'time-trial-5k',
    name: '5K time trial',
    purpose: 'test',
    zone: 'test',
    quality: true,
    phases: ALL_PHASES,
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: { kind: 'none' },
  },
  {
    id: 'sharpener',
    name: 'Race-week sharpener',
    purpose: 'speed',
    zone: 'I',
    quality: true,
    phases: ['taper'],
    distances: 'all',
    minLevel: 1,
    role: 'quality',
    params: reps(undefined, 60, [4, 6], 90),
  },
  {
    id: 'run-walk',
    name: 'Run/walk',
    purpose: 'aerobic',
    zone: 'effort',
    quality: false,
    phases: ['runWalk'],
    distances: 'all',
    minLevel: 1,
    role: 'easy',
    params: { kind: 'none' },
  },
];

export function getTemplate(id: TemplateId): Template {
  const template = LIBRARY.find((t) => t.id === id);
  if (!template) throw new InvalidRequestError('templateId', `Unknown template "${id}"`);
  return template;
}

// Metric-named templates, restated for a plan in miles; the template id never changes
const MILE_VARIANTS: Partial<
  Record<TemplateId, { nameId: RunNameId; changes: Partial<Pick<Template, 'name' | 'params'>> }>
> = {
  'cruise-1k': {
    nameId: 'cruise-1mi',
    changes: { name: 'Cruise miles', params: reps(MILE_M, undefined, [2, 4], 60) },
  },
  'cruise-2k': {
    nameId: 'cruise-1.5mi',
    changes: { name: 'Cruise 1.5 miles', params: reps(1.5 * MILE_M, undefined, [2, 3], 90) },
  },
  'intervals-1000': { nameId: 'intervals-1000m', changes: { name: '1000 m intervals' } },
};

const mileVariant = (id: TemplateId, unit: DistanceUnit) =>
  unit === 'mi' ? MILE_VARIANTS[id] : undefined;

export function inUnit(template: Template, unit: DistanceUnit): Template {
  const variant = mileVariant(template.id, unit);
  return variant ? { ...template, ...variant.changes } : template;
}

export function runNameId(templateId: TemplateId, unit: DistanceUnit): RunNameId {
  return mileVariant(templateId, unit)?.nameId ?? templateId;
}

// Carries the unit only when it renames the session, so other reasons are the same in both units
export function sessionPurpose(template: Template, unit: DistanceUnit): Reason {
  return {
    code: 'SESSION_PURPOSE',
    params: {
      templateId: template.id,
      purpose: template.purpose,
      ...(inUnit(template, unit) !== template && { unit }),
    },
  };
}

// Ladders and rep sessions defined only by distance have no time form
function lacksTimeForm(t: Template): boolean {
  const p = t.params;
  return p.kind === 'ladder' || (p.kind === 'reps' && p.repM !== undefined && p.repS === undefined);
}

// Templates a role could use for this runner and phase, before rotation
export function candidatesFor(input: Omit<SelectInput, 'history'>): Template[] {
  return LIBRARY.filter(
    (t) =>
      t.role === input.role &&
      !NEVER_SELECTED.includes(t.id) &&
      t.phases.includes(input.phase) &&
      t.minLevel <= input.level &&
      (t.distances === 'all' ||
        (input.distance !== undefined && t.distances.includes(input.distance))) &&
      !(input.planBy === 'time' && lacksTimeForm(t)),
  );
}

function orderCandidates(candidates: Template[], input: SelectInput): Template[] {
  if (input.role === 'quality' && input.elevation !== 'flat') {
    return [
      ...candidates.filter((t) => HILL_FIRST.includes(t.id)),
      ...candidates.filter((t) => !HILL_FIRST.includes(t.id)),
    ];
  }
  if (input.role === 'long') {
    // Plain long run is the fallback; variants come first so loaded weeks rotate through them
    return [
      ...candidates.filter((t) => t.id !== 'long-easy'),
      ...candidates.filter((t) => t.id === 'long-easy'),
    ];
  }
  return candidates;
}

// Purposes in the order the next quality slot should try them
function rotatedPurposes(input: SelectInput): readonly Purpose[] {
  const order = QUALITY_PURPOSE_ROTATION[input.phase];
  if (!order)
    throw new InvalidRequestError('phase', `Phase "${input.phase}" has no quality sessions`);
  const lastId = input.history.at(-1);
  // A last purpose outside this phase's order (e.g. from the previous phase) starts the walk at the top
  const start = lastId === undefined ? 0 : order.indexOf(getTemplate(lastId).purpose) + 1;
  return [...order.slice(start), ...order.slice(0, start)];
}

function pickFrom(ordered: Template[], history: readonly TemplateId[]): Template | undefined {
  const unused = ordered.find((t) => !history.includes(t.id));
  if (unused) return unused;
  // All used: take the one whose latest use is oldest
  const [first] = ordered;
  const lastUse = (t: Template) => history.lastIndexOf(t.id);
  return first && ordered.reduce((best, t) => (lastUse(t) < lastUse(best) ? t : best), first);
}

// History holds only this plan's quality picks, and only build and peak have them before taper
function hillTurn(input: SelectInput): boolean {
  return (
    input.role === 'quality' &&
    input.elevation === 'hilly' &&
    (input.phase === 'build' || input.phase === 'peak') &&
    (input.history.length + 1) % HILLY_QUALITY_EVERY === 0
  );
}

export function selectTemplate(input: SelectInput): Template {
  let candidates = candidatesFor(input);
  if (
    input.role === 'long' &&
    (input.isCutback || input.weekNumber <= EARLY_LONG_RUN_WEEKS || input.phase === 'base')
  ) {
    candidates = candidates.filter((t) => t.id === 'long-easy');
  }
  const hillPick = hillTurn(input) && candidates.find((t) => HILL_FIRST.includes(t.id));
  if (hillPick) return hillPick;
  const groups =
    input.role === 'quality'
      ? rotatedPurposes(input).map((p) =>
          orderCandidates(
            candidates.filter((t) => t.purpose === p),
            input,
          ),
        )
      : [orderCandidates(candidates, input)];
  // Prefer the first purpose that still has an unused session, else reuse within the first non-empty one
  const group =
    groups.find((g) => g.some((t) => !input.history.includes(t.id))) ??
    groups.find((g) => g.length > 0);
  const picked = group && pickFrom(group, input.history);
  if (!picked) {
    throw new InvalidRequestError(
      'phase',
      `No ${input.role} session fits phase "${input.phase}" for this runner`,
    );
  }
  return picked;
}
