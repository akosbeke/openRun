import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyDraft } from '../../lib/setup/draft';
import type { SetupDraft } from '../../lib/setup/draft';
import { clearDraft, saveDraft } from '../../lib/setup/storage';
import { writeStorage } from '../../lib/storage';

type Answers = Omit<SetupDraft, 'v' | 'mode'>;

// A key set to undefined is removed from the draft; the version and mode are never patched
export type DraftPatch = { readonly [K in keyof Answers]?: Answers[K] | undefined };

export function applyPatch(draft: SetupDraft, patch: DraftPatch): SetupDraft {
  const kept = Object.entries({ ...draft, ...patch }).filter(([, value]) => value !== undefined);
  return Object.fromEntries(kept) as unknown as SetupDraft;
}

export function useSetupDraft(
  initial: () => SetupDraft,
): [SetupDraft, (patch: DraftPatch) => void, () => void] {
  const [draft, setDraft] = useState(initial);
  // The emptied draft is not saved, so a cleared draft leaves nothing in storage
  const cleared = useRef<SetupDraft | undefined>(undefined);
  useEffect(() => {
    if (draft !== cleared.current) saveDraft(writeStorage, draft);
  }, [draft]);
  const update = useCallback((patch: DraftPatch) => setDraft((d) => applyPatch(d, patch)), []);
  const { mode } = draft;
  const clear = useCallback(() => {
    const fresh = emptyDraft(mode);
    cleared.current = fresh;
    setDraft(fresh);
    clearDraft(writeStorage);
  }, [mode]);
  return [draft, update, clear];
}
