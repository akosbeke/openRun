import { registerPlugin } from '@capacitor/core';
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
