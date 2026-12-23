import { useEffect, useState } from 'react';
import { EngineError, problemOf } from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan, Problem, ProblemCode } from '@plansays/engine';
import type { Text } from '@plansays/text';
import { describeError } from '@plansays/training';
import { useText } from './text';
import { useUnit } from './unit';

// The sentences a screen keeps for itself, as text or made from the problem
export type OwnMessages = {
  readonly [C in ProblemCode]?: string | ((problem: Extract<Problem, { code: C }>) => string);
};

type OwnMessagesIn = (text: Text) => OwnMessages;

function wordProblem(
  problem: Problem,
  text: Text,
  unit: DistanceUnit,
  own: OwnMessages = {},
): string {
  const mine = own[problem.code] as string | ((p: Problem) => string) | undefined;
  return (typeof mine === 'function' ? mine(problem) : mine) ?? text.problem(problem, unit);
}

// For a sheet that changes the plan from a Monday on
export const mondayMessages = ({ shared: { pickMonday } }: Text): OwnMessages => ({
  'bad-date': pickMonday,
  'date-year': pickMonday,
  'date-past': pickMonday,
  'date-outside-plan': pickMonday,
});

// For a sheet that plans the weeks again from a Monday on. Nothing changes when the plan changed
// under the sheet, or when a week holds only a race
export const replanMessages = (text: Text, unit: DistanceUnit): OwnMessages => ({
  ...mondayMessages(text),
  'changes-nothing': text.problem({ code: 'no-effect' }, unit),
});

// Why time away or at altitude can't start on a date: before today, or outside the plan
export function startMessage(plan: Plan, start: IsoDate, today: IsoDate, { adjust }: Text): string {
  const words = adjust.startProblem;
  const first = plan.weeks[0]?.startDate;
  if (start < today) return words.past;
  return first !== undefined && start < first ? words.beforePlan(first) : words.afterPlan;
}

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

// The refusal on screen and what sets it; undefined clears it. The error is kept, not its sentence,
// so the sentence follows the language. own: the sentences the screen keeps for itself
export function useProblem(): readonly [
  sentence: string | undefined,
  show: (e: unknown, own?: OwnMessagesIn) => void,
] {
  const text = useText();
  const unit = useUnit();
  const [shown, setShown] = useState<{ e: EngineError; own?: OwnMessagesIn }>();
  const show = (e: unknown, own?: OwnMessagesIn) => {
    if (e === undefined) {
      setShown(undefined);
      return;
    }
    if (!(e instanceof EngineError)) throw e;
    const fault = faultOf(e);
    if (fault !== undefined) console.error(fault);
    setShown({ e, ...(own && { own }) });
  };
  return [shown && errorText(shown.e, text, unit, shown.own?.(text)), show];
}
