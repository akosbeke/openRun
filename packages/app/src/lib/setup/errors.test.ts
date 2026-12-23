import { InvalidRequestError } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { setupMessage } from './errors';

describe('setupMessage', () => {
  it('words the problem of an answer', () => {
    const e = new InvalidRequestError('runner.longRunDay', 'must be one of the available days', {
      code: 'long-run-day',
    });
    expect(setupMessage(e, textFor('en'), 'km')).toBe(
      'Your long run has to be on one of the days you can run.',
    );
  });

  it('does not speak of a changed plan for a fault without a problem', () => {
    const e = new InvalidRequestError('race', 'must be an object');
    expect(setupMessage(e, textFor('en'), 'km')).toBe('No plan can be made from these answers.');
  });
});
