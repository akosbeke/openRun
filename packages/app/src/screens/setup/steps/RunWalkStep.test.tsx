import { fireEvent, screen } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('RunWalkStep', () => {
  it('stores the shown 0 on first render, so Continue is enabled and "Not yet" is selected', () => {
    const { draft } = renderStep('runWalk', { kind: 'runWalk' });
    expect(draft().runWalk?.minutes).toBe(0);
    expect(isDisabled(continueButton())).toBe(false);
    expect(screen.getByRole('button', { name: /^Not yet/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('"Not yet" sets 0 minutes again after another value', () => {
    const { draft } = renderStep('runWalk', { kind: 'runWalk', runWalk: { minutes: 5 } });
    press('Not yet We start with short jogs between walks.');
    expect(draft().runWalk?.minutes).toBe(0);
  });

  it('sets a common value from its row', () => {
    const { draft } = renderStep('runWalk', { kind: 'runWalk' });
    press('10\u00a0minutes');
    expect(draft().runWalk?.minutes).toBe(10);
    expect(
      screen.getByRole('button', { name: '10\u00a0minutes' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('steps minutes between 0 and 30', () => {
    const { draft } = renderStep('runWalk', { kind: 'runWalk', runWalk: { minutes: 30 } });
    const more = screen.getByRole<HTMLButtonElement>('button', { name: 'More minutes' });
    expect(more.getAttribute('aria-disabled')).toBe('true');
    // Not disabled, as a pressed button would lose the focus
    expect(more.disabled).toBe(false);
    press('More minutes');
    expect(draft().runWalk?.minutes).toBe(30);
    press('Fewer minutes');
    expect(draft().runWalk?.minutes).toBe(29);
  });
});
