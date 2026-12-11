import type { PlanRequest, Runner, StrengthPrefs, Style } from '../types.js';
import { benchmarkRequest } from './requests.js';

// Dates are relative to Monday 2026-12-14
const START = '2026-12-14';
const style: Style = { volume: 'progressive', difficulty: 'balanced' };
const noStrength: StrengthPrefs = {
  enabled: false,
  sessionsPerWeek: 0,
  availableDays: [],
  legDay: 'withHardRuns',
  focus: 'overall',
  minutes: 45,
  equipment: 'gym',
};
const strength: StrengthPrefs = {
  enabled: true,
  sessionsPerWeek: 2,
  availableDays: ['tue', 'thu'],
  legDay: 'withHardRuns',
  focus: 'overall',
  minutes: 45,
  equipment: 'gym',
};

const marathonRunner: Runner = {
  level: 5,
  runsPerWeek: 6,
  availableDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sun'],
  longRunDay: 'sun',
  injuryHistory: false,
  age: 38,
};

export const RUNNERS: Record<string, PlanRequest> = {
  benchmark: benchmarkRequest(),
  runWalkFirstTimer: {
    kind: 'runWalk',
    startDate: START,
    runner: {
      level: 1,
      runsPerWeek: 3,
      availableDays: ['mon', 'wed', 'sat'],
      longRunDay: 'sat',
      injuryHistory: false,
      canRunContinuouslyMinutes: 2,
    },
    fitness: { results: [] },
    style: { volume: 'steady', difficulty: 'comfortable' },
    strength: noStrength,
  },
  beginner5k: {
    kind: 'race',
    startDate: START,
    race: { date: '2027-02-21', distance: '5k', elevation: 'flat' },
    runner: {
      level: 1,
      runsPerWeek: 3,
      availableDays: ['tue', 'thu', 'sun'],
      longRunDay: 'sun',
      injuryHistory: false,
      canRunContinuouslyMinutes: 10,
    },
    fitness: { results: [] },
    style: { volume: 'steady', difficulty: 'comfortable' },
    strength: noStrength,
  },
  half205Hilly: {
    kind: 'race',
    startDate: START,
    race: { date: '2027-03-21', distance: 'half', elevation: 'hilly' },
    runner: {
      level: 3,
      runsPerWeek: 3,
      availableDays: ['tue', 'thu', 'sun'],
      longRunDay: 'sun',
      injuryHistory: false,
      age: 42,
    },
    fitness: {
      results: [{ distanceM: 21097.5, timeS: 7500, date: '2026-11-22' }],
      weeklyVolumeKm: 28,
      longestRunKm: 14,
    },
    style,
    strength,
  },
  marathon315: {
    kind: 'race',
    startDate: START,
    race: { date: '2027-04-18', distance: 'marathon', elevation: 'flat' },
    runner: marathonRunner,
    fitness: {
      results: [{ distanceM: 42195, timeS: 11700, date: '2026-10-11' }],
      weeklyVolumeKm: 60,
      longestRunKm: 28,
    },
    style: { volume: 'progressive', difficulty: 'challenging' },
    strength: { ...strength, availableDays: ['tue', 'thu'] },
  },
  firstMarathonInjury: {
    kind: 'race',
    startDate: START,
    race: { date: '2027-04-04', distance: 'marathon', elevation: 'rolling' },
    runner: {
      level: 2,
      runsPerWeek: 4,
      availableDays: ['tue', 'wed', 'fri', 'sun'],
      longRunDay: 'sun',
      injuryHistory: true,
      injuryNotes: 'Shin splints two years ago',
      age: 45,
    },
    fitness: {
      results: [{ distanceM: 10000, timeS: 3300, date: '2026-11-29' }],
      weeklyVolumeKm: 30,
      longestRunKm: 14,
    },
    style: { volume: 'steady', difficulty: 'comfortable' },
    strength,
  },
  baseOpenEnded: {
    kind: 'base',
    startDate: START,
    base: { ceilingKm: 40 },
    runner: {
      level: 3,
      runsPerWeek: 4,
      availableDays: ['mon', 'wed', 'fri', 'sun'],
      longRunDay: 'sun',
      injuryHistory: false,
      age: 33,
    },
    fitness: {
      results: [{ distanceM: 5000, timeS: 1560, date: '2026-11-15' }],
      weeklyVolumeKm: 25,
      longestRunKm: 10,
    },
    style,
    strength: noStrength,
  },
  recoveryAfterMarathon: {
    kind: 'recovery',
    startDate: '2027-04-19',
    recoveringFrom: { distance: 'marathon', date: '2027-04-18' },
    runner: marathonRunner,
    fitness: {
      results: [{ distanceM: 42195, timeS: 11700, date: '2027-04-18' }],
      weeklyVolumeKm: 60,
      longestRunKm: 32,
    },
    style: { volume: 'steady', difficulty: 'comfortable' },
    strength: noStrength,
  },
};
