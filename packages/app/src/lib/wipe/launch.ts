export interface WipeDevice {
  marked(): Promise<boolean>;
  mark(): Promise<void>;
  unmark(): Promise<void>; // missing is fine
  resetNative(): Promise<void>;
  removeFolders(): Promise<void>; // missing is fine
  clearWatch(): Promise<boolean>; // false: workouts may still be there
  clearWatchLater(): Promise<void>;
}

export type Wiped = 'done' | 'failed';

// For logs: a message may quote stored data
export const errorName = (e: unknown) => (e instanceof Error ? e.name : typeof e);

// Deletes everything when the marker asks for it. Every step can run again, and the marker goes
// last, so a kill or a failure at any step repeats them all at the next launch.
// undefined: no delete was asked for. Rejects only when the marker cannot be read
export async function finishWipe(device: WipeDevice): Promise<Wiped | undefined> {
  if (!(await device.marked())) return undefined;
  let step: keyof WipeDevice = 'resetNative';
  try {
    await device.resetNative();
    step = 'removeFolders';
    await device.removeFolders();
    step = 'clearWatch';
    if (!(await device.clearWatch())) {
      step = 'clearWatchLater';
      await device.clearWatchLater();
    }
    step = 'unmark';
    await device.unmark();
    return 'done';
  } catch (e) {
    console.error(`Could not finish deleting the data (${step}): ${errorName(e)}`);
    return 'failed';
  }
}
