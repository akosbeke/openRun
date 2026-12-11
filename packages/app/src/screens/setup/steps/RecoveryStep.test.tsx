import { fireEvent, screen } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

describe('RecoveryStep', () => {
  it('enables Continue once the race distance and date are set', () => {
    const { draft } = renderStep('recovery', { kind: 'recovery' });
    fireEvent.click(screen.getByRole('button', { name: 'Half marathon' }));
    expect(isDisabled(continueButton())).toBe(true);
    fireEvent.change(screen.getByLabelText('Race date'), { target: { value: '2026-12-06' } });
    expect(isDisabled(continueButton())).toBe(false);
    expect(draft().recovery).toEqual({ distance: 'half', date: '2026-12-06' });
  });

  it('lists the four standard distances', () => {
    renderStep('recovery', { kind: 'recovery', recovery: { distance: 'marathon' } });
    for (const name of ['5K', '10K', 'Half marathon']) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('false');
    }
    expect(screen.getByRole('button', { name: 'Marathon' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
