import { EngineError, InvalidRequestError, PlanInvariantError } from '@openrun/engine';
import { vi } from 'vitest';
import { ENGINE_BUG_MESSAGE, engineErrorMessage, invalidMessage } from './errors';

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

describe('invalidMessage for the goal time', () => {
  it('names the goal time, not its field', () => {
    const e = new InvalidRequestError(
      'race.goalTimeS',
      'must give a pace from 2:30 to 15:00 per km',
    );
    expect(invalidMessage(e)).toBe('Goal time must give a pace from 2:30 to 15:00 per km.');
  });
});

describe('engineErrorMessage', () => {
  it('prefers a field message over the generic sentence', () => {
    const e = new InvalidRequestError('trip.end', 'a trip lasts at most 28 days');
    expect(engineErrorMessage(e, { 'trip.end': 'Too long.' })).toBe('Too long.');
    expect(engineErrorMessage(e)).toBe('End a trip lasts at most 28 days.');
  });

  it('names a start date plainly', () => {
    const e = new InvalidRequestError('window.start', 'must be today or later');
    expect(engineErrorMessage(e)).toBe('The start date must be today or later.');
  });

  it('says an engine bug plainly and logs it', () => {
    const e = new PlanInvariantError('growth', 5, 'too steep');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(engineErrorMessage(e)).toBe(ENGINE_BUG_MESSAGE);
    expect(logged).toHaveBeenCalledWith(e);
    logged.mockRestore();
  });

  it('shows an internal engine fault and logs it', () => {
    const e = new EngineError('No return ramp band for 30 days off');
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(engineErrorMessage(e)).toBe('No return ramp band for 30 days off');
    expect(logged).toHaveBeenCalledWith(e);
    logged.mockRestore();
  });

  it('rethrows what is not an engine error', () => {
    expect(() => engineErrorMessage(new TypeError('boom'))).toThrow(TypeError);
  });
});
