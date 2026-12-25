import { fireEvent, screen, within } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const longRun = (name: string) =>
  within(screen.getByRole('group', { name: 'Long run day' })).getByRole('button', { name });
const availableDays = (name: string) =>
  within(screen.getByRole('group', { name: 'Days you can run' })).getByRole('button', { name });

describe('WeekStep', () => {
  it('limits long run choices to the available days', () => {
    renderStep('week', { kind: 'race', week: { availableDays: ['tue', 'sat'] } });
    expect((longRun('Saturday') as HTMLButtonElement).disabled).toBe(false);
    expect((longRun('Monday') as HTMLButtonElement).disabled).toBe(true);
  });

  it('clears the long run day when its day is deselected', () => {
    const { draft } = renderStep('week', {
      kind: 'race',
      week: { runsPerWeek: 3, availableDays: ['tue', 'thu', 'sat'], longRunDay: 'sat' },
    });
    fireEvent.click(availableDays('Saturday'));
    expect(draft().week?.availableDays).toEqual(['tue', 'thu']);
    expect(draft().week?.longRunDay).toBeUndefined();
    expect(isDisabled(continueButton())).toBe(true);
  });

  it('enables Continue with days and a long run day, saving the shown runs per week', () => {
    const { draft } = renderStep('week', { kind: 'race' });
    for (const d of ['Tuesday', 'Thursday', 'Saturday', 'Sunday'])
      fireEvent.click(availableDays(d));
    fireEvent.click(longRun('Sunday'));
    expect(draft().week).toEqual({
      runsPerWeek: 4,
      availableDays: ['tue', 'thu', 'sat', 'sun'],
      longRunDay: 'sun',
    });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('changes runs per week within 2 to 7', () => {
    const { draft } = renderStep('week', { kind: 'race', week: { runsPerWeek: 7 } });
    expect(screen.getByRole('button', { name: 'More runs' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    press('More runs');
    expect(draft().week?.runsPerWeek).toBe(7);
    press('Fewer runs');
    expect(draft().week?.runsPerWeek).toBe(6);
  });

  it('notes gently when runs per week exceed the days chosen', () => {
    renderStep('week', {
      kind: 'race',
      week: { runsPerWeek: 2, availableDays: ['tue', 'sat'], longRunDay: 'sat' },
    });
    // After the stepper's own output
    const hint = screen.getAllByRole('status').at(-1);
    expect(hint?.textContent).toBe('');
    press('More runs');
    expect(hint?.textContent).toBe(
      '3 runs need 3 days, and you picked 2. Add a day or run less often.',
    );
    press('Fewer runs');
    expect(hint?.textContent).toBe('');
    expect(screen.getAllByRole('status').at(-1)).toBe(hint);
  });

  it('shows no note when enough days are chosen', () => {
    renderStep('week', {
      kind: 'race',
      week: { runsPerWeek: 2, availableDays: ['tue', 'sat'], longRunDay: 'sat' },
    });
    expect(screen.queryByText(/runs need/)).toBeNull();
  });
});
