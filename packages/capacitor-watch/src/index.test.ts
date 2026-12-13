import type { NativeFoundRun, RunImportPlugin } from './index';

const registered = vi.hoisted(() => [] as string[]);
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) => {
    registered.push(name);
    return {};
  },
}));

it('registers RunImport next to WatchScheduler', async () => {
  const { WatchScheduler, RunImport } = await import('./index');
  expect(WatchScheduler).toBeDefined();
  expect(RunImport).toBeDefined();
  expect(registered).toEqual(['WatchScheduler', 'RunImport']);
});

it('describes a Workout-app run without a plan id, with its track', () => {
  expectTypeOf<NativeFoundRun>().toHaveProperty('planId').toEqualTypeOf<string | undefined>();
  const run: NativeFoundRun = {
    workoutId: 'w1',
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
