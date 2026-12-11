import type { SetupDraft } from './draft';

export const DRAFT_KEY = 'openrun.setupDraft';

// Corrupt or older-shape drafts are discarded so the flow starts again at the kind step
export function loadDraft(storage: Pick<Storage, 'getItem'>): SetupDraft | undefined {
  const stored = storage.getItem(DRAFT_KEY);
  if (stored === null) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch (e) {
    if (e instanceof SyntaxError) return undefined;
    throw e;
  }
  if (typeof parsed !== 'object' || parsed === null || !('v' in parsed) || parsed.v !== 1) {
    return undefined;
  }
  return parsed as SetupDraft;
}

export function saveDraft(storage: Pick<Storage, 'setItem'>, d: SetupDraft): void {
  storage.setItem(DRAFT_KEY, JSON.stringify(d));
}

export function clearDraft(storage: Pick<Storage, 'removeItem'>): void {
  storage.removeItem(DRAFT_KEY);
}
