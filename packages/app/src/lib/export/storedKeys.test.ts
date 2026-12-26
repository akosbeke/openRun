import { describe, expect, it } from 'vitest';
import { ACTIVITIES_KEY } from '../activityStore';
import { ARCHIVE_KEY } from '../archiveStore';
import { FITNESS_KEY } from '../fitnessLog';
import { HR_KEY } from '../hrSetting';
import { LANGUAGE_KEY } from '../language';
import { PLAN_KEY } from '../planStore';
import { RUN_SUMMARIES_KEY } from '../runStore';
import { START_TIMES_KEY } from '../startTimeStore';
import { THEME_KEY } from '../theme';
import { UNIT_KEY } from '../unit';

const EXPORTED = [
  PLAN_KEY,
  ARCHIVE_KEY,
  FITNESS_KEY,
  RUN_SUMMARIES_KEY,
  ACTIVITIES_KEY,
  'plansays.track.',
  UNIT_KEY,
  THEME_KEY,
  LANGUAGE_KEY,
  HR_KEY,
  START_TIMES_KEY,
];

// Named under "Not in the file" in docs/DATA_FORMAT.md
const LEFT_OUT = [
  'plansays.format',
  'plansays.request',
  'plansays.plan.rejected',
  'plansays.archive-rejected',
  'plansays.fitness.rejected',
  'plansays.runSummaries.rejected',
  'plansays.startTimes.rejected',
  'plansays.setupDraft',
  'plansays.watch.off',
  'plansays.watch.clearPending',
  'plansays.watch.indoor',
  'plansays.watch.sync',
  'plansays.watch.sent',
  'plansays.calendar.on',
  'plansays.calendar.removePending',
  'plansays.intervals',
  'plansays.intervals.removePending',
  'plansays.backfill',
  'plansays.import',
  'plansays.import.failed',
  'plansays.sync',
  'plansays.restore.',
  'plansays.welcomed',
];

const sources = import.meta.glob<string>(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!../../test/**'],
  { eager: true, query: '?raw', import: 'default' },
);

describe('stored keys', () => {
  it('are all exported or left out on purpose', () => {
    const keys = Object.values(sources).flatMap((source) =>
      [...source.matchAll(/['"`](plansays\.[\w.-]*)/g)].map((match) => match[1]),
    );
    expect(keys).toContain(PLAN_KEY);
    const known = new Set<string | undefined>([...EXPORTED, ...LEFT_OUT]);
    expect(
      keys.filter((key) => !known.has(key)),
      'Export the new key and list it in EXPORTED, or list it in LEFT_OUT and in docs/DATA_FORMAT.md',
    ).toEqual([]);
  });
});
