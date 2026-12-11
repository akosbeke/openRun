import { useCallback, useEffect, useState } from 'react';
import type { SetupDraft } from '../../lib/setup/draft';
import { clearDraft, saveDraft } from '../../lib/setup/storage';
import { writeStorage } from '../../lib/storage';

export function useSetupDraft(
  initial: () => SetupDraft,
): [SetupDraft, (patch: Partial<SetupDraft>) => void, () => void] {
  const [draft, setDraft] = useState(initial);
  useEffect(() => saveDraft(writeStorage, draft), [draft]);
  const update = useCallback(
    (patch: Partial<SetupDraft>) => setDraft((d) => ({ ...d, ...patch })),
    [],
  );
  const clear = useCallback(() => clearDraft(writeStorage), []);
  return [draft, update, clear];
}
