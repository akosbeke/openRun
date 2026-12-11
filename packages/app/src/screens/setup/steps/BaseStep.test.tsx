import { fireEvent, screen } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const ceiling = () => screen.getByLabelText('Weekly ceiling, km').textContent;

describe('BaseStep', () => {
  it('saves the shown ceiling with the chosen length', () => {
    const { draft } = renderStep('base', { kind: 'base' });
    expect(isDisabled(continueButton())).toBe(true);
    press('12 weeks');
    expect(draft().base).toEqual({ ceilingKm: 40, weeks: 12 });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('steps the ceiling in 5 km', () => {
    const { draft } = renderStep('base', { kind: 'base' });
    press('Higher ceiling');
    expect(ceiling()).toBe('45');
    press('Lower ceiling');
    press('Lower ceiling');
    expect(ceiling()).toBe('35');
    expect(draft().base?.ceilingKm).toBe(35);
  });

  it('stops the ceiling at its lowest value', () => {
    renderStep('base', { kind: 'base', base: { ceilingKm: 10 } });
    expect(isDisabled(screen.getByRole('button', { name: 'Lower ceiling' }))).toBe(true);
  });

  it('offers an open-ended base', () => {
    const { draft } = renderStep('base', { kind: 'base', base: { ceilingKm: 30 } });
    press(/Open-ended/);
    expect(draft().base).toEqual({ ceilingKm: 30, weeks: 'open' });
    expect(screen.getByRole('button', { name: /Open-ended/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
