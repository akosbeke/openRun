import { useEffect } from 'react';
import { EngineError, problemOf } from '@openrun/engine';
import type { DistanceUnit, Problem, ProblemCode } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { describeError } from '@openrun/training';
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
  'date-year': FROM,
  'date-past': FROM,
  'date-outside-plan': FROM,
};

// What to log for an engine error without a problem, which is a fault the runner can't fix. Not its
// message, which can hold values of the plan or of the runner's health
export const faultOf = (e: unknown): string | undefined =>
  e instanceof EngineError && problemOf(e).code === 'general'
    ? `An engine error without a problem: ${describeError(e)}`
    : undefined;

// The sentence for an engine error; anything else is rethrown. It logs nothing, so a render can use it
export function errorText(e: unknown, text: Text, unit: DistanceUnit, own?: OwnMessages): string {
  if (!(e instanceof EngineError)) throw e;
  return wordProblem(problemOf(e), text, unit, own);
}

// Logs a fault found in a render once, until it is another
export function useLoggedFault(fault: string | undefined): void {
  useEffect(() => {
    if (fault !== undefined) console.error(fault);
  }, [fault]);
}

export function useProblemMessage(): (e: unknown, own?: OwnMessages) => string {
  const text = useText();
  const unit = useUnit();
  return (e, own) => {
    const fault = faultOf(e);
    if (fault !== undefined) console.error(fault);
    return errorText(e, text, unit, own);
  };
}
