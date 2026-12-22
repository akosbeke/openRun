import type { Problem } from './problem.js';
import type { IsoDate } from './types.js';

export class EngineError extends Error {
  operation?: string; // the operation that hit it, for the log
  constructor(
    message: string,
    // What the runner can get wrong; none for a fault only a bug or bad data can cause
    readonly problem?: Problem,
  ) {
    super(message);
  }
}

// A state the engine's own rules exclude. fault: what a log can name without the values
export class EngineFaultError extends EngineError {
  override readonly name = 'EngineFaultError';
  constructor(
    readonly fault:
      'missed-run' | 'no-week-group' | 'return-band' | 'unchecked-record' | 'uncovered-record',
    message: string,
  ) {
    super(message);
  }
}

export class InvalidRequestError extends EngineError {
  override readonly name = 'InvalidRequestError';
  constructor(
    readonly field: string,
    message: string,
    problem?: Problem,
  ) {
    super(message, problem);
  }
}

// A field the object may not have, named by a key of the data
export class UnknownFieldError extends InvalidRequestError {}

export class PlanTooShortError extends EngineError {
  override readonly name = 'PlanTooShortError';
  constructor(
    readonly weeksAvailable: number,
    readonly minimumWeeks: number,
  ) {
    super(`Plan needs at least ${minimumWeeks} weeks, only ${weeksAvailable} available`, {
      code: 'plan-too-short',
      params: { minWeeks: minimumWeeks, availableWeeks: weeksAvailable },
    });
  }
}

export class PlanTooLongError extends EngineError {
  override readonly name = 'PlanTooLongError';
  constructor(readonly suggestedStartDate: IsoDate) {
    super(`Race is too far away; latest sensible start date is ${suggestedStartDate}`, {
      code: 'plan-too-long',
      params: { start: suggestedStartDate },
    });
  }
}

export class PlanInvariantError extends EngineError {
  override readonly name = 'PlanInvariantError';
  constructor(
    readonly rule: string,
    readonly weekIndex: number,
    readonly detail: string,
  ) {
    super(`Plan invariant "${rule}" violated in week ${weekIndex}: ${detail}`);
  }
}
