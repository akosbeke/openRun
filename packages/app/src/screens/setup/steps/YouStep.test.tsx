import { fireEvent, screen } from '@testing-library/react';
import { expectNoKm } from '../../../test/miles';
import { continueButton, expectHiddenLabel, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('YouStep', () => {
  it('names the groups for screen readers only, as the page says it already', () => {
    renderStep('you', { kind: 'race' });
    expectHiddenLabel('Ability');
    expectHiddenLabel('Injuries in the last year');
  });

  it('shows the five abilities with their descriptions', () => {
    renderStep('you', { kind: 'race' });
    for (const name of ['New', 'Returning', 'Regular', 'Advanced', 'Competitive']) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    expect(screen.getByText('Just starting, or running under 15 km a week.')).toBeTruthy();
    expect(
      screen.getByText('You train to race, with intervals and tempo most weeks.'),
    ).toBeTruthy();
  });

  it('needs an ability and an injury answer before Continue', () => {
    const { draft } = renderStep('you', { kind: 'race' });
    press('Regular You run most weeks and can do 5\u00a0km comfortably.');
    expect(draft().you?.level).toBe(3);
    expect(isDisabled(continueButton())).toBe(true);
    press('No');
    expect(draft().you?.injuryHistory).toBe(false);
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('asks for an optional note only after Yes', () => {
    const { draft } = renderStep('you', { kind: 'race' });
    expect(screen.queryByLabelText(/What happened/)).toBeNull();
    press('Yes');
    expect(draft().you?.injuryHistory).toBe(true);
    fireEvent.change(screen.getByLabelText(/What happened/), { target: { value: '<b>shin</b>' } });
    expect(draft().you?.injuryNotes).toBe('<b>shin</b>');
    expect(document.querySelector('b')).toBeNull();
  });

  it('keeps the note when switching to No', () => {
    const { draft } = renderStep('you', {
      kind: 'race',
      you: { injuryHistory: true, injuryNotes: 'shin' },
    });
    press('No');
    expect(draft().you?.injuryNotes).toBe('shin');
  });

  it('keeps the stored style for the same answers and clears it when the level changes', () => {
    const style = { volume: 'progressive', difficulty: 'challenging' } as const;
    const you = { level: 3, injuryHistory: false } as const;
    const { draft } = renderStep('you', { kind: 'race', you, style });
    press('Regular You run most weeks and can do 5\u00a0km comfortably.');
    press('No');
    expect(draft().style).toEqual(style);
    press('Advanced You regularly run 10\u00a0km+ and do some structured sessions.');
    expect(draft().style).toBeUndefined();
  });

  it('clears the stored style when the injury answer changes', () => {
    const style = { volume: 'progressive', difficulty: 'challenging' } as const;
    const { draft } = renderStep('you', {
      kind: 'race',
      you: { level: 3, injuryHistory: false },
      style,
    });
    press('Yes');
    expect(draft().style).toBeUndefined();
  });

  it('describes the abilities in miles', () => {
    renderStep('you', { kind: 'race' }, { unit: 'mi' });
    for (const text of [
      'Just starting, or running under 10 miles a week.',
      'You run most weeks and can do 3 miles comfortably.',
      'You regularly run 6 miles+ and do some structured sessions.',
    ]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expectNoKm();
  });
});
