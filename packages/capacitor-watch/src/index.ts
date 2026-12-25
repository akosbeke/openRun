import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WatchStep, WatchWorkout } from '@plansays/engine';

export type WatchAuthorization = 'notDetermined' | 'denied' | 'restricted' | 'authorized';
export interface WatchStatus {
  supported: boolean;
  // Absent when the phone did not say in time
  paired?: boolean;
  authorization: WatchAuthorization;
}
export interface ScheduledWorkout {
  sessionId: string;
  planId: string;
}
// A workout with its names as text, as the watch shows them
export type NativeStep = Omit<WatchStep, 'label'> & { readonly name: string };
export type NativeWorkout = Omit<WatchWorkout, 'nameId' | 'warmup' | 'blocks' | 'cooldown'> & {
  readonly name: string;
  readonly warmup?: NativeStep;
  readonly blocks: readonly { readonly repeat: number; readonly steps: readonly NativeStep[] }[];
  readonly cooldown?: NativeStep;
};
export interface WatchSchedulerPlugin {
  status(): Promise<WatchStatus>;
  requestAuthorization(): Promise<WatchStatus>;
  // missing: the ones the phone still did not list as scheduled after a second try
  replaceAll(options: {
    workouts: readonly NativeWorkout[];
  }): Promise<{ scheduled: ScheduledWorkout[]; missing: ScheduledWorkout[] }>;
}

export const WatchScheduler = registerPlugin<WatchSchedulerPlugin>('WatchScheduler');

