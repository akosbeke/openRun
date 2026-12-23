import type { Session } from '@plansays/engine';

// For a name of Plan Says Run's own, which breaks at a syllable outside English. Never on what the
// runner typed
export const OWN_WORDS = 'own-words';

export const typedName = (session: Session): boolean =>
  'name' in session && session.name !== undefined;

// The class of an element that names these sessions
export const nameClass = (base: string, ...sessions: readonly Session[]): string =>
  sessions.some(typedName) ? base : `${base} ${OWN_WORDS}`;
