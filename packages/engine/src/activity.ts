import { InvalidRequestError } from './errors.js';
import { isoDate } from './operations.js';
import { checkedSteps } from './recording.js';
import {
  EFFORT_RANGE,
  HR_SAMPLE_RANGE,
  MAX_RECORDED_STEPS,
  MAX_RUN_ID_LENGTH,
  MAX_TRACK_POINTS,
} from './tables.js';
import type { PlannedRep, RunPlanned, RunRecord, TrackPoint } from './types.js';
import { array, int, num, object, oneOf } from './validate.js';

function fail(field: string, message: string): never {
  throw new InvalidRequestError(field, message);
}

function text(v: unknown, path: string, maxLength: number): string {
  if (typeof v !== 'string' || v.length === 0) fail(path, 'must be a non-empty string');
  if (v.length > maxLength) fail(path, `must be at most ${maxLength} characters`);
  return v;
}

function instant(v: unknown, path: string): number {
  if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) fail(path, 'must be an ISO instant');
  return Date.parse(v);
}

function checkedTrack(v: unknown): TrackPoint[] {
  let prev: TrackPoint | undefined;
  return array(v, 'run.track', MAX_TRACK_POINTS).map((x, i) => {
    const p = `run.track[${i}]`;
    const point = object(x, p, ['t', 'd', 'hr']);
    const t = num(point.t, `${p}.t`, prev?.t ?? 0, Infinity);
    const d = num(point.d, `${p}.d`, prev?.d ?? 0, Infinity);
    const hr =
      point.hr === undefined
        ? undefined
        : num(point.hr, `${p}.hr`, HR_SAMPLE_RANGE.min, HR_SAMPLE_RANGE.max);
    prev = { t, d };
    return { t, d, ...(hr !== undefined && { hr }) };
  });
}

function checkedPlanned(v: unknown): RunPlanned {
  const planned = object(v, 'run.planned', ['sessionName', 'where', 'reps']);
  const reps = array(planned.reps, 'run.planned.reps', MAX_RECORDED_STEPS).map((x, i) => {
    const p = `run.planned.reps[${i}]`;
    const rep = object(x, p, ['band', 'kph']);
    const band = object(rep.band, `${p}.band`, ['minKph', 'maxKph']);
    const minKph = num(band.minKph, `${p}.band.minKph`, 0, Infinity, true);
    const maxKph = num(band.maxKph, `${p}.band.maxKph`, 0, Infinity, true);
    if (minKph >= maxKph) fail(`${p}.band`, 'minKph must be below maxKph');
    const kph = rep.kph === undefined ? undefined : num(rep.kph, `${p}.kph`, 0, Infinity, true);
    return { band: { minKph, maxKph }, ...(kph !== undefined && { kph }) } satisfies PlannedRep;
  });
  return {
    sessionName: text(planned.sessionName, 'run.planned.sessionName', MAX_RUN_ID_LENGTH),
    where: oneOf(planned.where, 'run.planned.where', ['treadmill', 'outdoors'] as const),
    reps,
  };
}

export function checkRunRecord(v: unknown): RunRecord {
  const r = object(v, 'run', [
    'id',
    'source',
    'start',
    'end',
    'date',
    'location',
    'distanceM',
    'movingS',
    'elapsedS',
    'effort',
    'steps',
    'planned',
    'track',
  ]);
  const id = text(r.id, 'run.id', MAX_RUN_ID_LENGTH);
  const source = oneOf(r.source, 'run.source', ['appleWatch'] as const);
  const start = instant(r.start, 'run.start');
  if (instant(r.end, 'run.end') < start) fail('run.end', 'must not be before the start');
  const date = isoDate(r.date, 'run.date');
  const location = oneOf(r.location, 'run.location', ['outdoor', 'indoor'] as const);
  const distanceM = num(r.distanceM, 'run.distanceM', 0, Infinity);
  const elapsedS = num(r.elapsedS, 'run.elapsedS', 0, Infinity);
  const movingS = num(r.movingS, 'run.movingS', 0, elapsedS);
  const effort =
    r.effort === undefined
      ? undefined
      : int(r.effort, 'run.effort', EFFORT_RANGE.min, EFFORT_RANGE.max);
  const steps = r.steps === undefined ? undefined : checkedSteps(r.steps, 'run.steps');
  const planned = r.planned === undefined ? undefined : checkedPlanned(r.planned);
  return {
    id,
    source,
    start: r.start as string,
    end: r.end as string,
    date,
    location,
    distanceM,
    movingS,
    elapsedS,
    ...(effort !== undefined && { effort }),
    ...(steps !== undefined && { steps }),
    ...(planned !== undefined && { planned }),
    track: checkedTrack(r.track),
  };
}
