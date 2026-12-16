/// <reference types="node" />
// The plan scripts/ios-simtest.sh puts into a fresh app, so its tests don't tap through setup.
// Plain Node runs this file, so it can't import the app's modules.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generatePlan } from '@openrun/engine';
import type { PlanRequest } from '@openrun/engine';

// The plan createBasePlan() in AppUITests makes, as the app saves it
export function planDocument(today: string): string {
  const request: PlanRequest = {
    kind: 'base',
    startDate: today,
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
    version: 2,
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

function main(folder: string | undefined): void {
  if (folder === undefined) throw new Error('Usage: node simtestPlan.ts <folder>');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'openrun.plan.json'), planDocument(localDate(new Date())));
  writeFileSync(join(folder, 'openrun.unit.json'), 'km');
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2]);
}
