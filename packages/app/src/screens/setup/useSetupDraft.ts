import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyDraft } from '../../lib/setup/draft';
import type { SetupDraft } from '../../lib/setup/draft';
import { clearDraft, saveDraft } from '../../lib/setup/storage';
import { writeStorage } from '../../lib/storage';

export function useSetupDraft(
  initial: () => SetupDraft,
): [SetupDraft, (patch: Partial<SetupDraft>) => void, () => void] {
  const [draft, setDraft] = useState(initial);
  // The emptied draft is not saved, so a cleared draft leaves nothing in storage
  const cleared = useRef<SetupDraft | undefined>(undefined);
  useEffect(() => {
    if (draft !== cleared.current) saveDraft(writeStorage, draft);
  }, [draft]);
  const update = useCallback(
    (patch: Partial<SetupDraft>) => setDraft((d) => ({ ...d, ...patch })),
    [],
  );
  const { mode } = draft;
  const clear = useCallback(() => {
    const fresh = emptyDraft(mode);
    cleared.current = fresh;
    setDraft(fresh);
    clearDraft(writeStorage);
  }, [mode]);
  return [draft, update, clear];
}
