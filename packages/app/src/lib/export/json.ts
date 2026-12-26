import type { RunSummary, TrackPoint } from '@plansays/engine';
import { loadTrack } from '../runStore';
import type { TrackStore } from '../trackStore';
import type { ExportSnapshot, Missing } from './collect';

export const EXPORT_FORMAT = 'plansays-export';
// In files up to app version 1.0.1, which stay readable
export const OLD_EXPORT_FORMAT = 'openrun-export';
// Every change to the format bumps this, also an added optional field
export const EXPORT_VERSION = 7;

export type ExportContext = {
  readonly snapshot: ExportSnapshot;
  readonly tracks: Pick<TrackStore, 'read'>;
  onMissing(missing: Missing): void; // called for each gap found while writing
};

// The run's track; empty, with onMissing called, when a run that has a track can't be read
export async function trackOf(
  run: RunSummary,
  context: ExportContext,
): Promise<readonly TrackPoint[]> {
  if (!run.hasTrack) return [];
  try {
    const track = await loadTrack(context.tracks, run.id);
    if (track !== undefined) return track;
  } catch {
    // Only the id is logged: the error may carry the track's contents
    console.warn(`Could not read the track of run ${run.id}`);
  }
  context.onMissing({ kind: 'track', id: run.id });
  return [];
}

// The head, then one run per chunk and per line, then the activities, then the end. Tracks are
// read while writing, so the gaps found there reach `missing` last.
export async function* jsonChunks(
  context: ExportContext & { readonly now: Date; readonly appVersion: string },
): AsyncGenerator<string> {
  const { snapshot, now, appVersion } = context;
  const found: Missing[] = [];
  const reading: ExportContext = {
    ...context,
    onMissing(missing) {
      found.push(missing);
      context.onMissing(missing);
    },
  };
  const head = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    appVersion,
    settings: snapshot.settings,
    training: snapshot.training,
    pastPlans: snapshot.pastPlans,
    fitness: snapshot.fitness,
    ...(snapshot.startTimes !== undefined && { startTimes: snapshot.startTimes }),
  };
  const lines = Object.entries(head).map(([key, value]) => `"${key}":${JSON.stringify(value)}`);
  yield `{\n${lines.join(',\n')},\n"runs":[`;
  let separator = '\n';
  for (const run of snapshot.runs) {
    const track = await trackOf(run, reading);
    // hasTrack is app bookkeeping: undefined is left out of the JSON
    yield `${separator}${JSON.stringify({ ...run, hasTrack: undefined, track })}`;
    separator = ',\n';
  }
  const gaps = [...snapshot.missing, ...found];
  yield `${snapshot.runs.length > 0 ? '\n' : ''}],\n"activities":[`;
  yield snapshot.activities.map((a) => `\n${JSON.stringify(a)}`).join(',');
  yield `${snapshot.activities.length > 0 ? '\n' : ''}],\n"missing":${JSON.stringify(gaps)}\n}\n`;
}
