import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { expectNoKm } from '../../../test/miles';
import { continueButton, expectHiddenLabel, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement;

describe('FitnessStep', () => {
  it('names the group for screen readers only, as the page says it already', () => {
    renderStep('fitness', { kind: 'race' });
    expectHiddenLabel('No result');
  });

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

  it('stores no distance it cannot read, and says so instead of taking it as empty', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    fireEvent.click(screen.getByRole('button', { name: /^No recent time/ }));
    type('Longest run, km', '14');
    type('Weekly km, last 4 wks', '38,5');
    expect(draft().fitness?.weeklyVolumeKm).toBe(38.5);
    expect(isDisabled(continueButton())).toBe(false);
    type('Weekly km, last 4 wks', '38,');
    expect(draft().fitness?.weeklyVolumeKm).toBeUndefined();
    expect(isDisabled(continueButton())).toBe(true);
    fireEvent.blur(input('Weekly km, last 4 wks'));
    expect(screen.getByText('Write the distance as 5 or 7.5.')).toBeTruthy();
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
    const [hint] = screen.getAllByRole('status');
    expect(hint?.textContent).toBe('');
    type('Time', '52');
    expect(hint?.textContent).toBe('Write the time as 52:00 or 1:45:30.');
    expect(draft().fitness?.result).toBeUndefined();
    type('Time', '25:10');
    expect(hint?.textContent).toBe('');
    expect(screen.getAllByRole('status')[0]).toBe(hint);
    expect(draft().fitness?.result).toMatchObject({ distanceM: 5000, timeS: 1510 });
  });

  it('rejects a future date inline and does not store it', () => {
    const { draft } = renderStep('fitness', { kind: 'race' });
    press('10K');
    type('Time', '52:00');
    const [, hint] = screen.getAllByRole('status');
    expect(hint?.textContent).toBe('');
    type('Date', '2999-01-01');
    expect(hint?.textContent).toBe('That date is in the future.');
    expect(draft().fitness?.result).toBeUndefined();
    type('Date', '2026-11-14');
    expect(hint?.textContent).toBe('');
    expect(screen.getAllByRole('status')[1]).toBe(hint);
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

  it('stores typed miles as exact km and shows them again as typed', () => {
    const { draft } = renderStep('fitness', { kind: 'race' }, { unit: 'mi' });
    type('Weekly miles, last 4 wks', '20');
    type('Longest run, miles', '7.5');
    expect(draft().fitness?.weeklyVolumeKm).toBeCloseTo(32.18688, 6);
    expect(draft().fitness?.longestRunKm).toBeCloseTo(12.07008, 6);
    expectNoKm();
    cleanup();
    renderStep('fitness', draft(), { unit: 'mi' });
    expect(input('Weekly miles, last 4 wks').value).toBe('20');
    expect(input('Longest run, miles').value).toBe('7.5');
  });

  it('shows the typed km in the new unit and keeps them when the unit switches', () => {
    const { draft, setUnit } = renderStep('fitness', { kind: 'race' });
    type('Weekly km, last 4 wks', '30');
    setUnit('mi');
    expect(input('Weekly miles, last 4 wks').value).toBe('18.64');
    expect(draft().fitness?.weeklyVolumeKm).toBe(30);
    setUnit('km');
    expect(input('Weekly km, last 4 wks').value).toBe('30');
    expect(draft().fitness?.weeklyVolumeKm).toBe(30);
  });

  it('shows a distance typed in miles to the metre in km', () => {
    renderStep('fitness', { kind: 'race', fitness: { weeklyVolumeKm: 32.18688 } });
    expect(input('Weekly km, last 4 wks').value).toBe('32.187');
  });

  it('keeps a distance typed in miles through km and back', () => {
    const { draft, setUnit } = renderStep('fitness', { kind: 'race' }, { unit: 'mi' });
    type('Weekly miles, last 4 wks', '20');
    const typed = draft();
    setUnit('km');
    expect(input('Weekly km, last 4 wks').value).toBe('32.187');
    expect(draft()).toEqual(typed);
    setUnit('mi');
    expect(input('Weekly miles, last 4 wks').value).toBe('20');
    expect(draft()).toEqual(typed);
  });
});
