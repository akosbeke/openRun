import { InvalidRequestError } from '@openrun/engine';
import { invalidMessage } from './errors';

describe('invalidMessage', () => {
  it('names a known field in words', () => {
    const e = new InvalidRequestError('runner.longRunDay', 'must be one of the available days');
    expect(invalidMessage(e)).toBe('The long run day must be one of the available days.');
  });

  it('falls back to the last part of an unknown field, split into words', () => {
    const e = new InvalidRequestError('runner.runsPerWeek', 'must be at least 1');
    expect(invalidMessage(e)).toBe('Runs per week must be at least 1.');
  });

  it('says field identifiers inside the message in words', () => {
    const e = new InvalidRequestError('race.date', 'must be after startDate');
    expect(invalidMessage(e)).toBe('The race date must be after the start date.');
  });

  it('drops array indexes from the field', () => {
    const e = new InvalidRequestError('fitness.results[0].date', 'must not be after race.date');
    expect(invalidMessage(e)).toBe('The result date must not be after the race date.');
  });
});
