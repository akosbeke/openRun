import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { HrSetting } from '@plansays/engine';
import { vi } from 'vitest';
import { expectTableRoles } from '../test/table';
import { Zones } from './Zones';

const TODAY = '2026-12-13';
const HEALTH = '1990-06-01';

const show = (
  setting: HrSetting = {},
  {
    health = HEALTH,
    onSave = vi.fn(() => true),
  }: { health?: string | null; onSave?: () => boolean } = {},
) => {
  const view = render(
    <Zones
      setting={setting}
      healthBirthDate={health ?? undefined}
      today={TODAY}
      onSave={onSave}
      date={TODAY}
    />,
  );
  return { onSave, view };
};

// As the app does: a failed save still changes the setting, so the page can switch under the error
function UnsavedZones({ initial }: { initial: HrSetting }) {
  const [setting, setSetting] = useState(initial);
  return (
    <Zones
      setting={setting}
      healthBirthDate={undefined}
      today={TODAY}
      onSave={(next) => {
        setSetting(next);
        return false;
      }}
      date={TODAY}
    />
  );
}

const limitInput = (zone: number) => screen.getByLabelText(`Zone ${zone} up to`);
const commit = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};

describe('Zones', () => {
  it('says where the birth date is kept', () => {
    const { view } = show({}, { health: null });
    expect(screen.getByText(/It stays on this device, or on your own server/)).toBeTruthy();
    view.unmount();
    vi.stubGlobal('__SERVED__', true);
    show({}, { health: null });
    expect(screen.getByText(/It is kept on your own server\.$/)).toBeTruthy();
    expect(screen.queryByText(/this device/)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('shows max HR from the age with the five zones', () => {
    show();
    expect(screen.getByRole('heading', { name: 'Heart rate zones' })).toBeTruthy();
    expect(screen.getByText('184')).toBeTruthy();
    expect(screen.getByText('From your age (36), birth date from Health.')).toBeTruthy();
    expect(screen.getByText('up to 120')).toBeTruthy();
    expect(screen.getByText('121–149')).toBeTruthy();
    expect(screen.getByText('179 and up')).toBeTruthy();
    const back = screen.getByRole('link', { name: 'Back to Activity' });
    expect(back.getAttribute('href')).toBe(`#/activity?date=${TODAY}`);
  });

  it('names the page it was opened from in its back link', () => {
    window.history.replaceState({ index: 1, from: '#/settings' }, '');
    show();
    expect(screen.getByRole('link', { name: 'Back to Settings' })).toBeTruthy();
    window.history.replaceState({ index: 1, from: '#/run/w1' }, '');
    show();
    expect(screen.getByRole('link', { name: 'Back to Run' })).toBeTruthy();
    window.history.replaceState(null, '');
  });

  it('puts the max heart rate and the zones in their own panels', () => {
    show();
    const max = screen.getByRole('region', { name: 'Max heart rate' });
    expect(within(max).getByText('184')).toBeTruthy();
    expect(within(max).getByText('bpm')).toBeTruthy();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expectTableRoles(table);
  });

  it('shows the default resting heart rate and lowers it from there', () => {
    const { onSave } = show({ maxHr: 190 });
    const rest = screen.getByRole('region', { name: 'Resting heart rate' });
    expect(within(rest).getByRole('status').textContent).toBe('60');
    expect(within(rest).getByText('Not set, so 60 is used.')).toBeTruthy();
    expect(within(rest).queryByRole('button', { name: 'Back to the default' })).toBeNull();
    fireEvent.click(within(rest).getByRole('button', { name: 'Lower resting heart rate' }));
    expect(onSave).toHaveBeenLastCalledWith({ maxHr: 190, restHr: 59 });
  });

  it('sets and clears a resting heart rate', () => {
    const { onSave } = show({ maxHr: 190, restHr: 52 });
    const rest = screen.getByRole('region', { name: 'Resting heart rate' });
    expect(within(rest).getByRole('status').textContent).toBe('52');
    expect(within(rest).getByText('Set by you.')).toBeTruthy();
    fireEvent.click(within(rest).getByRole('button', { name: 'Raise resting heart rate' }));
    expect(onSave).toHaveBeenLastCalledWith({ maxHr: 190, restHr: 53 });
    fireEvent.click(within(rest).getByRole('button', { name: 'Back to the default' }));
    expect(onSave).toHaveBeenLastCalledWith({ maxHr: 190 });
  });

  // Not disabled, as a pressed button would lose the focus
  it.each([
    [30, 'Lower resting heart rate', 'Raise resting heart rate'],
    [100, 'Raise resting heart rate', 'Lower resting heart rate'],
  ])('stops the resting heart rate at %i', (restHr, off, on) => {
    const { onSave } = show({ restHr });
    const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
    expect(button(off).getAttribute('aria-disabled')).toBe('true');
    expect(button(off).disabled).toBe(false);
    fireEvent.click(button(off));
    expect(onSave).not.toHaveBeenCalled();
    expect(button(on).getAttribute('aria-disabled')).toBe('false');
  });

  it('keeps a resting heart rate when the max heart rate is cleared', () => {
    const { onSave } = show({ maxHr: 190, restHr: 52 });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the default from your age' }));
    expect(onSave).toHaveBeenLastCalledWith({ restHr: 52 });
  });

  it('puts a refused limit right under the zones and shows the old value again', () => {
    show();
    const input = limitInput(2) as HTMLInputElement;
    commit(input, '100');
    const table = screen.getByRole('table');
    expect(table.nextElementSibling).toBe(screen.getByRole('alert'));
    expect(input.value).toBe('149');
  });

  it('puts the error of a birth date under its field', () => {
    show({}, { health: null });
    const field = screen.getByLabelText('Birth date');
    fireEvent.change(field, { target: { value: '2026-01-01' } });
    expect(field.closest('label')?.nextElementSibling).toBe(screen.getByRole('alert'));
  });

  it('puts the failed save of a zone limit under the zones', () => {
    show({}, { onSave: vi.fn(() => false) });
    commit(limitInput(2), '150');
    expect(screen.getByRole('table').nextElementSibling).toBe(screen.getByRole('alert'));
  });

  it('puts the error of a typed max under its field', () => {
    show({}, { health: null });
    const field = screen.getByLabelText('Max heart rate');
    commit(field, '50');
    expect(field.closest('label')?.nextElementSibling).toBe(screen.getByRole('alert'));
  });

  it('puts the error of a stepper under the max heart rate', () => {
    show({ maxHr: 190 }, { onSave: vi.fn(() => false) });
    fireEvent.click(screen.getByRole('button', { name: 'Raise max heart rate' }));
    const max = screen.getByRole('region', { name: 'Max heart rate' });
    expect(within(max).getByRole('alert').textContent).toBe("Couldn't save on this device.");
  });

  it('asks for a birth date when Health has none', () => {
    show({}, { health: null });
    expect(screen.getByLabelText('Birth date')).toBeTruthy();
    expect(screen.getByLabelText('Max heart rate')).toBeTruthy();
    expect(
      screen.getByText(/It stays on this device, or on your own server if you connect one/),
    ).toBeTruthy();
  });

  it('saves a typed birth date, which fills in max HR and zones', () => {
    const { onSave } = show({}, { health: null });
    fireEvent.change(screen.getByLabelText('Birth date'), { target: { value: '1990-06-01' } });
    expect(onSave).toHaveBeenCalledWith({ birthDate: '1990-06-01' });
  });

  it('shows a typed birth date as the source of max HR', () => {
    show({ birthDate: '1990-06-01' }, { health: null });
    expect(screen.getByText('From your age (36).')).toBeTruthy();
  });

  it('saves a typed max HR in place of a birth date', () => {
    const { onSave } = show({}, { health: null });
    commit(screen.getByLabelText('Max heart rate'), '190');
    expect(onSave).toHaveBeenCalledWith({ maxHr: 190 });
  });

  it('says "Set by you" after max HR is set and drops edited limits', () => {
    const { onSave } = show({ limits: [110, 140, 160, 175] });
    fireEvent.click(screen.getByRole('button', { name: 'Raise max heart rate' }));
    expect(onSave).toHaveBeenCalledWith({ maxHr: 185 });
  });

  it('shows "Set by you" for a max HR the runner set', () => {
    show({ maxHr: 190 });
    expect(screen.getByText('Set by you.')).toBeTruthy();
    expect(screen.getByText('190')).toBeTruthy();
  });

  it('saves an edited zone limit with the other limits kept', () => {
    const { onSave } = show();
    commit(limitInput(2), '150');
    expect(onSave).toHaveBeenCalledWith({ limits: [120, 150, 164, 178] });
  });

  it('rejects limits that do not increase with a plain message', () => {
    const { onSave } = show();
    commit(limitInput(2), '100');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Each zone has to end above the one before.',
    );
  });

  it('rejects a limit outside 60 to 230 with its own message', () => {
    const { onSave } = show({ birthDate: '1990-06-01' }, { health: null });
    commit(limitInput(1), '50');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Use a number between 60 and 230.');
  });

  it('rejects a zone 4 limit at or above the set max with its own message', () => {
    const { onSave } = show({ maxHr: 190 });
    commit(limitInput(4), '190');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Zone 4 has to end below your max heart rate.',
    );
  });

  it('puts the current limit back in a field whose edit was rejected', () => {
    show();
    const input = limitInput(2) as HTMLInputElement;
    commit(input, 'abc');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(input.value).toBe('149');
  });

  it('rejects a max HR out of range', () => {
    const { onSave } = show({}, { health: null });
    commit(screen.getByLabelText('Max heart rate'), '50');
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'Max heart rate has to be between 100 and 230.',
    );
  });

  it('rejects a birth date that gives no sensible age', () => {
    const { onSave } = show({}, { health: null });
    fireEvent.change(screen.getByLabelText('Birth date'), { target: { value: '2026-01-01' } });
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Check the birth date.');
  });

  it('resets to the age default by clearing max HR and limits', () => {
    const { onSave } = show({ maxHr: 190, limits: [120, 150, 165, 180], birthDate: '1990-06-01' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the default from your age' }));
    expect(onSave).toHaveBeenCalledWith({ birthDate: '1990-06-01' });
  });

  it('shows the reset as a quiet button', () => {
    show({ maxHr: 190 });
    const reset = screen.getByRole('button', { name: 'Back to the default from your age' });
    expect(reset.className).toContain('button-quiet');
  });

  it('says under the max heart rate when a reset could not be saved', () => {
    show({ maxHr: 190 }, { onSave: vi.fn(() => false) });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the default from your age' }));
    const max = screen.getByRole('region', { name: 'Max heart rate' });
    expect(within(max).getByRole('alert').textContent).toBe("Couldn't save on this device.");
  });

  it('offers a reset without a birth date, which asks for one again', () => {
    const { onSave } = show({ maxHr: 190 }, { health: null });
    fireEvent.click(screen.getByRole('button', { name: 'Clear your max heart rate' }));
    expect(onSave).toHaveBeenCalledWith({});
  });

  it('offers no reset while nothing is set', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Back to the default from your age' })).toBeNull();
  });

  it('reports when the setting could not be saved', () => {
    show({}, { onSave: vi.fn(() => false) });
    commit(limitInput(2), '150');
    expect(screen.getByRole('alert').textContent).toBe("Couldn't save on this device.");
  });

  it.each([
    ['birth date', () => screen.getByLabelText('Birth date'), '1990-06-01'],
    ['max heart rate', () => screen.getByLabelText('Max heart rate'), '190'],
  ])('says under the new max heart rate that a first %s was not saved', (_name, field, value) => {
    render(<UnsavedZones initial={{}} />);
    commit(field(), value);
    const max = screen.getByRole('region', { name: 'Max heart rate' });
    expect(within(max).getByRole('alert').textContent).toBe("Couldn't save on this device.");
  });

  it('says under the empty max field that clearing the max heart rate was not saved', () => {
    render(<UnsavedZones initial={{ maxHr: 190 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear your max heart rate' }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe("Couldn't save on this device.");
    const field = screen.getByLabelText('Max heart rate');
    expect(field.closest('label')?.nextElementSibling).toBe(alert);
  });
});
