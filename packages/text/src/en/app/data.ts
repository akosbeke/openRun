import type { DistanceUnit, PlanRequest } from '@openrun/engine';
import type { Shared } from './shared.js';

// The runner's data: their server, export and restore
export function dataText({ ago, planName }: Shared) {
  return {
    // minutes: since then
    lastSynced: (minutes: number) => `Synced ${ago(minutes)}`,
    // In a line of facts about one side's training
    lastChanged: (minutes: number) => `changed ${ago(minutes)}`,
    // Applying a held change would start this plan
    recheckStart: (request: PlanRequest, unit: DistanceUnit) =>
      `This starts ${planName(request, unit)} in place of the plan on your server.`,
  };
}
