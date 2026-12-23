// The pass turns a run's end instant into the runner's local day, so pin the zone
process.env.TZ = 'Europe/Berlin';

import { logFor, watchWorkout } from '@plansays/engine';
import type { RunImportPlugin } from '@plansays/capacitor-watch';
import type { RunSession } from '@plansays/engine';
import { vi } from 'vitest';
import { fixturePlans } from '../../test/plans';
import { SENT_KEY } from '../watch/sync';
import { importPass } from '../../test/importPass';

const plan = fixturePlans.benchmark;
const sessions = plan.weeks.flatMap((w) => w.sessions);
const session = (id: string) => sessions.find((s) => s.id === id) as RunSession;
const TODAY = '2026-12-12';

async function importRun(planned: RunSession, end: string) {
  const items = new Map([
    [
      SENT_KEY,
      JSON.stringify({
        p1: {
          plannedId: planned.id,
          workout: watchWorkout(planned, 'outdoor', 'km'),
          language: 'en',
        },
      }),
    ],
  ]);
  const plugin = {
    foundRuns: vi.fn<RunImportPlugin['foundRuns']>(async () => ({
      runs: [
        {
          workoutId: 'w1',
          planId: 'p1',
          source: { bundleId: 'com.apple.health', name: 'Health' },
          start: end,
          end,
          indoor: false,
          distanceM: 0,
          movingS: 0,
          elapsedS: 0,
          steps: [],
          track: [],
        },
      ],
      failed: 0,
      unreadable: [],
    })),
    efforts: vi.fn<RunImportPlugin['efforts']>(async () => ({ efforts: [] })),
  };
  const storage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, value);
      return true;
    },
  };
  return importPass({ plugin, storage }, { current: plan }, { current: 'p1' }, TODAY);
}

describe('importPass near local midnight', () => {
  it('logs a run that ends at 23:59 local time on that day', async () => {
    const planned = session('2026-12-07-run-1');
    const result = await importRun(planned, '2026-12-07T22:59:00Z');
    expect(logFor(result.plan, planned.id)).toMatchObject({ date: '2026-12-07', status: 'done' });
    expect(result.moved).toEqual([]);
  });

  it('logs a run that ends at 00:01 local time on the next day', async () => {
    const planned = session('2026-12-08-run-1');
    const result = await importRun(planned, '2026-12-07T23:01:00Z');
    expect(logFor(result.plan, planned.id)).toMatchObject({ date: '2026-12-08', status: 'done' });
    expect(result.moved).toEqual([]);
  });
});
