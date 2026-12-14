import { InvalidRequestError } from './errors.js';
import { pacedReps } from './log.js';
import { isoDate } from './operations.js';
import { repVerdict } from './pacecheck.js';
import { checkedSteps } from './recording.js';
import {
  EFFORT_RANGE,
  HR_SAMPLE_RANGE,
  MAX_RECORDED_STEPS,
  MAX_RUN_ID_LENGTH,
  MAX_TRACK_POINTS,
  OUTDOOR_REP_TOLERANCE_KPH,
  REP_TOLERANCE_KPH,
} from './tables.js';
import type {
  PlannedRep,
  RepResult,
  RunPlanned,
  RunRecord,
  RunSession,
  SessionLog,
  Split,
  TrackPoint,
  ZoneLimits,
} from './types.js';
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

const MIN_REMAINDER_M = 10;

function meanHr(points: readonly TrackPoint[], after: number, upTo: number): number | undefined {
  const hrs = points
    .filter((p) => p.t > after && p.t <= upTo && p.hr !== undefined)
    .map((p) => p.hr as number);
  return hrs.length === 0 ? undefined : Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length);
}

export function kmSplits(track: readonly TrackPoint[]): Split[] {
  const last = track[track.length - 1];
  if (!last) return [];
  // Time at each full-km boundary, interpolated between the points around it.
  const boundaries: number[] = [];
  for (let i = 1; i < track.length && boundaries.length < Math.floor(last.d / 1000); i++) {
    const a = track[i - 1] as TrackPoint;
    const b = track[i] as TrackPoint;
    const target = (boundaries.length + 1) * 1000;
    if (b.d < target) continue;
    boundaries.push(a.t + ((b.t - a.t) * (target - a.d)) / (b.d - a.d));
    i--; // the same pair may cross more than one boundary
  }
  const edges = [{ t: -Infinity, at: 0 }, ...boundaries.map((t, i) => ({ t, at: (i + 1) * 1000 }))];
  const remainderM = last.d - boundaries.length * 1000;
  if (remainderM >= MIN_REMAINDER_M) edges.push({ t: last.t, at: last.d });
  const splits: Split[] = [];
  for (let k = 1; k < edges.length; k++) {
    const from = edges[k - 1] as (typeof edges)[number];
    const to = edges[k] as (typeof edges)[number];
    const distanceM = to.at - from.at;
    const movingS = to.t - (k === 1 ? 0 : from.t);
    const paceS = Math.round(movingS / (distanceM / 1000));
    const previous = splits[k - 2];
    const avgHr = meanHr(track, from.t, to.t);
    splits.push({
      km: k,
      distanceM,
      movingS,
      paceS,
      ...(previous && { deltaS: previous.paceS - paceS }),
      ...(avgHr !== undefined && { avgHr }),
    });
  }
  return splits;
}

export function hrSummary(track: readonly TrackPoint[]): { avg: number; max: number } | undefined {
  const hrs = track.flatMap((p) => (p.hr === undefined ? [] : [p.hr]));
  if (hrs.length === 0) return undefined;
  return {
    avg: Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length),
    max: Math.max(...hrs),
  };
}

export function timeInZones(
  track: readonly TrackPoint[],
  limits: ZoneLimits,
): [number, number, number, number, number] {
  const seconds: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  // Each point closes the interval since the previous point, or since the start for the first.
  let previousT = 0;
  for (const point of track) {
    const intervalS = point.t - previousT;
    previousT = point.t;
    if (point.hr === undefined) continue;
    const zone = limits.findIndex((upper) => (point.hr as number) <= upper);
    const index = zone === -1 ? 4 : zone;
    seconds[index] = (seconds[index] ?? 0) + intervalS;
  }
  return seconds;
}

export function plannedSnapshot(session: RunSession, log: SessionLog | undefined): RunPlanned {
  return {
    sessionName: session.name,
    where: log?.where ?? 'outdoors',
    reps: pacedReps(session).map((rep, i): PlannedRep => ({
      band: rep.band,
      ...(log?.repKph?.[i] !== undefined && { kph: log.repKph[i] }),
    })),
  };
}

export function withRepKph(
  record: RunRecord,
  repKph: readonly number[],
  where: 'treadmill' | 'outdoors',
): RunRecord {
  const { planned } = record;
  if (!planned) fail('repKph', 'the run has no planned snapshot');
  if (repKph.length !== planned.reps.length) {
    fail('repKph', `must have ${planned.reps.length} speeds, one per paced rep`);
  }
  return {
    ...record,
    planned: {
      ...planned,
      where,
      reps: planned.reps.map((r, i) => ({ ...r, kph: repKph[i] as number })),
    },
  };
}

export function repResults(planned: RunPlanned): RepResult[] {
  const tolerance = planned.where === 'treadmill' ? REP_TOLERANCE_KPH : OUTDOOR_REP_TOLERANCE_KPH;
  return planned.reps.map((r) =>
    r.kph === undefined
      ? { band: r.band }
      : { ...r, verdict: repVerdict(r.kph, r.band, tolerance) },
  );
}

// Rounded seconds per km; undefined under 10 m or with no moving time.
export function averagePaceS(run: Pick<RunRecord, 'distanceM' | 'movingS'>): number | undefined {
  if (run.distanceM < 10 || run.movingS <= 0) return undefined;
  return Math.round(run.movingS / (run.distanceM / 1000));
}
