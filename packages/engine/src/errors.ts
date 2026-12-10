import type { IsoDate } from './types.js';

export class InvalidRequestError extends Error {
  override readonly name = 'InvalidRequestError';
  constructor(
    readonly field: string,
    message: string,
  ) {
    super(message);
  }
}

export class PlanTooShortError extends Error {
  override readonly name = 'PlanTooShortError';
  constructor(
    readonly weeksAvailable: number,
    readonly minimumWeeks: number,
  ) {
    super(`Plan needs at least ${minimumWeeks} weeks, only ${weeksAvailable} available`);
  }
}

export class PlanTooLongError extends Error {
  override readonly name = 'PlanTooLongError';
  constructor(readonly suggestedStartDate: IsoDate) {
    super(`Race is too far away; latest sensible start date is ${suggestedStartDate}`);
  }
}

export class PlanInvariantError extends Error {
  override readonly name = 'PlanInvariantError';
  constructor(
    readonly rule: string,
    readonly weekIndex: number,
    readonly detail: string,
  ) {
    super(`Plan invariant "${rule}" violated in week ${weekIndex}: ${detail}`);
  }
}
