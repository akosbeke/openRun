import type { DistanceUnit, PlanRequest } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { draftToRequest } from './draft';
import type { SetupDraft } from './draft';
import { stepsFor } from './steps';
import type { AnswerStep } from './steps';

function describe(r: PlanRequest, step: AnswerStep, unit: DistanceUnit, text: Text): string {
  const { builtFrom } = text.setup;
  switch (step) {
    case 'race':
      if (r.kind !== 'race') throw new Error('The race step needs a race plan');
      return builtFrom.race(r.race, unit);
    case 'base':
      if (r.kind !== 'base') throw new Error('The base step needs a base plan');
      return builtFrom.base(r.base, unit);
    case 'recovery':
      if (r.kind !== 'recovery') throw new Error('The recovery step needs a recovery plan');
      return builtFrom.recovery(r.recoveringFrom, unit);
    case 'you':
      return builtFrom.you(r.runner);
    case 'week':
      return builtFrom.week(r.runner);
    case 'fitness':
      return builtFrom.fitness(r.fitness, unit);
    case 'runWalk':
      return builtFrom.runWalk(r.runner.canRunContinuouslyMinutes ?? 0);
    case 'start':
      return builtFrom.start(r.startDate);
    case 'strength':
      return builtFrom.strength(r.strength);
    case 'style':
      return builtFrom.style(r.style);
  }
}

// One plain sentence per answered step, for the preview's "Built from" list
export function builtFrom(
  d: SetupDraft,
  unit: DistanceUnit,
  text: Text,
): { step: AnswerStep; text: string }[] {
  const request = draftToRequest(d);
  return stepsFor(request.kind)
    .filter((step): step is AnswerStep => step !== 'kind' && step !== 'preview')
    .map((step) => ({ step, text: describe(request, step, unit, text) }));
}
