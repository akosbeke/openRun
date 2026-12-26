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
  'openrun.track.',
  UNIT_KEY,
  THEME_KEY,
  LANGUAGE_KEY,
  HR_KEY,
  START_TIMES_KEY,
];

// Named under "Not in the file" in docs/DATA_FORMAT.md
const LEFT_OUT = [
  'openrun.format',
  'openrun.request',
  'openrun.plan.rejected',
  'openrun.archive-rejected',
  'openrun.fitness.rejected',
  'openrun.runSummaries.rejected',
  'openrun.startTimes.rejected',
  'openrun.setupDraft',
  'openrun.watch.off',
  'openrun.watch.clearPending',
  'openrun.watch.indoor',
  'openrun.watch.sync',
  'openrun.watch.sent',
  'openrun.calendar.on',
  'openrun.calendar.removePending',
  'openrun.intervals',
  'openrun.intervals.removePending',
  'openrun.backfill',
  'openrun.import',
  'openrun.import.failed',
  'openrun.sync',
  'openrun.restore.',
  'openrun.welcomed',
];

const sources = import.meta.glob<string>(
  ['../../**/*.{ts,tsx}', '!../../**/*.test.{ts,tsx}', '!../../test/**'],
  { eager: true, query: '?raw', import: 'default' },
);

describe('stored keys', () => {
  it('are all exported or left out on purpose', () => {
    const keys = Object.values(sources).flatMap((source) =>
      [...source.matchAll(/['"`](openrun\.[\w.-]*)/g)].map((match) => match[1]),
    );
    expect(keys).toContain(PLAN_KEY);
    const known = new Set<string | undefined>([...EXPORTED, ...LEFT_OUT]);
    expect(
      keys.filter((key) => !known.has(key)),
      'Export the new key and list it in EXPORTED, or list it in LEFT_OUT and in docs/DATA_FORMAT.md',
    ).toEqual([]);
  });
});
