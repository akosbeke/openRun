import { fireEvent, screen } from '@testing-library/react';
import { PlanInvariantError } from '@plansays/engine';
import { afterEach, beforeEach, vi } from 'vitest';
import type { SetupDraft } from '../../../lib/setup/draft';
import { continueButton, expectHiddenLabel, isDisabled, renderStep } from '../../../test/setupFlow';

const engine = vi.hoisted(() => ({ fail: undefined as Error | undefined }));
vi.mock('@plansays/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@plansays/engine')>();
  return {
    ...actual,
    generatePlan: (...args: Parameters<typeof actual.generatePlan>) => {
      if (engine.fail) throw engine.fail;
      return actual.generatePlan(...args);
    },
  };
});

const answers: Partial<SetupDraft> = {
  kind: 'race',
  race: { date: '2027-03-04', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: { result: 'none' },
};

const row = (label: RegExp) => screen.getByRole('button', { name: label }) as HTMLButtonElement;

describe('StartStep', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 12));
  });
  afterEach(() => {
    engine.fail = undefined;
    vi.useRealTimers();
  });

  it('names the group for screen readers only, as the page says it already', () => {
    renderStep('start', answers);
    expectHiddenLabel('Start date');
  });

  it('shows one row per start option with its plan length', () => {
    renderStep('start', answers);
    expect(row(/^Today/).textContent).toMatch(/\d+ weeks/);
    expect(row(/^Tomorrow/)).toBeTruthy();
    expect(row(/^Next Monday/)).toBeTruthy();
  });

  it('sets the start date from an ok row and enables Continue', () => {
    const { draft } = renderStep('start', answers);
    expect(isDisabled(continueButton())).toBe(true);
    fireEvent.click(row(/^Next Monday/));
    expect(draft().startDate).toBe('2026-12-14');
    expect(row(/^Next Monday/).getAttribute('aria-pressed')).toBe('true');
    expect(isDisabled(continueButton())).toBe(false);
  });

  it('disables failed rows with the engine message and points back to the race step', () => {
    const { draft } = renderStep('start', {
      ...answers,
      race: { date: '2026-12-20', distance: '10k', elevation: 'flat' },
    });
    for (const label of [/^Today/, /^Tomorrow/, /^Next Monday/]) {
      expect(row(label).disabled).toBe(true);
      expect(row(label).textContent).toMatch(/needs at least \d+ weeks/);
    }
    fireEvent.click(row(/^Today/));
    expect(draft().startDate).toBeUndefined();
    expect(isDisabled(continueButton())).toBe(true);
    expect(screen.getByRole('link', { name: /race date/i }).getAttribute('href')).toBe(
      '#/setup/race',
    );
    expect(screen.getByRole('status').innerHTML).toBe(
      'No start date fits this race. <a href="#/setup/race">Change the race date</a>',
    );
  });

  it('offers the earliest sensible start when the race is too far away', () => {
    const { draft } = renderStep('start', {
      ...answers,
      race: { date: '2027-12-05', distance: '10k', elevation: 'flat' },
    });
    expect(row(/^Today/).disabled).toBe(true);
    expect(row(/^Today/).textContent).toMatch(/too far away/);
    fireEvent.click(row(/^Earliest sensible start/));
    expect(draft().startDate).toBeDefined();
    expect(screen.queryByRole('link', { name: /race date/i })).toBeNull();
  });

  it('clears a stored start date that is no longer an option', () => {
    const { draft } = renderStep('start', { ...answers, startDate: '2026-12-01' });
    expect(draft().startDate).toBeUndefined();
    expect(isDisabled(continueButton())).toBe(true);
  });

  it('keeps a stored start date that is still an option', () => {
    const { draft } = renderStep('start', { ...answers, startDate: '2026-12-11' });
    expect(draft().startDate).toBe('2026-12-11');
    expect(row(/^Tomorrow/).getAttribute('aria-pressed')).toBe('true');
  });

  it('logs an engine bug once, however often the step renders', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    engine.fail = new PlanInvariantError('volume', 3, 'grew too fast');
    // A stored date that is no option makes the step render again
    renderStep('start', { ...answers, startDate: '2026-12-01' });
    expect(row(/^Today/).textContent).toContain('No plan can be made from these answers.');
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule volume broken in week 3',
    );
    logged.mockRestore();
  });

  it('gives a limit in miles', () => {
    const fitness = { result: 'none', weeklyVolumeKm: 400 } as const;
    renderStep('start', { ...answers, fitness }, { unit: 'mi' });
    expect(row(/^Today/).textContent).toContain('Enter a weekly distance of up to 186\u00a0mi.');
  });
});
