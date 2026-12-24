import type {
  CalendarSyncPlugin,
  NativeCalendarEvent,
  NativeCalendarTime,
} from '@plansays/capacitor-watch';
import type { DistanceUnit } from '@plansays/engine';
import { calendarWords } from '@plansays/text';
import type { Text } from '@plansays/text';
import { calendarEntries } from '@plansays/training';
import type { CalendarEntry, TrainingDocument } from '@plansays/training';
import { createNewestQueue } from '../newestQueue';
import type { PlanStorage } from '../planStore';
import { errorName } from '../wipe/launch';

export const ON_KEY = 'openrun.calendar.on';
// Set while the calendar still has to be removed after turning off or a delete
export const REMOVE_KEY = 'openrun.calendar.removePending';

type Read = Pick<PlanStorage, 'getItem'>;
export const isCalendarOn = (storage: Read): boolean => storage.getItem(ON_KEY) === '1';
export const isRemovalPending = (storage: Read): boolean => storage.getItem(REMOVE_KEY) !== null;

// How an update ended. gone: the runner deleted the calendar, which turned the switch off
export type CalendarResult = 'on' | 'denied' | 'noAccount' | 'failed' | 'gone';

const codeOf = (e: unknown): string | undefined =>
  typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string'
    ? e.code
    : undefined;

// For logs: a message may hold the words of an event
export const calendarErrorLabel = (e: unknown): string => codeOf(e) ?? errorName(e);

// The phone refuses some forms of an instant that a run can have, such as T24:00:00Z
const instant = (time: string): string => new Date(time).toISOString();

const nativeTime = (when: CalendarEntry['when']): NativeCalendarTime =>
  when.kind === 'exact'
    ? { kind: 'exact', start: instant(when.start), end: instant(when.end) }
    : when;

export function calendarEvents(
  doc: TrainingDocument,
  unit: DistanceUnit,
  text: Text,
): NativeCalendarEvent[] {
  return calendarEntries(doc).map((entry) => {
    const { title, description } = calendarWords(entry, unit, text);
    return {
      id: entry.id,
      title,
      ...(description !== undefined && { notes: description }),
      when: nativeTime(entry.when),
    };
  });
}

type Deps = {
  plugin: CalendarSyncPlugin;
  storage: Pick<PlanStorage, 'getItem' | 'setItem' | 'removeItem'>;
  // Read when an update starts, so it sends the newest; undefined: the training can't be read, and
  // an empty list would empty the calendar
  events: () => readonly NativeCalendarEvent[] | undefined;
};

export function createCalendarSync({ plugin, storage, events }: Deps) {
  const enqueue = createNewestQueue();
  // False when nothing was written since the switch was off, as with access refused from the start
  let mayExist = isCalendarOn(storage) || isRemovalPending(storage);

  // In the queue, so what it stores is seen by the request that waits: a deleted calendar is not
  // made again by it
  async function run(): Promise<CalendarResult | undefined> {
    if (!isCalendarOn(storage)) return undefined;
    const existed = mayExist;
    let result: CalendarResult = 'on';
    try {
      const wanted = events();
      if (wanted === undefined) return undefined;
      mayExist = true;
      await plugin.replaceAll({ events: wanted });
    } catch (e) {
      switch (codeOf(e)) {
        case 'notAuthorized':
          mayExist = existed;
          result = 'denied';
          break;
        case 'noAccount':
          result = 'noAccount';
          break;
        case 'calendarGone':
          result = 'gone';
          break;
        default:
          console.error(`Could not update the calendar: ${calendarErrorLabel(e)}`);
          result = 'failed';
      }
    }
    // Turned off meanwhile
    if (!isCalendarOn(storage)) return undefined;
    if (result === 'gone') {
      mayExist = false;
      storage.removeItem(ON_KEY);
    }
    return result;
  }

  async function runRemove(): Promise<boolean> {
    try {
      await plugin.remove();
    } catch (e) {
      console.error(`Could not remove the calendar: ${calendarErrorLabel(e)}`);
      return false;
    }
    mayExist = false;
    storage.removeItem(REMOVE_KEY);
    return true;
  }

  // Resolves whether it worked, or undefined when a newer request took its place
  const remove = () => enqueue(runRemove);

  return {
    // Resolves to undefined when nothing was sent, or when it no longer matters
    update: () => enqueue(run),
    remove,
    // Returns whether the choice was kept
    turnOn(): boolean {
      if (!storage.setItem(ON_KEY, '1')) return false;
      storage.removeItem(REMOVE_KEY);
      return true;
    },
    // Resolves as remove does; undefined also when there is nothing to remove
    async turnOff(): Promise<boolean | undefined> {
      if (mayExist) storage.setItem(REMOVE_KEY, '1');
      storage.removeItem(ON_KEY);
      return mayExist ? remove() : undefined;
    },
  };
}
