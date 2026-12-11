import { fireEvent, screen, within } from '@testing-library/react';
import { continueButton, isDisabled, renderStep } from '../../../test/setupFlow';

const press = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

describe('StrengthStep', () => {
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
    });
    expect(isDisabled(continueButton())).toBe(true);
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
    expect(draft().strength?.availableDays).toEqual(['tue', 'fri']);
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('notes and blocks Continue when sessions per week exceed the strength days', () => {
    renderStep('strength', { kind: 'race' });
    press(/^Checklist/);
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Days you can lift' })).getByRole('button', {
        name: 'Tuesday',
      }),
    );
    expect(
      screen.getByText('2 sessions need 2 days, and you picked 1. Add a day or lift less often.'),
    ).toBeTruthy();
    expect(isDisabled(continueButton())).toBe(true);
    press('Fewer sessions');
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
