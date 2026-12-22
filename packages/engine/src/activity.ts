import { bestEfforts } from './bests.js';
import { isInstant } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { RUN_NAME_IDS } from './library.js';
import { pacedBands } from './log.js';
import { isoDate } from './operations.js';
import { repTolerance, repVerdict } from './pacecheck.js';
import { checkedSteps } from './recording.js';
import {
  EFFORT_RANGE,
  HR_SAMPLE_RANGE,
  MAX_CLIMB_M,
  MAX_RECORDED_STEPS,
  MAX_RESULT_TIME_S,
  MAX_RUN_ID_LENGTH,
  MAX_SOURCE_LENGTH,
  MAX_TRACK_POINTS,
  RECORD_DISTANCES_M,
} from './tables.js';
import type {
  BestEffort,
  DistanceUnit,
  PlannedRep,
  RepResult,
  RunPlanned,
  RunRecord,
  RunSession,
  RunSource,
  RunSummary,
  SessionLog,
  ShapeBar,
  Split,
  TrackPoint,
  ZoneLimits,
} from './types.js';
import { metresPer } from './units.js';
import { array, bool, int, num, object, oneOf } from './validate.js';

function fail(field: string, message: string): never {
  throw new InvalidRequestError(field, message);
}

export function text(v: unknown, path: string, maxLength: number): string {
  if (typeof v !== 'string' || v.length === 0) fail(path, 'must be a non-empty string');
  if (v.length > maxLength) fail(path, `must be at most ${maxLength} characters`);
  return v;
}

export function instant(v: unknown, path: string): number {
  if (typeof v !== 'string' || !isInstant(v)) fail(path, 'must be an ISO instant');
  return Date.parse(v);
}

