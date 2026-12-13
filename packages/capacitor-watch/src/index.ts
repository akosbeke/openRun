import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WatchWorkout } from '@openrun/engine';

export type WatchAuthorization = 'notDetermined' | 'denied' | 'restricted' | 'authorized';
export interface WatchStatus {
  supported: boolean;
  authorization: WatchAuthorization;
}
export interface ScheduledWorkout {
  sessionId: string;
  planId: string;
}
export interface WatchSchedulerPlugin {
  status(): Promise<WatchStatus>;
  requestAuthorization(): Promise<WatchStatus>;
  replaceAll(options: {
    workouts: readonly WatchWorkout[];
  }): Promise<{ scheduled: ScheduledWorkout[] }>;
}

export const WatchScheduler = registerPlugin<WatchSchedulerPlugin>('WatchScheduler');

export interface NativeFoundRun {
  workoutId: string;
  planId: string;
  end: string;
  steps: { durationS: number; distanceM: number }[];
  effort?: number;
}
export interface RunImportStatus {
  available: boolean;
  asked: boolean;
}
export interface Notice {
  id: string;
  title: string;
  body: string;
  route: string;
}
export interface RunImportPlugin {
  status(): Promise<RunImportStatus>;
  requestAuthorization(): Promise<RunImportStatus>;
  setEnabled(options: { enabled: boolean }): Promise<void>;
  // Rejects with code 'locked' while the phone is locked and HealthKit cannot be read; failed
  // counts the workouts skipped this pass because their plan could not be read; unreadable lists
  // workouts whose plan is still unreadable a day after they ended, for the app to give up on
  foundRuns(): Promise<{
    runs: NativeFoundRun[];
    failed: number;
    unreadable: { workoutId: string; end: string }[];
  }>;
  markHandled(options: { workoutIds: string[] }): Promise<void>;
  efforts(options: {
    workoutIds: string[];
  }): Promise<{ efforts: { workoutId: string; effort?: number }[] }>;
  notify(options: Notice): Promise<void>;
  finished(): Promise<void>;
  addListener(event: 'runsChanged', listener: () => void): Promise<PluginListenerHandle>;
  addListener(
    event: 'notificationTap',
    listener: (data: { route: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const RunImport = registerPlugin<RunImportPlugin>('RunImport');
