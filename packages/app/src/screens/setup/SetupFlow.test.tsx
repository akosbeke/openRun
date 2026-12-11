import { fireEvent, screen } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { stepsFor } from '../../lib/setup/steps';
import { continueButton, isDisabled, renderStep } from '../../test/setupFlow';

beforeEach(() => {
  window.location.hash = '';
});

const race = {
  kind: 'race',
  race: { date: '2027-03-06', distance: '10k', elevation: 'flat' },
} as const;

describe('SetupFlow', () => {
  it('hides Back and Close on the first step of a first plan', () => {
    renderStep('kind');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('goes back to the stored plan from the first step of a new plan', () => {
    renderStep('kind', { mode: 'new' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/plan');
  });

  it('discards the draft and returns to the plan on Close', () => {
    const { clear } = renderStep('race', { mode: 'new', kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(clear).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/plan');
  });

  it('goes back from the race step to the kind step', () => {
    renderStep('race', { kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/setup/kind');
  });

  it('shows the step position on the progress line', () => {
    renderStep('race', { kind: 'race' });
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-valuemax')).toBe(String(stepsFor('race').length));
  });

  it('moves to the next step of the chosen kind on Continue', () => {
    renderStep('race', race);
    fireEvent.click(continueButton());
    expect(window.location.hash).toBe('#/setup/you');
  });

  it('shows a placeholder for steps still to come and keeps Continue disabled', () => {
    renderStep('preview', race);
    expect(screen.getByText('Coming next')).toBeTruthy();
    expect(isDisabled(continueButton())).toBe(true);
  });
});
