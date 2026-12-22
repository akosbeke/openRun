import { countsForPaceCheck, isInstant, logFor, paceCheck } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { ImportInvariantError, runAt } from '@openrun/training';
import type { ImportInput, ImportOutcome, ImportState, TrainingDocument } from '@openrun/training';
import type { Notice, RunImportPlugin } from '@openrun/capacitor-watch';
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
  const notice = (sessionId: string, title: string, body: string, route: string) =>
    notices.set(sessionId, { id: `run-${sessionId}`, title, body, route });
  for (const { key, sessionId, date } of outcome.imported) {
    const plan = planOf(key);
    const session = runAt(plan, sessionId);
    if (countsForPaceCheck(session) && logFor(plan, sessionId)?.effort === undefined) {
      notice(
        sessionId,
        'How did it feel?',
        `Add the effort for ${text.runName(session.nameId)}.`,
        workoutRoute(sessionId, date),
      );
    }
  }
  for (const { key, sessionId, date } of outcome.newTreadmill) {
    notice(
      sessionId,
      'Log your treadmill run',
      `Add the speeds you ran for ${text.runName(runAt(planOf(key), sessionId).nameId)}.`,
      workoutRoute(sessionId, date),
    );
  }
  for (const { workoutId, date } of outcome.unlogged) {
    notices.set(`unlogged-${workoutId}`, {
      id: `unlogged-${workoutId}`,
      title: "Couldn't log your run",
      body: "openRun couldn't fit it into your plan. Log it by hand.",
      route: toHash({ name: 'plan' }, date),
    });
  }
  const was = paceCheck(before.chain.current.plan, today)?.suggestion;
  const now = paceCheck(chain.current.plan, today)?.suggestion;
  const last = outcome.logged.at(-1);
  if (last !== undefined && now !== undefined && now.direction !== was?.direction) {
    notice(
      last,
      'New pace suggestion',
      `Your recent runs suggest ${now.direction === 'up' ? 'faster' : 'slower'} paces. Have a look.`,
      toHash({ name: 'today' }, today),
    );
  }
  return [...notices.values()];
}
