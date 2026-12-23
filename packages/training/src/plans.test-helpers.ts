/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { followOn, generatePlan } from '@plansays/engine';
import type { Plan, PlanRequest } from '@plansays/engine';

const IDS = [
  'benchmark',
  'runWalkFirstTimer',
  'beginner5k',
  'half205Hilly',
  'marathon315',
  'firstMarathonInjury',
  'baseOpenEnded',
  'recoveryAfterMarathon',
] as const;

type FixtureId = (typeof IDS)[number];

export const fixturePlans = Object.fromEntries(
  IDS.map((id) => {
    const json = readFileSync(new URL(`../../engine/fixtures/${id}.json`, import.meta.url), 'utf8');
    return [id, generatePlan(JSON.parse(json) as PlanRequest)];
  }),
) as Record<FixtureId, Plan>;

// The benchmark race plan and the recovery that follows it
export const raceChain = (): { race: Plan; recovery: Plan } => {
  const race = fixturePlans.benchmark;
  return { race, recovery: generatePlan(followOn(race)) };
};
