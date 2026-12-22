import { EngineError, problemOf } from '@openrun/engine';
import type { DistanceUnit, Problem, ProblemCode } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { useText } from './text';
import { useUnit } from './unit';

// The sentences a screen keeps for itself, as text or made from the problem
export type OwnMessages = {
  readonly [C in ProblemCode]?: string | ((problem: Extract<Problem, { code: C }>) => string);
};

export function wordProblem(
  problem: Problem,
  text: Text,
  unit: DistanceUnit,
  own: OwnMessages = {},
): string {
  const mine = own[problem.code] as string | ((p: Problem) => string) | undefined;
  return (typeof mine === 'function' ? mine(problem) : mine) ?? text.problem(problem, unit);
}

const FROM = 'Pick a Monday inside your plan, from today on.';

// For a sheet that changes the plan from a Monday on
export const MONDAY_MESSAGES: OwnMessages = {
  'bad-date': FROM,
  'date-past': FROM,
  'date-outside-plan': FROM,
};

// The sentence for an engine error; anything else is rethrown. One without a problem of its own is
// a fault the runner can't fix, so it is logged
export function problemMessage(
  e: unknown,
  text: Text,
  unit: DistanceUnit,
  own?: OwnMessages,
): string {
  if (!(e instanceof EngineError)) throw e;
  const problem = problemOf(e);
  if (problem.code === 'general') console.error(e);
  return wordProblem(problem, text, unit, own);
}

export function useProblemMessage(): (e: unknown, own?: OwnMessages) => string {
  const text = useText();
  const unit = useUnit();
  return (e, own) => problemMessage(e, text, unit, own);
}
