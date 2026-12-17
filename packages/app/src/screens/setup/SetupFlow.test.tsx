import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';
import { pushHash } from '../../lib/navigation';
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
    expect(screen.getByText('Mon 1 Feb 2027').closest('.panel')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Today/ })).toBeNull();
    fireEvent.click(continueButton());
    expect(window.location.hash).toBe('#/setup/strength');
  });

  it('goes back from the race step to the kind step', () => {
    renderStep('race', { kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/setup/kind');
  });

  it('goes back to the step before it when another step opened this one', () => {
    act(() => pushHash('#/setup/preview'));
    act(() => pushHash('#/setup/race'));
    const { length } = history;
    renderStep('race', { kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/setup/kind');
    expect(history.length).toBe(length);
  });

  it('goes back in the history to the step that opened this one', async () => {
    act(() => pushHash('#/setup/kind'));
    act(() => pushHash('#/setup/race'));
    const { length } = history;
    renderStep('race', { kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(window.location.hash).toBe('#/setup/kind'));
    expect(history.length).toBe(length);
  });

  it.each(['Continue', 'Back'])('ignores the second click of a double one on %s', (name) => {
    renderStep('race', race);
    fireEvent.click(screen.getByRole('button', { name }), { detail: 2 });
    expect(window.location.hash).toBe('');
  });

  it('heads a step with a word as it is written, the title and the reason', () => {
    renderStep('you', { kind: 'race' });
    const title = screen.getByRole('heading', { level: 1, name: 'How do you run now?' });
    expect(title.className).toBe('page-title');
    expect(screen.getByText('About you')).toBeTruthy();
    expect(screen.getByText('Ability sets how fast the plan builds.')).toBeTruthy();
  });

  it('has round Back and Close buttons beside the line', () => {
    renderStep('race', { mode: 'new', kind: 'race' });
    for (const name of ['Back', 'Close']) {
      expect(screen.getByRole('button', { name }).className).toBe('icon-button');
    }
  });

  it('shows the step position on the progress line', () => {
    renderStep('race', { kind: 'race' });
    const bar = screen.getByRole('progressbar', {
      name: `Step 2 of ${stepsFor('race').length}`,
    });
    expect(bar.getAttribute('aria-valuemin')).toBe('1');
    expect(bar.getAttribute('aria-valuenow')).toBe('2');
    expect(bar.getAttribute('aria-valuemax')).toBe(String(stepsFor('race').length));
  });

  it('moves to the next step of the chosen kind on Continue', () => {
    renderStep('race', race);
    fireEvent.click(continueButton());
    expect(window.location.hash).toBe('#/setup/you');
  });

  it('shows the notice, the units, the plan kinds and the data actions in that order', () => {
    const dataActions = <button type="button">Export your data</button>;
    renderStep('kind', {}, { notice: 'Your data is deleted.', onUnit: vi.fn(), dataActions });
    const parts = [
      screen.getByRole('status'),
      screen.getByRole('group', { name: 'Units' }),
      screen.getByRole('button', { name: /^Train for a race/ }),
      screen.getByRole('button', { name: /^Recover/ }),
      screen.getByRole('button', { name: 'Export your data' }),
    ];
    expect(parts[0]?.textContent).toBe('Your data is deleted.');
    expect(parts[0]?.classList).toContain('panel');
    parts.slice(1).forEach((part, i) => {
      const order = parts[i]?.compareDocumentPosition(part) ?? 0;
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('shows the notice and the data actions on the first step only', () => {
    const dataActions = <button type="button">Export your data</button>;
    renderStep('race', { kind: 'race' }, { notice: 'Your data is deleted.', dataActions });
    expect(screen.queryByText('Your data is deleted.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export your data' })).toBeNull();
  });
});
