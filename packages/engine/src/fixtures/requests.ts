import type { PlanRequest } from '../types.js';

export function benchmarkRequest(): PlanRequest {
  return {
    kind: 'race',
    startDate: '2026-11-23',
    race: { date: '2027-01-24', distance: '10k', elevation: 'flat' },
    runner: {
      level: 4,
      runsPerWeek: 4,
      availableDays: ['mon', 'tue', 'thu', 'sat'],
      longRunDay: 'mon',
      injuryHistory: false,
      age: 35,
    },
    fitness: {
      results: [{ distanceM: 10000, timeS: 3120, date: '2026-11-15' }],
      weeklyVolumeKm: 34,
      longestRunKm: 11,
    },
    style: { volume: 'progressive', difficulty: 'challenging' },
    strength: {
      enabled: true,
      sessionsPerWeek: 2,
      availableDays: ['wed', 'thu'],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 75,
      equipment: 'gym',
    },
  };
}
