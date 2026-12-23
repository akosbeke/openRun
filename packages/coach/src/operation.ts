import { InvalidRequestError, deepEqual } from '@plansays/engine';
import type { ChangeNote, Proposal } from '@plansays/engine';
import type { ChangeContext, Text } from '@plansays/text';
import type { HistoryEntry, OperationBody, PlanChangeBody } from '@plansays/training';
import { unitOf } from './data.js';
import type { Category, CoachData, Grants } from './data.js';
import { quotedName, runnerText } from './text.js';

// What a coach tool asks for: a plan change, or undoing one
export type ChangeBody =
  Exclude<PlanChangeBody, { op: 'changeUnit' }> | Extract<OperationBody, { op: 'undo' }>;

export function historyEntry(history: readonly HistoryEntry[], id: string): HistoryEntry {
  const entry = history.find((h) => h.id === id);
  if (!entry) throw new InvalidRequestError('entryId', 'no change with this id');
  return entry;
}

// What the proposal changes decides the grants it needs: a run move can carry its day's
// strength session along, and a strength swap can leave the run in place
export function changedCategories(proposal: Proposal): Category[] {
  const changed = proposal.diff.days.flatMap(({ before, after }) => [
    ...before.filter((s) => !after.some((t) => t.id === s.id && deepEqual(s, t))),
    ...after.filter((s) => !before.some((t) => t.id === s.id && deepEqual(s, t))),
  ]);
  return [...new Set(changed.map((s): Category => (s.kind === 'strength' ? 'strength' : 'plan')))];
}

export const contextOf = (data: CoachData): ChangeContext => ({
  unit: unitOf(data),
  today: data.today,
});

// The words the app puts on a change, with a name the runner typed quoted as data
export const changeLabel = (text: Text, note: ChangeNote, context: ChangeContext): string =>
  text.change(note.kind === 'tuneUp' ? quotedName(note) : note, context);

export const undoLabel = (text: Text, note: ChangeNote, context: ChangeContext): string =>
  text.coach.undo(runnerText(text.change(note, context)));

// The activity a change was made after is runs data; the app puts its type in the note. The session
// and its day are the plan's
export function sharedNote(note: ChangeNote, grants: Grants): ChangeNote {
  if (grants.runs !== 'none' || (note.kind !== 'shortenAfter' && note.kind !== 'easeAfter')) {
    return note;
  }
  return { kind: note.kind, session: note.session, date: note.date };
}
