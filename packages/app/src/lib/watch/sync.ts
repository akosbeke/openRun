import { RUN_NAME_IDS, chainEnd, isStepLabel, plannedId, watchSchedule } from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan, WatchStep, WatchWorkout } from '@plansays/engine';
import type {
  NativeStep,
  NativeWorkout,
  ScheduledWorkout,
  WatchSchedulerPlugin,
} from '@plansays/capacitor-watch';
import type { Language, Text, WatchErrorCode } from '@plansays/text';
import { IMPORT_KEEP_DAYS, followRenames } from '@plansays/training';
import type { Renames } from '@plansays/training';
import type { PlanStorage } from '../planStore';
import { addDays, findSession } from '../dates';
import { createNewestQueue } from '../newestQueue';

export const SYNC_KEY = 'plansays.watch.sync';
export const SENT_KEY = 'plansays.watch.sent';
// Set while the watch still has to be emptied after turning off or a delete
export const CLEAR_KEY = 'plansays.watch.clearPending';

// missing: the runs the phone did not take; absent when it took them all
export type SyncResult =
  { at: string; sessionIds: string[]; missing?: string[] } | { at: string; error: WatchErrorCode };
export type WatchState =
  | { kind: 'off' }
  // watchDenied: the watch is already refused, and only reading back runs is still to be asked
  // noWatch: none is paired, so only reading back runs is asked
  | { kind: 'needsPermission'; watchDenied?: true; noWatch?: true }
  // No Apple Watch is paired with this iPhone
  | { kind: 'noWatch' }
  | { kind: 'denied' }
  | { kind: 'synced'; result: SyncResult }
  | { kind: 'idle' };

// language: what the workout's names on the watch were written in
export type SentEntry = { plannedId: string; workout: WatchWorkout; language: string };
// Keyed by the plan id the watch knows, so a recording matches the workout actually sent
type Sent = Record<string, SentEntry>;

type Storage = Pick<PlanStorage, 'getItem' | 'setItem'>;

const PLUGIN_CODES: readonly WatchErrorCode[] = ['unsupported', 'notAuthorized', 'invalidWorkout'];

export function watchErrorCode(e: unknown): WatchErrorCode {
  const code = typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;
  return PLUGIN_CODES.find((c) => c === code) ?? 'failed';
}

export function saveSyncResult(storage: Pick<PlanStorage, 'setItem'>, result: SyncResult): void {
  storage.setItem(SYNC_KEY, JSON.stringify(result));
}

function hasStepLabels({ warmup, blocks, cooldown }: Partial<WatchWorkout>): boolean {
  if (!Array.isArray(blocks) || !blocks.every((b) => Array.isArray(b?.steps))) return false;
  const steps = [warmup, ...blocks.flatMap((b) => b.steps), cooldown];
  return steps.every((s, i) => {
    // Only the warm-up, first, and the cool-down, last, may be left out
    if (s === undefined) return i === 0 || i === steps.length - 1;
    return isStepLabel((s as Partial<WatchStep> | null)?.label);
  });
}

// An entry without a planned id cannot be matched to its session, and one with an unknown name or
// step code would have the whole import refused, on this phone and on the server
function isUsable(e: unknown): boolean {
  const entry = e as Partial<Record<keyof SentEntry, unknown>> | null;
  const workout = entry?.workout as Partial<WatchWorkout> | null | undefined;
  return (
    typeof entry?.plannedId === 'string' &&
    typeof entry.language === 'string' &&
    workout?.nameId !== undefined &&
    RUN_NAME_IDS.includes(workout.nameId) &&
    hasStepLabels(workout)
  );
}

// `readable` is false when a record is stored but cannot be read; `sent` is then empty
export function readSent(storage: Storage): { sent: Sent; readable: boolean } {
  const stored = storage.getItem(SENT_KEY);
  if (stored === null) return { sent: {}, readable: true };
  try {
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const all = Object.entries(parsed);
      const entries = all.filter(([, e]) => isUsable(e));
      const dropped = all.length - entries.length;
      if (dropped > 0) console.warn(`Dropped ${dropped} unusable records of workouts sent`);
      return { sent: Object.fromEntries(entries) as Sent, readable: true };
    }
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
  }
  return { sent: {}, readable: false };
}

export function loadSent(storage: Storage): Sent {
  const { sent, readable } = readSent(storage);
  if (!readable) console.warn('Ignoring the unreadable record of workouts sent to the watch');
  return sent;
}

export function forgetSent(storage: Storage, planIds: readonly string[]): void {
  const sent = Object.entries(loadSent(storage)).filter(([id]) => !planIds.includes(id));
  storage.setItem(SENT_KEY, JSON.stringify(Object.fromEntries(sent)));
}

