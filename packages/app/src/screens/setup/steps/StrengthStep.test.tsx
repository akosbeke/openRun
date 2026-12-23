import { fireEvent, screen, within } from '@testing-library/react';
import { continueButton, expectHiddenLabel, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

describe('StrengthStep', () => {
  it('names the group for screen readers only, as the page says it already', () => {
    renderStep('strength', { kind: 'race' });
    expectHiddenLabel('Strength');
  });

  it('lets Off alone enable Continue', () => {
    const { draft } = renderStep('strength', { kind: 'race' });
    expect(isDisabled(continueButton())).toBe(true);
    press(/^Off/);
    expect(draft().strength).toEqual({ mode: 'off' });
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('shows openGym as disabled and labelled Later', () => {
    renderStep('strength', { kind: 'race' });
    const row = screen.getByRole('button', { name: /^openGym/ }) as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(row.textContent).toContain('Later');
  });

  it('stores the shown defaults when Checklist is chosen', () => {
    const { draft } = renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    expect(draft().strength).toEqual({
      mode: 'checklist',
      sessionsPerWeek: 2,
      availableDays: [],
      legDay: 'withHardRuns',
      focus: 'running',
      minutes: 30,
    });
    expect(isDisabled(continueButton())).toBe(true);
  });

  it('asks focus, equipment and length after Checklist, with the defaults selected', () => {
    renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    const focus = within(screen.getByRole('group', { name: 'Focus' }));
    const recommended = focus.getByRole('button', { name: /^Strength for running/ });
    expect(recommended.textContent).toContain('Recommended');
    expect(recommended.getAttribute('aria-pressed')).toBe('true');
    expect(
      focus.getByRole('button', { name: /^Overall strength/ }).getAttribute('aria-pressed'),
    ).toBe('false');
    const equipment = within(screen.getByRole('group', { name: 'Equipment' }));
    for (const name of [/^Gym/, /^Dumbbells at home/, /^No equipment/]) {
      expect(equipment.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('false');
    }
    const length = within(screen.getByRole('group', { name: 'Session length' }));
    expect(length.getByRole('button', { name: '30\u00a0min' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(length.getAllByRole('button').map((b) => b.textContent)).toEqual([
      '20\u00a0min',
      '30\u00a0min',
      '45\u00a0min',
      '60\u00a0min',
      '75\u00a0min',
    ]);
  });

  it('shows no focus or length as selected for a saved draft that lacks them', () => {
    renderStep('strength', {
      kind: 'race',
      strength: { mode: 'checklist', sessionsPerWeek: 2, availableDays: ['tue', 'fri'] },
    });
    for (const name of ['Focus', 'Session length']) {
      const group = within(screen.getByRole('group', { name }));
      for (const button of group.getAllByRole('button')) {
        expect(button.getAttribute('aria-pressed')).toBe('false');
      }
    }
    expect(isDisabled(continueButton())).toBe(true);
  });

  it('stores the chosen focus, equipment and length', () => {
    const { draft } = renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    press(/^Overall strength/);
    press(/^No equipment/);
    press('60\u00a0min');
    expect(draft().strength).toMatchObject({ focus: 'overall', equipment: 'none', minutes: 60 });
  });

  it('keeps Continue disabled until equipment is chosen', () => {
    renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    const days = within(screen.getByRole('group', { name: 'Days you can lift' }));
    fireEvent.click(days.getByRole('button', { name: 'Tuesday' }));
    fireEvent.click(days.getByRole('button', { name: 'Friday' }));
    expect(isDisabled(continueButton())).toBe(true);
    press(/^Gym/);
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('marks leg day with my hard runs as recommended and selected', () => {
    renderStep('strength', { kind: 'race', strength: { mode: 'checklist' } });
    const row = screen.getByRole('button', { name: /^With my hard runs/ });
    expect(row.textContent).toContain('Recommended');
    expect(row.getAttribute('aria-pressed')).toBe('true');
  });

  it('enables Continue once enough strength days are picked', () => {
    const { draft } = renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    const days = within(screen.getByRole('group', { name: 'Days you can lift' }));
    fireEvent.click(days.getByRole('button', { name: 'Tuesday' }));
    fireEvent.click(days.getByRole('button', { name: 'Friday' }));
    press(/^Gym/);
    expect(draft().strength?.availableDays).toEqual(['tue', 'fri']);
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('notes and blocks Continue when sessions per week exceed the strength days', () => {
    renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    // After the stepper's own output
    const hint = screen.getAllByRole('status').at(-1);
    expect(hint?.textContent).toBe('');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Days you can lift' })).getByRole('button', {
        name: 'Tuesday',
      }),
    );
    expect(hint?.textContent).toBe(
      '2 sessions need 2 days, and you picked 1. Add a day or lift less often.',
    );
    expect(isDisabled(continueButton())).toBe(true);
    press('Fewer sessions');
    expect(hint?.textContent).toBe('');
    expect(screen.getAllByRole('status').at(-1)).toBe(hint);
    press(/^Gym/);
    expect(screen.queryByText(/sessions need/)).toBeNull();
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('steps sessions per week and switches leg day', () => {
    const { draft } = renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    press('More sessions');
    press(/^On separate days/);
    expect(draft().strength).toMatchObject({ sessionsPerWeek: 3, legDay: 'separate' });
  });

  it('hides the checklist options when Off is chosen', () => {
    renderStep('strength', { kind: 'race', strength: { mode: 'off' } });
    expect(screen.queryByRole('button', { name: 'More sessions' })).toBeNull();
  });
});
