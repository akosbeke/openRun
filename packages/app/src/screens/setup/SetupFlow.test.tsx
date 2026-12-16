import { cleanup, fireEvent, screen } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { stepsFor } from '../../lib/setup/steps';
import { continueButton, renderStep } from '../../test/setupFlow';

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

  it('goes back to the stored plan from the first step of a next plan, and Close leaves', () => {
    renderStep('kind', { mode: 'next' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/plan');
    window.location.hash = '';
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(window.location.hash).toBe('#/plan');
  });

  it('names the first step of a next plan Next plan', () => {
    renderStep('kind', { mode: 'next' });
    expect(screen.getByText('Next plan')).toBeTruthy();
    expect(screen.queryByText('New plan')).toBeNull();
  });

  it('shows a fixed start date without choices and lets the flow go on', () => {
    renderStep(
      'start',
      { mode: 'next', kind: 'base', startDate: '2027-02-01' },
      { fixedStart: '2027-02-01' },
    );
    expect(screen.getByText('Mon 1 Feb 2027')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Today/ })).toBeNull();
    fireEvent.click(continueButton());
    expect(window.location.hash).toBe('#/setup/strength');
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

  it('shows the data actions under the notice on the first step only', () => {
    const dataActions = <button type="button">Export your data</button>;
    renderStep('kind', {}, { dataActions });
    screen.getByRole('button', { name: 'Export your data' });
    cleanup();
    renderStep('race', { kind: 'race' }, { dataActions });
    expect(screen.queryByRole('button', { name: 'Export your data' })).toBeNull();
  });
});
