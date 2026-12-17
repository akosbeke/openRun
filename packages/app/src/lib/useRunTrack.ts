import { useEffect, useState } from 'react';
import type { RunSummary, TrackPoint } from '@openrun/engine';
import { loadTrack } from './runStore';
import { trackStore } from './storage';

export type TrackState =
  { kind: 'loading' } | { kind: 'ready'; track: readonly TrackPoint[] } | { kind: 'unreadable' };

const NO_TRACK: TrackState = { kind: 'ready', track: [] };

// Keyed by run id, so a result read for another run is never shown
type Loaded = { id: string; state: TrackState };

// A track that was read, shown until it is read again, so Back to a run opens it at its full height
let lastRead: Loaded | undefined;

// A run without a track is ready at once, without a read
export function useRunTrack(run: RunSummary | undefined): TrackState {
  const id = run?.hasTrack ? run.id : undefined;
  const [loaded, setLoaded] = useState(lastRead);

  useEffect(() => {
    if (id === undefined) return;
    // A read that ends after the run changed must not replace a newer result
    let current = true;
    const show = (state: TrackState) => {
      if (!current) return;
      const read = { id, state };
      if (state.kind === 'ready') lastRead = read;
      else if (lastRead?.id === id) lastRead = undefined;
      setLoaded(read);
    };
    loadTrack(trackStore(), id).then(
      (track) => show(track ? { kind: 'ready', track } : { kind: 'unreadable' }),
      (e: unknown) => {
        console.warn(`Could not read the track of run ${id}`, e);
        show({ kind: 'unreadable' });
      },
    );
    return () => {
      current = false;
    };
  }, [id]);

  if (id === undefined) return NO_TRACK;
  return loaded?.id === id ? loaded.state : { kind: 'loading' };
}
