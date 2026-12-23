import { countsForPaceCheck, isInstant, logFor, paceCheck } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { ImportInvariantError, runAt } from '@plansays/training';
import type { ImportInput, ImportOutcome, ImportState, TrainingDocument } from '@plansays/training';
import type { Notice, RunImportPlugin } from '@plansays/capacitor-watch';
import { localToday } from '../dates';
import type { PlanStorage } from '../planStore';
import { toHash } from '../route';
import { readSent } from '../watch/sync';
import { loadImportState } from './importState';

type Deps = {
  plugin: Pick<RunImportPlugin, 'foundRuns' | 'efforts'>;
  storage: Pick<PlanStorage, 'getItem' | 'setItem'>;
  // An import state not written yet, newer than the stored one
  unsaved: ImportState | undefined;
};

// What an import needs from Health and the phone: the found runs with the day each ended, the sent
// record, the import state and the Watch ratings. The ratings are read for every found run of a
// plan and every workout the state names, except in record-only mode, which changes no log.
// The move's undo entry id is left to the sender, made when it sends the import.
export async function gatherImport(
  deps: Deps,
  today: IsoDate,
  recordOnly: boolean,
): Promise<{ input: Omit<ImportInput, 'moveEntryId'>; failed: number }> {
  const { sent, readable } = readSent(deps.storage);
  if (!readable) {
    console.warn(
      'The record of workouts sent to the watch is unreadable; runs wait for a later pass',
    );
  }
  const { fromWatch, treadmill } = deps.unsaved ?? loadImportState(deps.storage);
  const { runs, failed, unreadable } = await deps.plugin.foundRuns();
  const workoutIds = [
    ...new Set([
      ...runs.flatMap((r) => (r.planId === undefined ? [] : [r.workoutId])),
      ...fromWatch.map((f) => f.workoutId),
      ...treadmill.flatMap((t) => (t.workoutId === undefined ? [] : [t.workoutId])),
    ]),
  ];
  const { efforts } =
    recordOnly || workoutIds.length === 0
      ? { efforts: [] }
      : await deps.plugin.efforts({ workoutIds });
  return {
    input: {
      runs: runs.map((run) => ({
        ...run,
        date: isInstant(run.end) ? localToday(new Date(run.end)) : today,
      })),
      unreadable: unreadable.map((run) => {
        const ended = Date.parse(run.end);
        return { ...run, date: Number.isNaN(ended) ? today : localToday(new Date(ended)) };
      }),
      // The language is the phone's own note; the import does not read it
      sent: readable
        ? Object.fromEntries(
            Object.entries(sent).map(([planId, { plannedId, workout }]) => [
              planId,
              { plannedId, workout },
            ]),
          )
        : 'unreadable',
      recordOnly,
      fromWatch,
      treadmill,
      efforts,
    },
    failed,
  };
}

const workoutRoute = (sessionId: string, date: IsoDate) =>
  toHash({ name: 'workout', id: sessionId }, date);

// A notice per session: the effort question, the treadmill speeds, a run that couldn't be logged,
// and a pace suggestion the import brought or turned
export function noticesOf(
  before: TrainingDocument,
  after: TrainingDocument,
  outcome: ImportOutcome,
  today: IsoDate,
  text: Text,
): Notice[] {
  const chain = after.chain;
  if (before.chain === undefined || chain === undefined) {
    throw new ImportInvariantError('No plan around the import');
  }
  const planOf = (key: 'current' | 'next'): Plan => {
    const plan = key === 'current' ? chain.current.plan : chain.next?.plan;
    if (plan === undefined) throw new ImportInvariantError(`No ${key} plan after the import`);
    return plan;
  };
  const notices = new Map<string, Notice>();
  const words = text.health.notification;
  const notice = (sessionId: string, said: Pick<Notice, 'title' | 'body'>, route: string) =>
    notices.set(sessionId, { id: `run-${sessionId}`, ...said, route });
  for (const { key, sessionId, date } of outcome.imported) {
    const plan = planOf(key);
    const session = runAt(plan, sessionId);
    if (countsForPaceCheck(session) && logFor(plan, sessionId)?.effort === undefined) {
      notice(sessionId, words.effort(session.nameId), workoutRoute(sessionId, date));
    }
  }
  for (const { key, sessionId, date } of outcome.newTreadmill) {
    const { nameId } = runAt(planOf(key), sessionId);
    notice(sessionId, words.treadmill(nameId), workoutRoute(sessionId, date));
  }
  for (const { workoutId, date } of outcome.unlogged) {
    notices.set(`unlogged-${workoutId}`, {
      id: `unlogged-${workoutId}`,
      ...words.unlogged,
      route: toHash({ name: 'plan' }, date),
    });
  }
  const was = paceCheck(before.chain.current.plan, today)?.suggestion;
  const now = paceCheck(chain.current.plan, today)?.suggestion;
  const last = outcome.logged.at(-1);
  if (last !== undefined && now !== undefined && now.direction !== was?.direction) {
    notice(last, words.paces[now.direction], toHash({ name: 'today' }, today));
  }
  return [...notices.values()];
}
