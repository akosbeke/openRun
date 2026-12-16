import {
  EngineError,
  InvalidRequestError,
  generatePlan,
  validateRequest,
  withUnit,
} from '@openrun/engine';
import type { Distance, DistanceUnit, Plan, PlanRequest } from '@openrun/engine';
import { formatDate, formatDistance } from './format';

const IDS = [
  'benchmark',
  'runWalkFirstTimer',
  'beginner5k',
  'half205Hilly',
  'marathon315',
  'firstMarathonInjury',
  'baseOpenEnded',
  'recoveryAfterMarathon',
] as const;

export type FixtureId = (typeof IDS)[number];

export type Loaded = { request: PlanRequest; plan: Plan };

export type Generated = ({ ok: true } & Loaded) | { ok: false; message: string };

const DISTANCE_LABELS = { '5k': '5K', '10k': '10K', half: 'Half', marathon: 'Marathon' } as const;

function distanceLabel(d: Distance, unit: DistanceUnit): string {
  return typeof d === 'string' ? DISTANCE_LABELS[d] : formatDistance(d.customM, unit);
}

export function describeRequest(r: PlanRequest, unit: DistanceUnit): string {
  const level = `level ${r.runner.level}`;
  switch (r.kind) {
    case 'race': {
      const { date, distance } = r.race;
      const year = date.slice(0, 4);
      return `Race · ${distanceLabel(distance, unit)} · ${formatDate(date, 'short')} ${year} · ${level}`;
    }
    case 'runWalk':
      return `Run/walk · ${level}`;
    case 'base': {
      const length = r.base.weeks === undefined ? 'open-ended' : `${r.base.weeks} weeks`;
      return `Base · ${length} · ${level}`;
    }
    case 'recovery':
      return `Recovery · after ${distanceLabel(r.recoveringFrom.distance, unit).toLowerCase()} · ${level}`;
  }
}

const files = import.meta.glob<unknown>('../../../engine/fixtures/*.json', {
  eager: true,
  import: 'default',
});

export const FIXTURES: readonly { id: FixtureId; request: PlanRequest }[] = IDS.map((id) => {
  const file = files[`../../../engine/fixtures/${id}.json`];
  if (file === undefined) throw new Error(`Missing fixture file: ${id}.json`);
  return { id, request: file as PlanRequest };
});

export function generateFromJson(json: string, unit: DistanceUnit): Generated {
  let parsed: PlanRequest;
  try {
    parsed = JSON.parse(json) as PlanRequest;
  } catch (e) {
    if (e instanceof SyntaxError) return { ok: false, message: `Not valid JSON: ${e.message}` };
    throw e;
  }
  try {
    const request = withUnit(validateRequest(parsed), unit);
    return { ok: true, request, plan: generatePlan(request) };
  } catch (e) {
    if (e instanceof InvalidRequestError) {
      return { ok: false, message: e.field === '' ? e.message : `${e.field}: ${e.message}` };
    }
    if (e instanceof EngineError) return { ok: false, message: e.message };
    throw e;
  }
}
