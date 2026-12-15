import { useEffect, useState } from 'react';
import type { RunSummary, TrackPoint } from '@openrun/engine';
import { loadTrack } from './runStore';
import { trackStore } from './storage';

export type TrackState =
  { kind: 'loading' } | { kind: 'ready'; track: readonly TrackPoint[] } | { kind: 'unreadable' };

const NO_TRACK: TrackState = { kind: 'ready', track: [] };

// A run without a track is ready at once, without a read
export function useRunTrack(run: RunSummary | undefined): TrackState {
  const id = run?.hasTrack ? run.id : undefined;
  // Keyed by run id, so a result read for another run is never shown
  const [loaded, setLoaded] = useState<{ id: string; state: TrackState }>();

  useEffect(() => {
    if (id === undefined) return;
    // A read that ends after the run changed must not replace a newer result
    let current = true;
    const show = (state: TrackState) => {
      if (current) setLoaded({ id, state });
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
