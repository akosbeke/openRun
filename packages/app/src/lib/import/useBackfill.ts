import { useCallback, useEffect, useRef, useState } from 'react';
import { RunImport } from '@plansays/capacitor-watch';
import { makeOperation } from '@plansays/training';
import { localToday } from '../dates';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { flushStorage, readWriteStorage } from '../storage';
import type { TrainingStore } from '../trainingStore';
import { BACKFILL_KEY, backfillPage, loadBackfill, saveBackfill } from './backfill';
import type { BackfillState } from './backfill';
import { isLockedError } from './importStatus';

type Options = {
  // Native, with the Health history access asked
  active: boolean;
  // The ids of the run records, also those not on disk yet
  storedIds: readonly string[];
  dispatchRuns: TrainingStore['dispatchRuns'];
  runsUnwritten: TrainingStore['runsUnwritten'];
};

// Reads the runs in Health from before Plan Says Run, a page at a time, on start and on resume until
// all are read. A failure stops it until the next start or resume.
export function useBackfill({ active, storedIds, dispatchRuns, runsUnwritten }: Options): {
  progress: { read: number; total: number; at?: string } | undefined;
  done: boolean;
  failed: boolean;
} {
  const [state, setState] = useState(() => loadBackfill(readWriteStorage));
  const [failed, setFailed] = useState(false);
  const current = useRef<BackfillState | undefined>(state);
  const storedIdsRef = useRef(storedIds);
  storedIdsRef.current = storedIds;
  const dispatchRunsRef = useRef(dispatchRuns);
  dispatchRunsRef.current = dispatchRuns;
  const runsUnwrittenRef = useRef(runsUnwritten);
  runsUnwrittenRef.current = runsUnwritten;
  // Records saved by pages the app may not have re-rendered with yet
  const saved = useRef(new Set<string>());

  // True while pages run; `again` asks for another round once they stop
  const busy = useRef(false);
  const again = useRef(false);
  const stopped = useRef(false);

  // The records are on disk before the cursor moves past them; reports whether pages remain
  const page = useCallback(async (): Promise<boolean> => {
    const { records, state: next } = await backfillPage(
      RunImport,
      current.current,
      new Set([...storedIdsRef.current, ...saved.current]),
    );
    // None found is not stored: access may come later, so the next start or resume counts again
    if (next.total === 0) {
      current.current = undefined;
      setState(next);
      setFailed(false);
      return false;
    }
    // A skipped run may be held only in memory, so its save is tried again before the cursor moves
    if (records.length > 0 || runsUnwrittenRef.current()) {
      const now = new Date();
      const op = makeOperation(
        { op: 'recordRuns', args: { records } },
        { today: localToday(now), at: now.toISOString() },
        [],
      );
      if (!(await dispatchRunsRef.current(op)).saved) {
        throw new Error('The past runs were not saved');
      }
      for (const r of records) saved.current.add(r.id);
      await flushStorage([RUN_SUMMARIES_KEY]);
    }
    if (!saveBackfill(readWriteStorage, next)) throw new Error('The backfill state was not saved');
    await flushStorage([BACKFILL_KEY]);
    current.current = next;
    setState(next);
    setFailed(false);
    return !next.done;
  }, []);

  const run = useCallback(async () => {
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        again.current = false;
        try {
          while (!stopped.current && (await page()));
        } catch (e) {
          if (isLockedError(e)) {
            console.info('Reading past runs waits for the phone to unlock');
          } else {
            console.error('Reading past runs failed', e);
            setFailed(true);
          }
        }
      } while (again.current && !stopped.current && current.current?.done !== true);
    } finally {
      busy.current = false;
    }
  }, [page]);

  const done = state?.done ?? false;
  const finished = done && state?.total !== 0;

  useEffect(() => {
    if (!active || finished) return;
    stopped.current = false;
    void run();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped.current = true;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, finished, run]);

  return {
    progress: state && {
      read: state.read,
      total: state.total,
      ...(state.at !== undefined && { at: state.at }),
    },
    done,
    failed,
  };
}
