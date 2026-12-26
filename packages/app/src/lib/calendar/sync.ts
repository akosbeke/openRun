import { Capacitor } from '@capacitor/core';
import type { CalendarSyncPlugin, NativeCalendarEvent } from '@plansays/capacitor-watch';
import type { DistanceUnit } from '@plansays/engine';
import { calendarWords } from '@plansays/text';
import type { Text } from '@plansays/text';
import { boundedTime, calendarEntries } from '@plansays/training';
import type { TrainingDocument } from '@plansays/training';
import { createNewestQueue } from '../newestQueue';
import type { PlanStorage } from '../planStore';
import { errorName } from '../wipe/launch';

export const ON_KEY = 'plansays.calendar.on';
// Set while the calendar still has to be removed after turning off or a delete
export const REMOVE_KEY = 'plansays.calendar.removePending';

type Read = Pick<PlanStorage, 'getItem'>;
export const isCalendarOn = (storage: Read): boolean => storage.getItem(ON_KEY) === '1';
export const isRemovalPending = (storage: Read): boolean => storage.getItem(REMOVE_KEY) !== null;
// Whether there may be a calendar to remove, also when that can't be read
export const mayHaveCalendar = (storage: Read & { loaded(): boolean }): boolean =>
  Capacitor.getPlatform() === 'ios' &&
  (!storage.loaded() || isCalendarOn(storage) || isRemovalPending(storage));

// Why the calendar can't be used. restricted: Screen Time or a managed iPhone blocks it, so the runner
// may not be able to allow it
export type CalendarFailure = 'denied' | 'restricted' | 'failed';

// How an update ended. unreadable: nothing was sent, as a stored list of the training can't be read.
// gone: the calendar can't be found: deleted, or its account is signed out or still downloading
export type CalendarResult = 'on' | CalendarFailure | 'noAccount' | 'unreadable' | 'gone';

const codeOf = (e: unknown): string | undefined =>
  typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string'
    ? e.code
    : undefined;

// For logs: a message may hold the words of an event
export const calendarErrorLabel = (e: unknown): string => codeOf(e) ?? errorName(e);

const failureOf = (e: unknown): CalendarFailure => {
  switch (codeOf(e)) {
    case 'notAuthorized':
      return 'denied';
    case 'restricted':
      return 'restricted';
    default:
      return 'failed';
  }
};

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
      when: boundedTime(entry.when),
    };
  });
}

type Deps = {
  plugin: CalendarSyncPlugin;
  storage: Pick<PlanStorage, 'getItem' | 'setItem'> & { removeItem(key: string): boolean };
  // Read when an update starts, so it sends the newest; undefined: the training can't be read, and
  // a list without it would empty the calendar
  events: () => readonly NativeCalendarEvent[] | undefined;
};

export function createCalendarSync({ plugin, storage, events }: Deps) {
  const enqueue = createNewestQueue();
  // Kept here too, so turning off holds for this session when storage refuses it
  let on = isCalendarOn(storage);
  let removalPending = isRemovalPending(storage);
  let timesTurnedOn = 0;
  // The latest time it was turned on after which an update told whether the calendar is there
  let answered = 0;

  async function send(): Promise<CalendarResult> {
    try {
      const wanted = events();
      if (wanted === undefined) return 'unreadable';
      await plugin.replaceAll({ events: wanted });
      return 'on';
    } catch (e) {
      switch (codeOf(e)) {
        case 'noAccount':
          return 'noAccount';
        case 'calendarGone':
          return 'gone';
      }
      const failure = failureOf(e);
      if (failure === 'failed')
        console.error(`Could not update the calendar: ${calendarErrorLabel(e)}`);
      return failure;
    }
  }

  async function removeCalendar(): Promise<'removed' | CalendarFailure> {
    try {
      await plugin.remove();
      return 'removed';
    } catch (e) {
      console.error(`Could not remove the calendar: ${calendarErrorLabel(e)}`);
      return failureOf(e);
    }
  }

  // In the queue, so a waiting update sees that the switch went off
  async function runUpdate(): Promise<CalendarResult | undefined> {
    if (!on) return undefined;
    const turn = timesTurnedOn;
    // Else it was turned off meanwhile, and maybe on again: then this says nothing about the newest
    // choice
    const isCurrent = () => on && timesTurnedOn === turn;
    let result = await send();
    // Turning on asks for a new calendar, but the removal before it can have failed or been skipped,
    // and then the plugin still looks for the missing one
    if (result === 'gone' && turn !== answered && isCurrent()) {
      if ((await removeCalendar()) === 'removed' && isCurrent()) result = await send();
    }
    if (!isCurrent()) return undefined;
    if (result === 'on' || result === 'gone') answered = turn;
    return result;
  }

  async function runRemove(): Promise<'removed' | CalendarFailure | undefined> {
    if (on) return undefined;
    const result = await removeCalendar();
    if (result !== 'removed') return result;
    removalPending = false;
    storage.removeItem(REMOVE_KEY);
    return result;
  }

  // The mark first: a stop between the two must not forget the calendar
  function storeOff(): boolean {
    if (removalPending) storage.setItem(REMOVE_KEY, '1');
    return storage.removeItem(ON_KEY);
  }

  return {
    isOn: () => on,
    isRemovalPending: () => removalPending,
    // Resolves to undefined when the switch is off, or when a newer request or choice took its place
    update: () => enqueue(runUpdate),
    // Resolves how it ended, or to undefined as update does
    remove: () => enqueue(runRemove),
    // Returns whether the choice was kept; when not, the switch stays off, as a calendar made now
    // would be forgotten at the next launch
    turnOn(): boolean {
      if (!storage.setItem(ON_KEY, '1')) {
        // Or a refused value is stored later
        storage.removeItem(ON_KEY);
        return false;
      }
      storage.removeItem(REMOVE_KEY);
      on = true;
      removalPending = false;
      timesTurnedOn++;
      return true;
    },
    // The calendar is still to be removed. Returns whether the choice was kept: when not, it is off
    // until the next launch, or until keepOff stores it
    turnOff(): boolean {
      on = false;
      removalPending = true;
      return storeOff();
    },
    // Tries again to store a choice to turn off; returns whether it is stored
    keepOff: (): boolean => !isCalendarOn(storage) || storeOff(),
  };
}