// A workout sent before a change gave its session another planned id is still that session's
export function withSentRenamed<T extends { plannedId: string }>(
  sent: Readonly<Record<string, T>>,
  renames: Renames,
): Readonly<Record<string, T>> {
  const entries = Object.entries(sent);
  const followed = followRenames<[string, T]>(
    entries,
    renames,
    ([, { plannedId }]) => plannedId,
    ([planId, entry], plannedId) => [planId, { ...entry, plannedId }],
  );
  return followed === entries ? sent : Object.fromEntries(followed);
}

export function renameSent(storage: Storage, renames: Renames): void {
  const { sent } = readSent(storage);
  const followed = withSentRenamed(sent, renames);
  if (followed !== sent) storage.setItem(SENT_KEY, JSON.stringify(followed));
}

// The session a workout was scheduled from; a plan's sessions after its chain end give way to the
// plan that follows it, as in watchSchedule
function scheduledSession(plans: readonly Plan[], sessionId: string) {
  for (const [i, plan] of plans.entries()) {
    const next = plans[i + 1];
    const session = findSession(plan, sessionId);
    if (session && (next === undefined || session.date <= chainEnd(plan, next))) return session;
  }
  return undefined;
}

// A workout started before its date still finishes after replaceAll removed it from the
// watch, so entries stay until imported or IMPORT_KEEP_DAYS past their date
function recordSent(
  storage: Storage,
  plans: readonly Plan[],
  today: IsoDate,
  scheduled: readonly ScheduledWorkout[],
  workouts: readonly WatchWorkout[],
  language: Language,
): void {
  const sent: Sent = Object.fromEntries(
    Object.entries(loadSent(storage)).filter(
      ([, { workout }]) => addDays(workout.date, IMPORT_KEEP_DAYS) >= today,
    ),
  );
  for (const { sessionId, planId } of scheduled) {
    const workout = workouts.find((w) => w.sessionId === sessionId);
    if (workout === undefined) throw new Error(`The watch scheduled unknown session ${sessionId}`);
    const session = scheduledSession(plans, sessionId);
    if (session === undefined) throw new Error(`The watch scheduled unknown session ${sessionId}`);
    sent[planId] = { plannedId: plannedId(session), workout, language };
  }
  storage.setItem(SENT_KEY, JSON.stringify(sent));
}

// The names go to the watch as text; the record of what was sent keeps the codes
export function nativeWorkout(workout: WatchWorkout, text: Text): NativeWorkout {
  const step = ({ label, ...rest }: WatchStep): NativeStep => ({
    ...rest,
    name: text.watchStep(label),
  });
  const { nameId, warmup, blocks, cooldown, ...rest } = workout;
  return {
    ...rest,
    name: text.runName(nameId),
    ...(warmup && { warmup: step(warmup) }),
    blocks: blocks.map((b) => ({ repeat: b.repeat, steps: b.steps.map(step) })),
    ...(cooldown && { cooldown: step(cooldown) }),
  };
}

type Deps = {
  plugin: WatchSchedulerPlugin;
  storage: Storage;
  now: () => Date;
  text: () => Text;
};

export function createWatchSync({ plugin, storage, now, text }: Deps) {
  const enqueue = createNewestQueue();

  async function run(
    plans: readonly Plan[],
    today: IsoDate,
    indoor: readonly string[],
    skip: readonly string[],
    unit: DistanceUnit,
  ): Promise<SyncResult> {
    const workouts = watchSchedule(plans, today, indoor, unit).filter(
      (w) => !skip.includes(w.sessionId),
    );
    // The runner can change the language while the workouts are sent
    const words = text();
    // Only a plugin rejection becomes a stored error; a broken reply still throws
    const result: SyncResult = await plugin
      .replaceAll({ workouts: workouts.map((w) => nativeWorkout(w, words)) })
      .then(
        ({ scheduled, missing }) => {
          // A missing one may be on the watch after all, and its run must still find its session
          const all = [...scheduled, ...missing];
          recordSent(storage, plans, today, all, workouts, words.language);
          return {
            at: now().toISOString(),
            sessionIds: scheduled.map((s) => s.sessionId),
            ...(missing.length > 0 && { missing: missing.map((s) => s.sessionId) }),
          };
        },
        (e: unknown) => ({ at: now().toISOString(), error: watchErrorCode(e) }),
      );
    saveSyncResult(storage, result);
    return result;
  }

  return {
    // plans: the chain in order, the current plan first
    sync(
      plans: readonly Plan[],
      today: IsoDate,
      indoor: readonly string[],
      skip: readonly string[],
      unit: DistanceUnit,
    ): Promise<SyncResult | undefined> {
      return enqueue(() => run(plans, today, indoor, skip, unit));
    },
    // Empties the watch in the same queue as the syncs, so the newest request decides what stays;
    // resolves whether it worked, or undefined when a newer request took its place
    clear(): Promise<boolean | undefined> {
      return enqueue(() =>
        plugin.replaceAll({ workouts: [] }).then(
          () => true,
          (e: unknown) => {
            console.error('Could not clear the watch', e);
            return false;
          },
        ),
      );
    },
  };
}
