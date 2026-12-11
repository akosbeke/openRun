import { addTuneUp, generatePlan } from '@openrun/engine';
import type { Plan } from '@openrun/engine';
import { FIXTURES } from '../lib/planSource';
import type { FixtureId } from '../lib/planSource';

export const fixturePlans = Object.fromEntries(
  FIXTURES.map((f) => [f.id, generatePlan(f.request)]),
) as Record<FixtureId, Plan>;

export const withTuneUp = (
  plan: Plan,
  race: Parameters<typeof addTuneUp>[1],
  today = '2026-12-11',
): Plan => addTuneUp(plan, race, today).proposed;
