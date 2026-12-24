import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { followPlace, openPlace, pushHash, swipeGoesBack } from '../../lib/navigation';
import { stepsFor } from '../../lib/setup/steps';
import { continueButton, renderStep } from '../../test/setupFlow';

beforeEach(() => {
  window.location.hash = '';
});

// Setup opened on the given pages, each pushed from the one before; the app follows the history
let stop: (() => void) | undefined;
const openOn = (...hashes: [string, ...string[]]) => {
  history.replaceState(null, '', hashes[0]);
  openPlace();
  stop = followPlace(() => undefined);
  for (const hash of hashes.slice(1)) pushHash(hash);
};
afterEach(() => stop?.());

const race = {
  kind: 'race',
  race: { date: '2027-03-06', distance: '10k', elevation: 'flat' },
} as const;

describe('SetupFlow', () => {
  it("goes to Today from the first step's Back in the first setup", () => {
    renderStep('kind');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/today');
  });

  it("goes back in the history to the page that opened the first setup from the first step's Back", async () => {
    act(() => pushHash('#/today?date=2026-12-11'));
    act(() => pushHash('#/setup/kind'));
    const { length } = history;
    renderStep('kind');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(window.location.hash).toBe('#/today?date=2026-12-11'));
    expect(history.length).toBe(length);
  });

  it("goes back in the history to the plan from the first step's Back of a new plan", async () => {
    act(() => pushHash('#/plan?date=2026-12-11'));
    act(() => pushHash('#/setup/kind'));
    const { length } = history;
    renderStep('kind', { mode: 'new' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(window.location.hash).toBe('#/plan?date=2026-12-11'));
    expect(history.length).toBe(length);
  });

  it('discards the draft and goes to Today on Close in the first setup', () => {
    openOn('#/setup/kind');
    const { clear } = renderStep('kind');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(clear).toHaveBeenCalledOnce();
    expect(window.location.hash).toBe('#/today');
  });

  it('goes back to the stored plan from the first step of a new plan', () => {
    renderStep('kind', { mode: 'new' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/plan');
  });

  it.each([
    ['#/plan', 'new'],
    ['#/plans', 'new'],
    ['#/plans', 'next'],
  ] as const)(
    'discards the draft on Close and goes back to %s, which opened a %s plan',
    async (hash, mode) => {
      openOn('#/today', hash, '#/setup/kind', '#/setup/race');
      const { clear } = renderStep('race', { mode, kind: 'race' });
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(clear).toHaveBeenCalledOnce();
      await waitFor(() => expect(window.location.hash).toBe(hash));
      expect(history.state).toEqual({ index: 1, from: '#/today' });
    },
  );

  it('goes back to the stored plan from the first step of a next plan, and Close leaves', () => {
    openOn('#/setup/kind');
    renderStep('kind', { mode: 'next' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(window.location.hash).toBe('#/plan');
    stop?.();
    openOn('#/setup/kind');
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
    expect(screen.getByRole('heading', { name: 'Your next plan starts' })).toBeTruthy();
    expect(screen.getByText('It starts once your current plan is over.')).toBeTruthy();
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

  it('lets the swipe go back where Back goes back in the history', () => {
    openOn('#/setup/kind', '#/setup/race');
    renderStep('race', { kind: 'race' });
    expect(swipeGoesBack()).toBe(true);
  });

  it('lets the swipe go back from the first step to the page that opened setup', () => {
    openOn('#/plan', '#/setup/kind');
    renderStep('kind', { mode: 'new' });
    expect(swipeGoesBack()).toBe(true);
  });

  it('keeps the swipe off when Back goes to a step that did not open this one', () => {
    openOn('#/setup/kind', '#/setup/preview', '#/setup/race');
    renderStep('race', { kind: 'race' });
    expect(swipeGoesBack()).toBe(false);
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
});
