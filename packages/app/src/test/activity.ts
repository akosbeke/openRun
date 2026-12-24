import type { ActivityRecord, IsoDate } from '@plansays/engine';

// A yoga session of half an hour, as Health gives it
export const yogaOn = (date: IsoDate): ActivityRecord => ({
  id: `a-${date}`,
  source: { bundleId: 'com.apple.health.test' },
  start: `${date}T08:00:00.000Z`,
  end: `${date}T08:30:00.000Z`,
  date,
  type: 'yoga',
  durationS: 1800,
});
