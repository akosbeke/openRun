import { isValidIsoDate } from '../dates';
import type { SetupDraft } from './draft';

export const DRAFT_KEY = 'plansays.setupDraft';

const KINDS = new Set<unknown>(['race', 'runWalk', 'base', 'recovery']);
const SECTIONS = [
  'race',
  'base',
  'recovery',
  'you',
  'week',
  'fitness',
  'runWalk',
  'strength',
  'style',
] as const;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Checks the top level only: the version, mode, kind, start date and that each answer section is an object
function isDraft(p: unknown): p is SetupDraft {
  return (
    isRecord(p) &&
    p.v === 1 &&
    (p.mode === 'first' || p.mode === 'new' || p.mode === 'next') &&
    (p.kind === undefined || KINDS.has(p.kind)) &&
    SECTIONS.every((key) => p[key] === undefined || isRecord(p[key])) &&
    (p.startDate === undefined || (typeof p.startDate === 'string' && isValidIsoDate(p.startDate)))
  );
}

// Corrupt drafts, other versions and drafts of the wrong top-level shape are discarded, so the flow starts again at the kind step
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
  return isDraft(parsed) ? parsed : undefined;
}

export function saveDraft(storage: Pick<Storage, 'setItem'>, d: SetupDraft): void {
  storage.setItem(DRAFT_KEY, JSON.stringify(d));
}

export function clearDraft(storage: Pick<Storage, 'removeItem'>): void {
  storage.removeItem(DRAFT_KEY);
}
