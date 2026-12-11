import { fireEvent, screen, within } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe('FitnessStep', () => {
  it('lets "No recent time" with weekly km and longest run enable Continue', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    press('No recent time We estimate from your ability and check it with a time trial early on.');
    expect(draft().fitness?.result).toBe('none');
    expect(isDisabled(continueButton())).toBe(true);
    type('Weekly km, last 4 wks', '38');
    type('Longest run, km', '17');
    expect(draft().fitness).toMatchObject({ weeklyVolumeKm: 38, longestRunKm: 17 });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('stores a result only once distance, a valid time and a past date are set', () => {
    const { draft } = renderStep('fitness', {
      kind: 'race',
      fitness: { weeklyVolumeKm: 38, longestRunKm: 17 },
    });
    press('10K');
    type('Time', '52:00');
    expect(draft().fitness?.result).toBeUndefined();
    type('Date', '2026-11-14');
    expect(draft().fitness?.result).toEqual({
      distanceM: 10000,
      timeS: 3120,
      date: '2026-11-14',
    });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('hints at the time format and stores nothing when the time does not parse', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    press('5K');
    type('Date', '2026-11-14');
    type('Time', '52');
    expect(screen.getByText('Write the time as 52:00 or 1:45:30.')).toBeTruthy();
    expect(draft().fitness?.result).toBeUndefined();
    type('Time', '25:10');
    expect(screen.queryByText('Write the time as 52:00 or 1:45:30.')).toBeNull();
    expect(draft().fitness?.result).toMatchObject({ distanceM: 5000, timeS: 1510 });
  });

  it('rejects a future date inline and does not store it', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    press('10K');
    type('Time', '52:00');
    type('Date', '2999-01-01');
    expect(screen.getByText('That date is in the future.')).toBeTruthy();
    expect(draft().fitness?.result).toBeUndefined();
    expect(input('Date').max).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('drops a stored result when it becomes incomplete', () => {
    const { draft } = renderStep('fitness', {
      kind: 'race',
      fitness: { result: { distanceM: 10000, timeS: 3120, date: '2026-11-14' } },
    });
    expect(input('Time').value).toBe('52:00');
    type('Time', '');
    expect(draft().fitness?.result).toBeUndefined();
  });

  it('adds an optional longer result and removes it again', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    press('Add a longer race (optional)');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Longer race distance' })).getByRole('button', {
        name: 'Marathon',
      }),
    );
    type('Longer race time', '3:30:00');
    type('Longer race date', '2026-10-03');
    expect(draft().fitness?.longer).toEqual({
      distanceM: 42195,
      timeS: 12600,
      date: '2026-10-03',
    });
    press('Remove');
    expect(draft().fitness?.longer).toBeUndefined();
  });

  it('keeps the time field on the full keyboard so a colon can be typed', () => {
    renderStep('fitness', { kind: 'race' });
    expect(input('Time').getAttribute('inputmode')).toBeNull();
  });

  it('says nothing about Apple Health', () => {
    renderStep('fitness', { kind: 'race' });
    expect(document.body.textContent).not.toMatch(/apple health/i);
  });
});