export function checkTrack(v: unknown, path: string): TrackPoint[] {
  let prev: TrackPoint | undefined;
  return array(v, path, MAX_TRACK_POINTS).map((x, i) => {
    const p = `${path}[${i}]`;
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

function checkedPlanned(v: unknown, path: string): RunPlanned {
  const planned = object(v, path, ['nameId', 'where', 'reps', 'repUnit', 'shape']);
  const reps = array(planned.reps, `${path}.reps`, MAX_RECORDED_STEPS).map((x, i) => {
    const p = `${path}.reps[${i}]`;
    const rep = object(x, p, ['band', 'kph']);
    const band = object(rep.band, `${p}.band`, ['minKph', 'maxKph']);
    const minKph = num(band.minKph, `${p}.band.minKph`, 0, Infinity, true);
    const maxKph = num(band.maxKph, `${p}.band.maxKph`, 0, Infinity, true);
    if (minKph >= maxKph) fail(`${p}.band`, 'minKph must be below maxKph');
    const kph = rep.kph === undefined ? undefined : num(rep.kph, `${p}.kph`, 0, Infinity, true);
    return { band: { minKph, maxKph }, ...(kph !== undefined && { kph }) } satisfies PlannedRep;
  });
  const where = oneOf(planned.where, `${path}.where`, ['treadmill', 'outdoors'] as const);
  const repUnit =
    planned.repUnit === undefined
      ? undefined
      : oneOf(planned.repUnit, `${path}.repUnit`, ['mi'] as const);
  if (repUnit !== undefined && (where !== 'treadmill' || reps.every((r) => r.kph === undefined)))
    fail(`${path}.repUnit`, 'is only for speeds typed on a treadmill');
  return {
    nameId: oneOf(planned.nameId, `${path}.nameId`, RUN_NAME_IDS),
    where,
    reps,
    ...(repUnit !== undefined && { repUnit }),
    ...(planned.shape !== undefined && { shape: checkedShape(planned.shape, `${path}.shape`) }),
  };
}

function checkedShape(v: unknown, path: string): ShapeBar[] {
  const bars = array(v, path, MAX_RECORDED_STEPS).map((x, i): ShapeBar => {
    const p = `${path}[${i}]`;
    const bar = object(x, p, ['weight', 'effort', 'rest']);
    return {
      weight: num(bar.weight, `${p}.weight`, 0, MAX_RESULT_TIME_S, true),
      effort: int(bar.effort, `${p}.effort`, 1, 5) as ShapeBar['effort'],
      rest: bool(bar.rest, `${p}.rest`),
    };
  });
  if (bars.length === 0) fail(path, 'must have at least one step');
  return bars;
}

const RUN_FIELDS = [
  'id',
  'source',
  'start',
  'end',
  'date',
  'location',
  'distanceM',
  'movingS',
  'elapsedS',
  'ascentM',
  'descentM',
  'effort',
  'steps',
  'planned',
] as const;

// Apple's own apps report the device name as their source name, so it is not kept
export function isAppleSource(bundleId: string): boolean {
  return bundleId.startsWith('com.apple.');
}

// The source as a record keeps it, clipped so a long one cannot lose the record
export function sourceOf({ bundleId, name }: { bundleId: string; name: string }): RunSource {
  const kept = { bundleId: bundleId.slice(0, MAX_SOURCE_LENGTH) };
  if (isAppleSource(bundleId)) return kept;
  const printable = name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  return { ...kept, app: (printable || bundleId).slice(0, MAX_SOURCE_LENGTH) };
}

export function checkedSource(v: unknown, path: string): RunSource {
  const s = object(v, path, ['bundleId', 'app']);
  const bundleId = text(s.bundleId, `${path}.bundleId`, MAX_SOURCE_LENGTH);
  if (!isAppleSource(bundleId)) {
    return { bundleId, app: text(s.app, `${path}.app`, MAX_SOURCE_LENGTH) };
  }
  if (s.app !== undefined) fail(`${path}.app`, "is not for Apple's own apps");
  return { bundleId };
}

// The fields a record and its summary share
function checkedRunFields(r: Record<string, unknown>, path: string): Omit<RunRecord, 'track'> {
  const id = text(r.id, `${path}.id`, MAX_RUN_ID_LENGTH);
  const source = checkedSource(r.source, `${path}.source`);
  const start = instant(r.start, `${path}.start`);
  if (instant(r.end, `${path}.end`) < start) fail(`${path}.end`, 'must not be before the start');
  const date = isoDate(r.date, `${path}.date`);
  const location = oneOf(r.location, `${path}.location`, ['outdoor', 'indoor'] as const);
  const distanceM = num(r.distanceM, `${path}.distanceM`, 0, Infinity);
  const elapsedS = num(r.elapsedS, `${path}.elapsedS`, 0, Infinity);
  const movingS = num(r.movingS, `${path}.movingS`, 0, elapsedS);
  const ascentM =
    r.ascentM === undefined ? undefined : num(r.ascentM, `${path}.ascentM`, 0, MAX_CLIMB_M);
  const descentM =
    r.descentM === undefined ? undefined : num(r.descentM, `${path}.descentM`, 0, MAX_CLIMB_M);
  const effort =
    r.effort === undefined
      ? undefined
      : int(r.effort, `${path}.effort`, EFFORT_RANGE.min, EFFORT_RANGE.max);
  const steps = r.steps === undefined ? undefined : checkedSteps(r.steps, `${path}.steps`);
  const planned =
    r.planned === undefined ? undefined : checkedPlanned(r.planned, `${path}.planned`);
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
    ...(ascentM !== undefined && { ascentM }),
    ...(descentM !== undefined && { descentM }),
    ...(effort !== undefined && { effort }),
    ...(steps !== undefined && { steps }),
    ...(planned !== undefined && { planned }),
  };
}

export function checkRunRecord(v: unknown): RunRecord {
  const r = object(v, 'run', [...RUN_FIELDS, 'track']);
  return { ...checkedRunFields(r, 'run'), track: checkTrack(r.track, 'run.track') };
}

export function checkRunSummary(v: unknown): RunSummary {
  const r = object(v, 'summary', [...RUN_FIELDS, 'hasTrack', 'bests']);
  if (typeof r.hasTrack !== 'boolean') fail('summary.hasTrack', 'must be a boolean');
  const bests = array(r.bests, 'summary.bests', RECORD_DISTANCES_M.length).map(
    (x, i): BestEffort => {
      const p = `summary.bests[${i}]`;
      const b = object(x, p, ['distanceM', 'timeS']);
      const distanceM = num(b.distanceM, `${p}.distanceM`, 0, Infinity);
      if (!RECORD_DISTANCES_M.includes(distanceM))
        fail(`${p}.distanceM`, 'must be a record distance');
      return { distanceM, timeS: num(b.timeS, `${p}.timeS`, 0, Infinity, true) };
    },
  );
  return {
    ...checkedRunFields(r, 'summary'),
    hasTrack: r.hasTrack,
    bests,
  };
}

export function summarize(record: RunRecord): RunSummary {
  const { track, ...rest } = record;
  return {
    ...rest,
    hasTrack: track.length > 0,
    bests: record.location === 'outdoor' ? bestEfforts(track) : [],
  };
}

// Seconds per km, rounded so the pace shown in the unit is in whole seconds
function unitPaceS(movingS: number, distanceM: number, unit: DistanceUnit): number {
  const unitM = metresPer(unit);
  return Math.round(movingS / (distanceM / unitM)) * (1000 / unitM);
}

const MIN_REMAINDER_M = 10;

function meanHr(points: readonly TrackPoint[], after: number, upTo: number): number | undefined {
  const hrs = points
    .filter((p) => p.t > after && p.t <= upTo && p.hr !== undefined)
    .map((p) => p.hr as number);
  return hrs.length === 0 ? undefined : Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length);
}

export function unitSplits(track: readonly TrackPoint[], unit: DistanceUnit): Split[] {
  const unitM = metresPer(unit);
  const last = track[track.length - 1];
  if (!last) return [];
  // Time at each full km or mile, interpolated between the points around it.
  const boundaries: number[] = [];
  for (let i = 1; i < track.length && boundaries.length < Math.floor(last.d / unitM); i++) {
    const a = track[i - 1] as TrackPoint;
    const b = track[i] as TrackPoint;
    const target = (boundaries.length + 1) * unitM;
    if (b.d < target) continue;
    boundaries.push(a.t + ((b.t - a.t) * (target - a.d)) / (b.d - a.d));
    i--; // the same pair may cross more than one boundary
  }
  const edges = [
    { t: -Infinity, at: 0 },
    ...boundaries.map((t, i) => ({ t, at: (i + 1) * unitM })),
  ];
  const remainderM = last.d - boundaries.length * unitM;
  if (remainderM >= MIN_REMAINDER_M) edges.push({ t: last.t, at: last.d });
  const splits: Split[] = [];
  for (let k = 1; k < edges.length; k++) {
    const from = edges[k - 1] as (typeof edges)[number];
    const to = edges[k] as (typeof edges)[number];
    const distanceM = to.at - from.at;
    const movingS = to.t - (k === 1 ? 0 : from.t);
    const paceS = unitPaceS(movingS, distanceM, unit);
    const previous = splits[k - 2];
    const avgHr = meanHr(track, from.t, to.t);
    splits.push({
      index: k,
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
    nameId: session.nameId,
    where: log?.where ?? 'outdoors',
    reps: pacedBands(session).map((band, i): PlannedRep => ({
      band,
      ...(log?.repKph?.[i] !== undefined && { kph: log.repKph[i] }),
    })),
    ...(log?.repUnit !== undefined && { repUnit: log.repUnit }),
  };
}

export function withRepKph<T extends Pick<RunRecord, 'planned'>>(
  record: T,
  repKph: readonly number[],
  where: 'treadmill' | 'outdoors',
  repUnit?: 'mi',
): T {
  const { planned } = record;
  if (!planned) fail('repKph', 'the run has no planned snapshot');
  if (repKph.length !== planned.reps.length) {
    const count = planned.reps.length;
    throw new InvalidRequestError('repKph', `must have ${count} speeds, one per paced rep`, {
      code: 'rep-speeds-count',
      params: { count },
    });
  }
  if (repUnit !== undefined && where !== 'treadmill') {
    fail('repUnit', 'is only for speeds typed on a treadmill');
  }
  // The old speeds' unit goes with them
  const rest = Object.fromEntries(Object.entries(planned).filter(([k]) => k !== 'repUnit')) as Omit<
    RunPlanned,
    'repUnit'
  >;
  return {
    ...record,
    planned: {
      ...rest,
      where,
      reps: planned.reps.map((r, i) => ({ ...r, kph: repKph[i] as number })),
      ...(repUnit !== undefined && { repUnit }),
    },
  };
}

export function repResults(planned: RunPlanned): RepResult[] {
  const tolerance = repTolerance(planned.where, planned.repUnit);
  return planned.reps.map((r) =>
    r.kph === undefined
      ? { band: r.band }
      : { ...r, verdict: repVerdict(r.kph, r.band, tolerance) },
  );
}

// Seconds per km, whole in the unit; undefined under 10 m or with no moving time.
export function averagePaceS(
  run: Pick<RunRecord, 'distanceM' | 'movingS'>,
  unit: DistanceUnit,
): number | undefined {
  if (run.distanceM < 10 || run.movingS <= 0) return undefined;
  return unitPaceS(run.movingS, run.distanceM, unit);
}
