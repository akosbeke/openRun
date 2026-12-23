import { fireEvent, screen, within } from '@testing-library/react';
import { recommendStyle } from '@plansays/engine';
import { textFor } from '@plansays/text';
import type { SetupDraft } from '../../../lib/setup/draft';
import { draftToRequest } from '../../../lib/setup/draft';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const explain = textFor('en').reason;

const answers: Partial<SetupDraft> = {
  kind: 'race',
  race: { date: '2027-03-04', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: { result: 'none' },
  startDate: '2026-12-14',
  strength: { mode: 'off' },
};

const group = (name: string) => within(screen.getByRole('group', { name }));
const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true';

describe('StyleStep', () => {
  it('stores the recommendation on first render and enables Continue', () => {
    const { draft } = renderStep('style', answers);
    expect(draft().style).toEqual({ volume: 'progressive', difficulty: 'challenging' });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('marks the recommended rows and shows the engine sentence', () => {
    renderStep('style', answers);
    const { style, reason } = recommendStyle(
      draftToRequest({
        ...answers,
        style: { volume: 'steady', difficulty: 'balanced' },
      } as SetupDraft),
    );
    expect(style.volume).toBe('progressive');
    expect(screen.getByText(explain(reason, 'km'))).toBeTruthy();
    expect(
      group('Weekly distance').getByRole('button', { name: /^Progressive/ }).textContent,
    ).toContain('Recommended');
    expect(
      group('Weekly distance').getByRole('button', { name: /^Steady/ }).textContent,
    ).not.toContain('Recommended');
    expect(group('Difficulty').getByRole('button', { name: /^Challenging/ }).textContent).toContain(
      'Recommended',
    );
    expect(pressed(group('Difficulty').getByRole('button', { name: /^Challenging/ }))).toBe(true);
  });

  it('keeps a choice the user changed, and keeps the Recommended marks on the recommendation', () => {
    const { draft } = renderStep('style', answers);
    fireEvent.click(group('Difficulty').getByRole('button', { name: /^Comfortable/ }));
    expect(draft().style).toEqual({ volume: 'progressive', difficulty: 'comfortable' });
    expect(group('Difficulty').getByRole('button', { name: /^Challenging/ }).textContent).toContain(
      'Recommended',
    );
  });

  it('keeps an existing style on revisit', () => {
    const { draft } = renderStep('style', {
      ...answers,
      style: { volume: 'steady', difficulty: 'balanced' },
    });
    expect(draft().style).toEqual({ volume: 'steady', difficulty: 'balanced' });
    expect(pressed(group('Weekly distance').getByRole('button', { name: /^Steady/ }))).toBe(true);
  });
});
