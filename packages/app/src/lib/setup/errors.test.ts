import { InvalidRequestError } from '@openrun/engine';
import { textFor } from '@openrun/text';
import { vi } from 'vitest';
import { setupMessage } from './errors';

describe('setupMessage', () => {
  it('words the problem of an answer', () => {
    const e = new InvalidRequestError('runner.longRunDay', 'must be one of the available days', {
      code: 'long-run-day',
    });
    expect(setupMessage(e, textFor('en'), 'km')).toBe(
      'The long run day must be one of the available days.',
    );
  });

  it('does not speak of a changed plan for a fault without a problem', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const e = new InvalidRequestError('race', 'must be an object');
    expect(setupMessage(e, textFor('en'), 'km')).toBe('No plan can be made from these answers.');
    expect(logged).toHaveBeenCalledExactlyOnceWith(e);
    logged.mockRestore();
  });
});
