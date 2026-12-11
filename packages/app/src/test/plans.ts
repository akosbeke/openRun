import { generatePlan } from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import { FIXTURES } from '../lib/planSource';
import type { FixtureId } from '../lib/planSource';

export const fixturePlans = Object.fromEntries(
  FIXTURES.map((f) => [f.id, generatePlan(f.request)]),
) as Record<FixtureId, Plan>;
