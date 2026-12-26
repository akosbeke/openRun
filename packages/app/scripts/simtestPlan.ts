/// <reference types="node" />
// The plan scripts/ios-simtest.sh puts into a fresh app, so its tests don't tap through setup.
// Plain Node runs this file, so it can't import the app's modules.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generatePlan } from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';

// plansays.format as the app writes it; without it the data would look like a test version's
export const STORED_FORMAT = '7';

// The plan createBasePlan() in AppUITests makes, as the app saves it
export function planDocument(startDate: string): string {
  const request: PlanRequest = {
    kind: 'base',
    startDate,
    base: { weeks: 8, ceilingKm: 40 },
    runner: {
      level: 3,
      runsPerWeek: 4,
      availableDays: ['tue', 'thu', 'sat', 'sun'],
      longRunDay: 'sun',
      injuryHistory: false,
    },
    fitness: { results: [], weeklyVolumeKm: 30, longestRunKm: 12 },
    style: { volume: 'progressive', difficulty: 'balanced' },
    strength: {
      enabled: false,
      sessionsPerWeek: 0,
      availableDays: [],
      legDay: 'withHardRuns',
      focus: 'overall',
      minutes: 45,
      equipment: 'gym',
    },
  };
  return JSON.stringify({
    version: 3,
    plan: generatePlan(request),
    history: [],
    currentId: 'simtest',
    fallback: false,
    goalDismissed: false,
  });
}

function localDate(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function planStart(today: string, daysBack: number): string {
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - daysBack);
  return start.toISOString().slice(0, 10);
}

function main(folder: string | undefined, daysBack = '0'): void {
  if (folder === undefined || !/^\d+$/.test(daysBack)) {
    throw new Error('Usage: node simtestPlan.ts <folder> [daysBack]');
  }
  mkdirSync(folder, { recursive: true });
  const start = planStart(localDate(new Date()), Number(daysBack));
  writeFileSync(join(folder, 'plansays.format.json'), STORED_FORMAT);
  writeFileSync(join(folder, 'plansays.plan.json'), planDocument(start));
  writeFileSync(join(folder, 'plansays.unit.json'), 'km');
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2], process.argv[3]);
}
