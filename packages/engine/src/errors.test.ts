import { describe, expect, it } from 'vitest';
import {
  EngineError,
  InvalidRequestError,
  PlanInvariantError,
  PlanTooLongError,
  PlanTooShortError,
} from './errors.js';

describe('errors', () => {
  it('InvalidRequestError exposes field and message', () => {
    const e = new InvalidRequestError('race.date', 'must be in the future');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('InvalidRequestError');
    expect(e.field).toBe('race.date');
    expect(e.message).toBe('must be in the future');
  });

  it('PlanTooShortError exposes weeks', () => {
    const e = new PlanTooShortError(3, 8);
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PlanTooShortError');
    expect(e.weeksAvailable).toBe(3);
    expect(e.minimumWeeks).toBe(8);
  });

  it('PlanTooLongError exposes the suggested start date', () => {
    const e = new PlanTooLongError('2026-12-07');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PlanTooLongError');
    expect(e.suggestedStartDate).toBe('2026-12-07');
  });

  it('PlanInvariantError exposes rule, week and detail', () => {
    const e = new PlanInvariantError('longRunShare', 4, 'too long');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('PlanInvariantError');
    expect(e.rule).toBe('longRunShare');
    expect(e.weekIndex).toBe(4);
    expect(e.detail).toBe('too long');
  });

  it('every engine error is an EngineError', () => {
    const errors = [
      new InvalidRequestError('f', 'm'),
      new PlanTooShortError(1, 2),
      new PlanTooLongError('2026-12-07'),
      new PlanInvariantError('r', 0, 'd'),
    ];
    for (const e of errors) expect(e).toBeInstanceOf(EngineError);
  });
});
