import type { RunNameId } from '@plansays/engine';
import { runNoun, title } from './grammar.js';

// The names are in grammar.ts, with what a sentence needs to put them in any case
export const runName = (id: RunNameId): string => title(runNoun(id));
