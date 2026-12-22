import type {
  AppSettingsPlugin,
  NativeWorkout,
  NativeFoundRun,
  NativeHistoryRun,
  RunImportPlugin,
  RunImportStatus,
  WatchSchedulerPlugin,
} from './index';

const registered = vi.hoisted(() => [] as string[]);
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => {
    registered.push(name);
    return {};
  },
}));

it('registers RunImport next to WatchScheduler', async () => {
  const { WatchScheduler, RunImport, AppSettings } = await import('./index');
  expect(WatchScheduler).toBeDefined();
  expect(RunImport).toBeDefined();
  expect(AppSettings).toBeDefined();
  expect(registered).toEqual(['WatchScheduler', 'RunImport', 'AppSettings']);
});

it('describes a Workout-app run without a plan id, with its track', () => {
  expectTypeOf<NativeFoundRun>().toHaveProperty('planId').toEqualTypeOf<string | undefined>();
  const run: NativeFoundRun = {
    workoutId: 'w1',
    source: { bundleId: 'com.apple.health', name: 'iPhone' },
    start: '2026-12-13T07:00:00Z',
    end: '2026-12-13T07:30:00Z',
    indoor: false,
    distanceM: 5000,
    movingS: 1800,
    elapsedS: 1800,
    steps: [],
    track: [
      { t: 5, d: 15, hr: 140 },
      { t: 10, d: 30 },
    ],
  };
  expect(run.planId).toBeUndefined();
  expectTypeOf<RunImportPlugin['birthDate']>().returns.resolves.toEqualTypeOf<{
    birthDate?: string;
  }>();
});

it('reports deleted workouts with an anchor the app confirms', () => {
  expectTypeOf<RunImportPlugin['deletedRuns']>().returns.resolves.toEqualTypeOf<{
    workoutIds: string[];
    anchor: string;
  }>();
  expectTypeOf<RunImportPlugin['confirmDeleted']>().parameters.toEqualTypeOf<
    [{ anchor: string }]
  >();
});

it('reads Health history runs before the import window, with their source app', () => {
  expectTypeOf<NativeFoundRun['source']>().toEqualTypeOf<{ bundleId: string; name: string }>();
  expectTypeOf<RunImportPlugin['historyCount']>().returns.resolves.toEqualTypeOf<{
    total: number;
    before: string;
  }>();
  expectTypeOf<RunImportPlugin['historyRuns']>().parameters.toEqualTypeOf<
    [{ before: string; excluding: string[]; limit: number }]
  >();
  expectTypeOf<RunImportPlugin['historyRuns']>().returns.resolves.toEqualTypeOf<{
    runs: NativeHistoryRun[];
  }>();
  expectTypeOf<NativeHistoryRun>().not.toHaveProperty('steps');
  expectTypeOf<NativeHistoryRun>().not.toHaveProperty('planId');
  expectTypeOf<RunImportStatus>().toHaveProperty('historyAsked').toEqualTypeOf<boolean>();
});

it('reads the region of the phone, which may be unset', () => {
  expectTypeOf<AppSettingsPlugin['region']>().returns.resolves.toEqualTypeOf<{ region?: string }>();
});

it('takes workouts with their names as text, not as codes', () => {
  expectTypeOf<Parameters<WatchSchedulerPlugin['replaceAll']>[0]['workouts']>().toEqualTypeOf<
    readonly NativeWorkout[]
  >();
  expectTypeOf<NativeWorkout>().toHaveProperty('name').toEqualTypeOf<string>();
  expectTypeOf<NativeWorkout>().not.toHaveProperty('nameId');
  type NativeStep = NativeWorkout['blocks'][number]['steps'][number];
  expectTypeOf<NativeStep>().toHaveProperty('name').toEqualTypeOf<string>();
  expectTypeOf<NativeStep>().not.toHaveProperty('label');
});
