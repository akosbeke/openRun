import { cleanup, fireEvent, screen } from '@testing-library/react';
import { expectNoKm } from '../../../test/miles';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe('RaceStep', () => {
  it('enables Continue only once the date, distance and course are set', () => {
    const { draft } = renderStep('race', { kind: 'race' });
    type('Date', '2027-03-06');
    expect(isDisabled(continueButton())).toBe(true);
    press('10K');
    expect(isDisabled(continueButton())).toBe(true);
    press('Hilly');
    expect(isDisabled(continueButton())).toBe(false);
    expect(draft().race).toEqual({ date: '2027-03-06', distance: '10k', elevation: 'hilly' });
  });

  it('marks the chosen distance and course as pressed', () => {
    renderStep('race', { kind: 'race', race: { distance: 'half', elevation: 'rolling' } });
    expect(screen.getByRole('button', { name: 'Half' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '5K' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Rolling' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });

  it('accepts a custom distance in km', () => {
    const { draft } = renderStep('race', { kind: 'race' });
    press('Custom');
    expect(draft().race?.distance).toBeUndefined();
    type('Distance in km', '15.5');
    expect(draft().race?.distance).toEqual({ customM: 15500 });
    type('Distance in km', '0');
    expect(draft().race?.distance).toBeUndefined();
  });

  it('shows a stored custom distance', () => {
    renderStep('race', { kind: 'race', race: { distance: { customM: 21000 } } });
    expect(screen.getByRole('button', { name: 'Custom' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect((screen.getByLabelText('Distance in km') as HTMLInputElement).value).toBe('21');
  });

  it('clears the date when the input is emptied', () => {
    const { draft } = renderStep('race', { kind: 'race', race: { date: '2027-03-06' } });
    type('Date', '');
    expect(draft().race?.date).toBeUndefined();
  });

  it('keeps a typed race name as plain text', () => {
    const { draft } = renderStep('race', { kind: 'race' });
    type('Name (optional)', '<b>x</b>');
    expect((screen.getByLabelText('Name (optional)') as HTMLInputElement).value).toBe('<b>x</b>');
    expect(draft().race?.name).toBe('<b>x</b>');
    expect(document.querySelector('b')).toBeNull();
  });

  it('stores a goal time typed in setup as seconds', () => {
    const { draft } = renderStep('race', {
      kind: 'race',
      race: { date: '2027-03-06', distance: '10k', elevation: 'flat' },
    });
    type('Goal time (optional)', '50:00');
    expect(draft().race?.goalTimeS).toBe(3000);
    expect(isDisabled(continueButton())).toBe(false);
    type('Goal time (optional)', '');
    expect(draft().race).not.toHaveProperty('goalTimeS');
  });

  it('shows the hint and blocks Continue for a goal time that is not a time', () => {
    renderStep('race', {
      kind: 'race',
      race: { date: '2027-03-06', distance: '10k', elevation: 'flat' },
    });
    const hint = screen.getByRole('status');
    expect(hint.textContent).toBe('');
    type('Goal time (optional)', 'fast');
    expect(hint.textContent).toBe('Write the time as 22:30 or 1:05:00.');
    expect(isDisabled(continueButton())).toBe(true);
    type('Goal time (optional)', '50:00');
    expect(hint.textContent).toBe('');
    expect(screen.getByRole('status')).toBe(hint);
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('says the goal is a race-day target that leaves paces alone', () => {
    renderStep('race', { kind: 'race' });
    expect(screen.getByText("Your target for race day. Paces don't change.")).toBeTruthy();
  });

  it('shows a stored goal time', () => {
    renderStep('race', { kind: 'race', race: { goalTimeS: 3000 } });
    expect((screen.getByLabelText('Goal time (optional)') as HTMLInputElement).value).toBe('50:00');
  });

  it('shows a stored custom distance to the metre in km', () => {
    renderStep('race', { kind: 'race', race: { distance: { customM: 21098 } } });
    expect(input('Distance in km').value).toBe('21.098');
  });

  it('stores a custom distance in miles as metres and shows it again as typed', () => {
    const { draft } = renderStep('race', { kind: 'race' }, { unit: 'mi' });
    press('Custom');
    type('Distance in miles', '13');
    expect(draft().race?.distance).toEqual({ customM: 20921 });
    expectNoKm();
    cleanup();
    renderStep('race', draft(), { unit: 'mi' });
    expect(input('Distance in miles').value).toBe('13');
  });

  it('keeps the custom distance when the unit switches and Custom is pressed again', () => {
    const race = { distance: { customM: 15500 } };
    const { draft, setUnit } = renderStep('race', { kind: 'race', race });
    setUnit('mi');
    expect(input('Distance in miles').value).toBe('9.63');
    press('Custom');
    expect(draft().race?.distance).toEqual({ customM: 15500 });
    press('10K');
    press('Custom');
    expect(draft().race?.distance).toEqual({ customM: 15500 });
    setUnit('km');
    expect(input('Distance in km').value).toBe('15.5');
  });
});
