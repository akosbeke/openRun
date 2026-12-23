import { useEffect, useRef } from 'react';
import type { Sync, SyncStatus } from '../lib/sync/controller';
import { openSignIn, reloadPage } from './pages';

const SYNC_EVERY_MS = 60_000;
// Another try would say these anew each minute
const NOT_TRIED: readonly SyncStatus['kind'][] = ['updateServer', 'updateApp', 'broken', 'stopped'];

// Keeps the page in step with the server, and leaves it once it can't save any more. Returns the
// changes the server doesn't have, also after the session ended
export function useServedSession(
  sync: Pick<Sync, 'status' | 'waiting' | 'syncNow'> | undefined,
  status: SyncStatus | undefined,
): number {
  const kind = status?.kind;
  // A sync that ended has dropped its changes, so their number is kept from before
  const unsent = useRef(0);
  if (sync !== undefined && kind !== 'disconnected') unsent.current = sync.waiting();
  const waits = unsent.current > 0;
  const over = kind === 'disconnected' || kind === 'choose';

  // With changes waiting, a notice says first that they are lost
  useEffect(() => {
    if (waits) return;
    if (kind === 'disconnected') openSignIn();
    if (kind === 'choose') reloadPage();
  }, [kind, waits]);

  useEffect(() => {
    if (!waits || over) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [waits, over]);

  // For what a phone or an assistant changes meanwhile. An error is reported through the
  // controller's onError
  useEffect(() => {
    if (sync === undefined) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || NOT_TRIED.includes(sync.status().kind)) return;
      sync.syncNow().catch(() => undefined);
    }, SYNC_EVERY_MS);
    return () => clearInterval(timer);
  }, [sync]);

  return unsent.current;
}
