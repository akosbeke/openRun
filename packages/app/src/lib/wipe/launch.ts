export interface WipeDevice {
  marked(): Promise<boolean>;
  mark(): Promise<void>;
  unmark(): Promise<void>; // missing is fine
  resetNative(): Promise<void>;
  removeFolders(): Promise<void>; // missing is fine
  clearWatch(): Promise<boolean>; // false: workouts may still be there
  clearWatchLater(): Promise<void>;
  removeCalendar(): Promise<boolean>; // false: it may still be there
  removeCalendarLater(): Promise<void>;
  removeRunsLater(): Promise<void>; // those at intervals.icu, once the app is open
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
  const run = async <T>(step: keyof WipeDevice, task: () => Promise<T>): Promise<T> => {
    try {
      return await task();
    } catch (e) {
      console.error(`Could not finish deleting the data (${step}): ${errorName(e)}`);
      throw e;
    }
  };
  try {
    if (!(await run('marked', () => device.marked()))) return undefined;
    await run('resetNative', () => device.resetNative());
    await run('removeFolders', () => device.removeFolders());
    // Side by side, as the launch waits for both
    const [watchCleared, calendarRemoved] = await Promise.all([
      run('clearWatch', () => device.clearWatch()),
      run('removeCalendar', () => device.removeCalendar()),
    ]);
    if (!watchCleared) await run('clearWatchLater', () => device.clearWatchLater());
    if (!calendarRemoved) await run('removeCalendarLater', () => device.removeCalendarLater());
    await run('removeRunsLater', () => device.removeRunsLater());
    await run('unmark', () => device.unmark());
    return wipedExcept(watchCleared, calendarRemoved);
  } catch {
    return 'failed';
  }
}
