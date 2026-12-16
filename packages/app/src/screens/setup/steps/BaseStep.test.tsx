import { fireEvent, screen } from '@testing-library/react';
import { expectNoKm } from '../../../test/miles';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const ceiling = () => screen.getByLabelText('Weekly ceiling, km').textContent;
const milesCeiling = () => screen.getByLabelText('Weekly ceiling, miles').textContent;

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

  it('starts the ceiling at 25 miles and saves it as km with the length', () => {
    const { draft } = renderStep('base', { kind: 'base' }, { unit: 'mi' });
    expect(milesCeiling()).toBe('25');
    press('12 weeks');
    expect(draft().base?.ceilingKm).toBeCloseTo(40.2336, 6);
    expectNoKm();
  });

  it('shows a ceiling stored in km to the nearest 5 miles and steps from there', () => {
    const { draft } = renderStep('base', { kind: 'base', base: { ceilingKm: 40 } }, { unit: 'mi' });
    expect(milesCeiling()).toBe('25');
    press('12 weeks');
    expect(draft().base?.ceilingKm).toBe(40);
    press('Higher ceiling');
    expect(milesCeiling()).toBe('30');
    expect(draft().base?.ceilingKm).toBeCloseTo(48.28032, 6);
  });

  it.each([
    [5, 'Lower ceiling'],
    [95, 'Higher ceiling'],
  ])('stops the ceiling at %i miles', (miles, name) => {
    const base = { ceilingKm: miles * 1.609344 };
    renderStep('base', { kind: 'base', base }, { unit: 'mi' });
    expect(milesCeiling()).toBe(String(miles));
    expect(isDisabled(screen.getByRole('button', { name }))).toBe(true);
  });

  it('shows a stored ceiling above the range in miles and only lowers it', () => {
    const { draft } = renderStep(
      'base',
      { kind: 'base', base: { ceilingKm: 200 } },
      { unit: 'mi' },
    );
    expect(milesCeiling()).toBe('125');
    expect(isDisabled(screen.getByRole('button', { name: 'Higher ceiling' }))).toBe(true);
    expect(draft().base?.ceilingKm).toBe(200);
    press('Lower ceiling');
    expect(milesCeiling()).toBe('120');
    expect(draft().base?.ceilingKm).toBeCloseTo(193.12128, 6);
  });

  it('keeps the ceiling when the unit switches, also above the range of the new unit', () => {
    const base = { ceilingKm: 95 * 1.609344 };
    const { draft, setUnit } = renderStep('base', { kind: 'base', base }, { unit: 'mi' });
    setUnit('km');
    expect(ceiling()).toBe('155');
    expect(draft().base).toEqual(base);
    press('Lower ceiling');
    expect(draft().base?.ceilingKm).toBe(150);
  });

  // Ceilings the engine sets: after a race any whole km, after a level 1 run/walk plan 8 km
  it.each([
    [37, 42],
    [8, 13],
  ])('shows a stored ceiling of %i km as it is and steps up to %i', (km, next) => {
    const { draft } = renderStep('base', { kind: 'base', base: { ceilingKm: km } });
    expect(ceiling()).toBe(String(km));
    expect(isDisabled(screen.getByRole('button', { name: 'Lower ceiling' }))).toBe(km <= 10);
    press('Higher ceiling');
    expect(ceiling()).toBe(String(next));
    expect(draft().base?.ceilingKm).toBe(next);
  });

  it('shows a ceiling set in miles to the nearest 5 km', () => {
    const base = { ceilingKm: 30 * 1.609344 };
    const { draft } = renderStep('base', { kind: 'base', base });
    expect(ceiling()).toBe('50');
    press('Higher ceiling');
    expect(draft().base?.ceilingKm).toBe(55);
  });
});
