import { bestEfforts } from './bests.js';
import { RECORD_DISTANCES_M, RECORD_FLOOR_S } from './tables.js';
import type { RunSummary, TrackPoint } from './types.js';

export type RecordRun = Pick<
  RunSummary,
  'id' | 'date' | 'location' | 'distanceM' | 'movingS' | 'hasTrack' | 'bests'
>;
export interface DistanceRecord<T> {
  readonly distanceM: number;
  readonly best?: { readonly timeS: number; readonly run: T };
}
export interface PersonalRecords<T> {
  readonly distances: readonly DistanceRecord<T>[]; // one per RECORD_DISTANCES_M, in order
  readonly longest?: T;
}

// A run without a track has no best efforts: it counts for a distance it covers within this
const NO_TRACK_TOLERANCE = 1.02;

// Faster on average than the world record over the longest record distance the run covers
// (1K for shorter runs) is a GPS glitch or a ride saved as a run
function plausible(run: RecordRun): boolean {
  if (run.movingS <= 0) return false;
  const i = Math.max(0, RECORD_DISTANCES_M.filter((d) => d <= run.distanceM).length - 1);
  const d = RECORD_DISTANCES_M[i] as number;
  return run.distanceM / run.movingS <= d / (RECORD_FLOOR_S[i] as number);
}

function candidateTime(run: RecordRun, distanceM: number, floorS: number): number | undefined {
  if (run.location === 'indoor') return undefined;
  const times = run.hasTrack
    ? run.bests.filter((b) => b.distanceM === distanceM).map((b) => b.timeS)
    : run.distanceM >= distanceM && run.distanceM <= NO_TRACK_TOLERANCE * distanceM
      ? [run.movingS]
      : [];
  const valid = times.filter((t) => t >= floorS);
  return valid.length > 0 ? Math.min(...valid) : undefined;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byDateThenId = (a: RecordRun, b: RecordRun) => compare(a.date, b.date) || compare(a.id, b.id);

// Runs must already be counted (countedRuns)
export function personalRecords<T extends RecordRun>(runs: readonly T[]): PersonalRecords<T> {
  const valid = runs.filter(plausible);
  const distances = RECORD_DISTANCES_M.map((distanceM, i): DistanceRecord<T> => {
    let best: { timeS: number; run: T } | undefined;
    for (const run of valid) {
      const timeS = candidateTime(run, distanceM, RECORD_FLOOR_S[i] as number);
      if (timeS === undefined) continue;
      if (
        !best ||
        timeS < best.timeS ||
        (timeS === best.timeS && byDateThenId(run, best.run) < 0)
      ) {
        best = { timeS, run };
      }
    }
    return best ? { distanceM, best } : { distanceM };
  });
  const longest = valid.reduce<T | undefined>(
    (acc, run) =>
      !acc ||
      run.distanceM > acc.distanceM ||
      (run.distanceM === acc.distanceM && byDateThenId(run, acc) < 0)
        ? run
        : acc,
    undefined,
  );
  return longest ? { distances, longest } : { distances };
}

export interface RunBestEffort {
  readonly distanceM: number;
  readonly timeS: number;
  readonly record: boolean; // this run holds the all-time best for the distance
}

// An indoor track is the watch's estimate, while the run's distance may have been corrected to the
// treadmill's in the app that saved it (Runna's are 8-16 % longer). The track is scaled to the run's
// distance when it is within this fraction of it and still counting in the last part of the run
const INDOOR_SCALE_LIMIT = 0.25;
const INDOOR_COUNTING_UNTIL = 0.95;

function indoorTrack(run: RecordRun, track: readonly TrackPoint[]): readonly TrackPoint[] {
  const last = track[track.length - 1];
  if (!last || last.d <= 0) return [];
  if (Math.abs(last.d / run.distanceM - 1) > INDOOR_SCALE_LIMIT) return [];
  let lastGrowthT = 0;
  for (let i = 1; i < track.length; i++) {
    const p = track[i] as TrackPoint;
    if (p.d > (track[i - 1] as TrackPoint).d) lastGrowthT = p.t;
  }
  if (lastGrowthT < INDOOR_COUNTING_UNTIL * last.t) return [];
  const scale = run.distanceM / last.d;
  return track.map((p) => ({ ...p, d: p.d * scale }));
}

// The best efforts to show on a run's page, shortest first, with Records' checks. An indoor run's are
// found in its track (distance from the wrist) and are never records; without records, none is marked
export function runBestEfforts<T extends RecordRun>(
  run: T,
  track: readonly TrackPoint[],
  records?: PersonalRecords<T>,
): RunBestEffort[] {
  if (!run.hasTrack || !plausible(run)) return [];
  const indoor = run.location === 'indoor';
  const bests = indoor ? bestEfforts(indoorTrack(run, track)) : run.bests;
  return RECORD_DISTANCES_M.flatMap((distanceM, i) => {
    const timeS = bests.find((b) => b.distanceM === distanceM)?.timeS;
    if (timeS === undefined || timeS < (RECORD_FLOOR_S[i] as number)) return [];
    const record = !indoor && records?.distances[i]?.best?.run.id === run.id;
    return [{ distanceM, timeS, record }];
  });
}