// t: moving seconds; d: metres so far; hr: average bpm over the 5 s before t
export interface NativeTrackPoint {
  t: number;
  d: number;
  hr?: number;
}
// The app that saved the workout in Health; name is the source's name, which for Apple sources
// is the device's name
export interface NativeRunSource {
  bundleId: string;
  name: string;
}
export interface NativeFoundRun {
  workoutId: string;
  // Absent for a run started in the Workout app
  planId?: string;
  start: string;
  end: string;
  indoor: boolean;
  distanceM: number;
  movingS: number;
  elapsedS: number;
  steps: { durationS: number; distanceM: number }[];
  effort?: number;
  track: NativeTrackPoint[];
  source: NativeRunSource;
  // metres, when Health has them
  ascentM?: number;
  descentM?: number;
}
// A Health workout that is not a run; type is one of the engine's activity types
export interface NativeActivity {
  workoutId: string;
  start: string;
  end: string;
  type: string;
  durationS: number;
  distanceM?: number;
  avgHr?: number;
  maxHr?: number;
  ascentM?: number;
  source: NativeRunSource;
}
export type NativeHistoryRun = Omit<NativeFoundRun, 'planId' | 'steps'>;
export interface RunImportStatus {
  available: boolean;
  asked: boolean;
  historyAsked: boolean;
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
  // Reads workouts, distance and heart rate; asks for no notifications
  requestHistoryAuthorization(): Promise<RunImportStatus>;
  setEnabled(options: { enabled: boolean }): Promise<void>;
  // Forgets everything about imported runs and treats Health as never asked, until one of the
  // request methods is called again; also removes Plan Says Run's notifications
  reset(): Promise<void>;
  // Rejects with code 'locked' while the phone is locked and HealthKit cannot be read; failed
  // counts the workouts skipped this pass because their plan could not be read; unreadable lists
  // workouts whose plan is still unreadable a day after they ended, for the app to record without
  // a plan
  foundRuns(): Promise<{
    runs: NativeFoundRun[];
    failed: number;
    unreadable: NativeHistoryRun[];
  }>;
  // Workouts that are not runs, from the import window; acknowledged with markHandled
  foundActivities(): Promise<{ activities: NativeActivity[] }>;
  // Running workouts that ended before the import window; before is the window's start (ISO, whole
  // seconds), and a run ending in its second counts
  historyCount(): Promise<{ total: number; before: string }>;
  // Newest end first, ending before or in the second of `before`, leaving out the ids in
  // excluding; rejects with code 'locked' like foundRuns
  historyRuns(options: {
    before: string;
    excluding: string[];
    limit: number;
  }): Promise<{ runs: NativeHistoryRun[] }>;
  markHandled(options: { workoutIds: string[] }): Promise<void>;
  // Running workouts deleted from Health since the last confirmed anchor; pass the anchor to
  // confirmDeleted once those runs are removed, or they are reported again
  deletedRuns(): Promise<{ workoutIds: string[]; anchor: string }>;
  // Rejects when the anchor did not come from deletedRuns
  confirmDeleted(options: { anchor: string }): Promise<void>;
  efforts(options: {
    workoutIds: string[];
  }): Promise<{ efforts: { workoutId: string; effort?: number }[] }>;
  // YYYY-MM-DD; absent when Health has no birth date or its read was denied
  birthDate(): Promise<{ birthDate?: string }>;
  notify(options: Notice): Promise<void>;
  finished(): Promise<void>;
  addListener(event: 'runsChanged', listener: () => void): Promise<PluginListenerHandle>;
  addListener(
    event: 'notificationTap',
    listener: (data: { route: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const RunImport = registerPlugin<RunImportPlugin>('RunImport');

export type Theme = 'system' | 'light' | 'dark';
// The colour of the clock and the icons beside it; default follows the theme
export type StatusBarStyle = 'default' | 'light' | 'dark';
// What iOS says without the app. chosen: the language chosen in Settings, absent when the phone
// decides; body holds {time} and {day}, written in timeFormat and dayFormat, DateFormatter
// patterns
export interface NativeLanguage {
  language: string;
  chosen?: string;
  missedRuns: { title: string; body: string; dayFormat: string; timeFormat: string };
}
export interface AppSettingsPlugin {
  setTheme(options: { theme: Theme }): Promise<void>;
  // Kept until the next call. The page gets chosen as window.plansaysPhone at the next launch
  setLanguage(options: NativeLanguage): Promise<void>;
  setStatusBar(options: { style: StatusBarStyle }): Promise<void>;
  // A light haptic tap
  tap(): Promise<void>;
  // The phone's region setting, such as US; absent when it has none
  region(): Promise<{ region?: string }>;
  // Opens the share sheet for a file in the app's caches (path: a file:// URI); resolves once the
  // sheet has closed; completed is whether the runner shared or saved it. Rejects with
  // 'invalidFile' for any other path and 'failed' when the sheet cannot open or reports an error
  shareFile(options: { path: string }): Promise<{ completed: boolean }>;
}

export const AppSettings = registerPlugin<AppSettingsPlugin>('AppSettings');

export type CalendarAuthorization = 'notDetermined' | 'denied' | 'restricted' | 'authorized';
// date: YYYY-MM-DD; time: HH:MM on the phone's clock; start and end: ISO instants
export type NativeCalendarTime =
  | { readonly kind: 'day'; readonly date: string }
  | {
      readonly kind: 'local';
      readonly date: string;
      readonly time: string;
      readonly durationS: number;
    }
  | { readonly kind: 'exact'; readonly start: string; readonly end: string };
export interface NativeCalendarEvent {
  readonly id: string;
  readonly title: string;
  readonly notes?: string;
  readonly when: NativeCalendarTime;
}
export interface CalendarSyncPlugin {
  // Write-only access counts as denied
  status(): Promise<{ authorization: CalendarAuthorization }>;
  // Rejects with code 'failed' when iOS could not ask
  requestAuthorization(): Promise<{ authorization: CalendarAuthorization }>;
  // Makes the calendar when there is none yet. Rejects with code 'notAuthorized', 'restricted',
  // 'calendarGone', 'noAccount', 'invalidEvent' or 'failed'
  replaceAll(options: { events: readonly NativeCalendarEvent[] }): Promise<void>;
  // Removes the app's events, and its calendar when nothing else is in it. Resolves, also without
  // access, when the plugin has no calendar on record. Rejects with code 'notAuthorized', 'restricted'
  // or 'failed'
  remove(): Promise<void>;
}

export const CalendarSync = registerPlugin<CalendarSyncPlugin>('CalendarSync');
