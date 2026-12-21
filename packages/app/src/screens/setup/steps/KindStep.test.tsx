import { fireEvent, screen } from '@testing-library/react';
import { beforeEach } from 'vitest';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

beforeEach(() => {
  window.location.hash = '';
});

const kindRow = (name: RegExp) => screen.getByRole('button', { name });

describe('KindStep', () => {
  it('lists the four plan kinds', () => {
    renderStep('kind');
    for (const name of [/Train for a race/, /Start running/, /Build a base/, /Recover/]) {
      expect(kindRow(name).getAttribute('aria-pressed')).toBe('false');
    }
  });

  it('enables Continue once a kind is chosen and goes to its first step', () => {
    renderStep('kind');
    expect(isDisabled(continueButton())).toBe(true);
    fireEvent.click(kindRow(/Build a base/));
    expect(kindRow(/Build a base/).getAttribute('aria-pressed')).toBe('true');
    expect(isDisabled(continueButton())).toBe(false);
    fireEvent.click(continueButton());
    expect(window.location.hash).toBe('#/setup/base');
  });

  it('keeps other answers when the kind changes', () => {
    const race = { date: '2027-03-06', distance: '10k', elevation: 'flat' } as const;
    const { draft } = renderStep('kind', { kind: 'race', race });
    fireEvent.click(kindRow(/Recover/));
    expect(draft()).toMatchObject({ kind: 'recovery', race });
  });

  it('clears the stored style when the kind changes, so the style step recommends again', () => {
    const style = { volume: 'progressive', difficulty: 'challenging' } as const;
    const { draft } = renderStep('kind', { kind: 'race', style });
    fireEvent.click(kindRow(/Train for a race/));
    expect(draft().style).toEqual(style);
    fireEvent.click(kindRow(/Build a base/));
    expect(draft().style).toBeUndefined();
  });

  it('has no units choice among the plan kinds', () => {
    renderStep('kind');
    expect(screen.queryByRole('group', { name: 'Units' })).toBeNull();
  });
});
