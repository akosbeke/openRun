export interface WipeDevice {
  marked(): Promise<boolean>;
  // calendar: there may be a calendar on the iPhone to remove
  mark(calendar: boolean): Promise<void>;
  unmark(): Promise<void>; // missing is fine
  resetNative(): Promise<void>;
  removeFolders(): Promise<void>; // missing is fine
  clearWatch(): Promise<boolean>; // false: workouts may still be there
  clearWatchLater(): Promise<void>;
  removeCalendar(): Promise<boolean>; // false: it may still be there
  removeCalendarLater(): Promise<void>;
}

// Watch: workouts may still be on the watch. Calendar: the calendar may still be on the iPhone.
// Both are tried again later
export type Wiped =
  'done' | 'doneExceptWatch' | 'doneExceptCalendar' | 'doneExceptWatchAndCalendar' | 'failed';

function wipedExcept(watchCleared: boolean, calendarRemoved: boolean): Wiped {
  if (watchCleared) return calendarRemoved ? 'done' : 'doneExceptCalendar';
  return calendarRemoved ? 'doneExceptWatch' : 'doneExceptWatchAndCalendar';
}

// For logs: a message may quote stored data
export const errorName = (e: unknown) => (e instanceof Error ? e.name : typeof e);

// Deletes everything when the marker asks for it. Every step can run again, and the marker goes
// last, so a kill or a failure at any step repeats them all at the next launch.
// undefined: no delete was asked for. A missing marker reads as false, so one that cannot be read is
// there and the delete has failed
export async function finishWipe(device: WipeDevice): Promise<Wiped | undefined> {
  let step: keyof WipeDevice = 'marked';
  try {
    if (!(await device.marked())) return undefined;
    step = 'resetNative';
    await device.resetNative();
    step = 'removeFolders';
    await device.removeFolders();
    step = 'clearWatch';
    const watchCleared = await device.clearWatch();
    if (!watchCleared) {
      step = 'clearWatchLater';
      await device.clearWatchLater();
    }
    step = 'removeCalendar';
    const calendarRemoved = await device.removeCalendar();
    if (!calendarRemoved) {
      step = 'removeCalendarLater';
      await device.removeCalendarLater();
    }
    step = 'unmark';
    await device.unmark();
    return wipedExcept(watchCleared, calendarRemoved);
  } catch (e) {
    console.error(`Could not finish deleting the data (${step}): ${errorName(e)}`);
    return 'failed';
  }
}
