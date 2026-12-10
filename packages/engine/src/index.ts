export { ENGINE_VERSION, generatePlan } from './generate.js';
export { explain } from './explain.js';
export { hrZones } from './hr.js';
export { diffPlans, extendPlan, recalibrate, regenerateFrom, repeatWeek } from './operations.js';
export { paceZones, predictRaceTimeS, vdotFromResult } from './vdot.js';
export {
  EngineError,
  InvalidRequestError,
  PlanInvariantError,
  PlanTooLongError,
  PlanTooShortError,
} from './errors.js';
export type * from './types.js';
