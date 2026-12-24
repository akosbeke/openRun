import { useCallback, useEffect, useState } from 'react';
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

// clear leaves the answers on screen until setup is left
export function useSetupDraft(
  initial: () => SetupDraft,
): [SetupDraft, (patch: DraftPatch) => void, () => void] {
  const [draft, setDraft] = useState(initial);
  useEffect(() => saveDraft(writeStorage, draft), [draft]);
  const update = useCallback((patch: DraftPatch) => setDraft((d) => applyPatch(d, patch)), []);
  const clear = useCallback(() => clearDraft(writeStorage), []);
  return [draft, update, clear];
}
