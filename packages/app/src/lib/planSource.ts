import { EngineError, InvalidRequestError, generatePlan } from '@openrun/engine';
import type { Plan, PlanRequest } from '@openrun/engine';
import { formatDate, formatKm } from './format';

export type FixtureId =
  | 'benchmark'
  | 'runWalkFirstTimer'
  | 'beginner5k'
  | 'half205Hilly'
  | 'marathon315'
  | 'firstMarathonInjury'
  | 'baseOpenEnded'
  | 'recoveryAfterMarathon';

export type Generated =
  { ok: true; request: PlanRequest; plan: Plan } | { ok: false; message: string };

export const STORAGE_KEY = 'openrun.request';

const DISTANCE_LABELS = { '5k': '5K', '10k': '10K', half: 'Half', marathon: 'Marathon' } as const;

function distanceLabel(d: Extract<PlanRequest, { kind: 'race' }>['race']['distance']): string {
  return typeof d === 'string' ? DISTANCE_LABELS[d] : formatKm(d.customM);
}

export function describeRequest(r: PlanRequest): string {
  const level = `level ${r.runner.level}`;
  switch (r.kind) {
    case 'race': {
      const { date, distance } = r.race;
      const year = date.slice(0, 4);
      return `Race · ${distanceLabel(distance)} · ${formatDate(date, 'short')} ${year} · ${level}`;
    }
    case 'runWalk':
      return `Run/walk · ${level}`;
    case 'base': {
      const length = r.base.weeks === undefined ? 'open-ended' : `${r.base.weeks} weeks`;
      return `Base · ${length} · ${level}`;
    }
    case 'recovery':
      return `Recovery · after ${distanceLabel(r.recoveringFrom.distance).toLowerCase()} · ${level}`;
  }
}

const IDS: readonly FixtureId[] = [
  'benchmark',
  'runWalkFirstTimer',
  'beginner5k',
  'half205Hilly',
  'marathon315',
  'firstMarathonInjury',
  'baseOpenEnded',
  'recoveryAfterMarathon',
];

const files = import.meta.glob<unknown>('../../../engine/fixtures/*.json', {
  eager: true,
  import: 'default',
});

export const FIXTURES: readonly { id: FixtureId; request: PlanRequest; summary: string }[] =
  IDS.map((id) => {
    const file = files[`../../../engine/fixtures/${id}.json`];
    if (file === undefined) throw new Error(`Missing fixture file: ${id}.json`);
    const request = file as PlanRequest;
    return { id, request, summary: describeRequest(request) };
  });

export function generateFromJson(json: string): Generated {
  try {
    const request = JSON.parse(json) as PlanRequest;
    return { ok: true, request, plan: generatePlan(request) };
  } catch (e) {
    if (e instanceof SyntaxError) return { ok: false, message: `Not valid JSON: ${e.message}` };
    if (e instanceof InvalidRequestError) {
      return { ok: false, message: e.field === '' ? e.message : `${e.field}: ${e.message}` };
    }
    if (e instanceof EngineError) return { ok: false, message: e.message };
    throw e;
  }
}

const benchmark = () => {
  const request = FIXTURES[0]?.request;
  if (!request) throw new Error('No benchmark fixture');
  const g = generateFromJson(JSON.stringify(request));
  if (!g.ok) throw new Error(`Benchmark fixture is invalid: ${g.message}`);
  return g;
};

export function loadRequest(storage: Pick<Storage, 'getItem'>): {
  request: PlanRequest;
  plan: Plan;
  fellBack: boolean;
} {
  const stored = storage.getItem(STORAGE_KEY);
  if (stored !== null) {
    const g = generateFromJson(stored);
    if (g.ok) return { request: g.request, plan: g.plan, fellBack: false };
  }
  const { request, plan } = benchmark();
  return { request, plan, fellBack: stored !== null };
}

export function saveRequest(storage: Pick<Storage, 'setItem'>, r: PlanRequest): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(r));
}
