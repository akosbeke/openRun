import { useEffect, useRef, useState } from 'react';
import { localToday } from '../dates';
import { readStorage } from '../storage';
import type { RestoreSummary } from './merge';
import { readRestoreFile } from './read';
import type { Refusal, RestoreFile } from './read';
import { previewRestore, runRestore } from './run';

export type RestoreProblem = Refusal | 'unreadableHere' | 'failed' | 'tooBig';

type RestoreState =
  | { readonly phase: 'idle'; readonly problem?: RestoreProblem }
  | { readonly phase: 'reading' }
  | {
      readonly phase: 'preview' | 'restoring';
      readonly file: RestoreFile;
      readonly summary: RestoreSummary;
    };

const IDLE: RestoreState = { phase: 'idle' };

// Today takes the place of the page the restore was made from, so Back does not return to it
function restartApp(): void {
  window.history.replaceState(window.history.state, '', '#/today');
  window.location.reload();
}

// Lets the browser paint before work that blocks it
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

// Only the name: the message may quote the file
function logFailure(text: string, e: unknown): void {
  console.error(text, e instanceof Error ? e.name : typeof e);
}

async function readFile(file: File): Promise<RestoreFile | RestoreProblem> {
  try {
    const text = await file.text();
    await nextTask();
    return readRestoreFile(text, localToday(new Date()));
  } catch (e) {
    logFailure('Could not read the file to restore.', e);
    return 'failed';
  }
}

export function useRestore(restart: () => void = restartApp): {
  readonly phase: RestoreState['phase'];
  readonly summary: RestoreSummary | undefined; // in preview and restoring
  readonly problem: RestoreProblem | undefined;
  pick(file: File): Promise<void>;
  confirm(): Promise<void>;
  cancel(): void; // does nothing while restoring
} {
  const [state, setState] = useState(IDLE);
  // The state between renders, so a second tap sees what the first one did
  const latest = useRef(state);
  const update = (next: RestoreState) => {
    latest.current = next;
    setState(next);
  };

  // Leaving the screen drops a file that is still being read
  useEffect(
    () => () => {
      if (latest.current.phase === 'reading') latest.current = IDLE;
    },
    [],
  );

  async function pick(picked: File): Promise<void> {
    if (latest.current.phase === 'restoring') return;
    if (!readStorage.loaded()) {
      update({ phase: 'idle', problem: 'unreadableHere' });
      return;
    }
    const reading: RestoreState = { phase: 'reading' };
    update(reading);
    // A newer pick, or cancel, has replaced the state
    const isStale = () => latest.current !== reading;

    const file = await readFile(picked);
    if (isStale()) return;
    if (typeof file === 'string') {
      update({ phase: 'idle', problem: file });
      return;
    }
    let next: RestoreState;
    try {
      next = { phase: 'preview', file, summary: await previewRestore(file, new Date()) };
    } catch (e) {
      logFailure('Could not preview the restore.', e);
      next = { phase: 'idle', problem: 'failed' };
    }
    if (!isStale()) update(next);
  }

  async function confirm(): Promise<void> {
    const { current } = latest;
    if (current.phase !== 'preview') return;
    update({ ...current, phase: 'restoring' });
    const result = await runRestore(current.file, new Date());
    if (result === 'restored') restart();
    else update({ phase: 'idle', problem: result === 'noSpace' ? 'tooBig' : 'failed' });
  }

  function cancel(): void {
    if (latest.current.phase !== 'restoring') update(IDLE);
  }

  return {
    phase: state.phase,
    summary: 'summary' in state ? state.summary : undefined,
    problem: 'problem' in state ? state.problem : undefined,
    pick,
    confirm,
    cancel,
  };
}
