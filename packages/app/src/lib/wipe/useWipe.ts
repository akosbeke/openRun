import { useRef, useState } from 'react';
import { restartApp } from '../restart';
import { runWipe } from './run';

type WipePhase = 'closed' | 'open' | 'deleting';

// isAsked: see runWipe
export function useWipe({
  restart = restartApp,
  isAsked,
}: { restart?: () => void; isAsked?: () => boolean } = {}): {
  readonly phase: WipePhase;
  readonly failed: boolean; // the last try, until the sheet is opened again
  open(): void;
  cancel(): void; // does nothing while deleting
  confirm(): Promise<void>; // only from open
} {
  const [state, setState] = useState<{ phase: WipePhase; failed: boolean }>({
    phase: 'closed',
    failed: false,
  });
  // The phase between renders, so a second tap sees what the first one did
  const latest = useRef<WipePhase>('closed');
  const update = (phase: WipePhase, failed = false) => {
    latest.current = phase;
    setState({ phase, failed });
  };

  async function confirm(): Promise<void> {
    if (latest.current !== 'open') return;
    update('deleting');
    if ((await runWipe(isAsked)) === 'failed') update('open', true);
    else restart();
  }

  return {
    ...state,
    open: () => {
      if (latest.current === 'closed') update('open');
    },
    cancel: () => {
      if (latest.current === 'open') update('closed');
    },
    confirm,
  };
}
