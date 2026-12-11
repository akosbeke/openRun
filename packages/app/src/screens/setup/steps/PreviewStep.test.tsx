import { fireEvent, screen, within } from '@testing-library/react';
import { generatePlan } from '@openrun/engine';
import { builtFrom } from '../../../lib/setup/builtFrom';
import { draftToRequest } from '../../../lib/setup/draft';
import type { SetupDraft } from '../../../lib/setup/draft';
import { isDisabled, renderStep } from '../../../test/setupFlow';

const draft: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'race',
  race: { date: '2027-01-24', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false, age: 35 },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
  startDate: '2026-11-23',
  strength: {
    mode: 'checklist',
    sessionsPerWeek: 2,
    availableDays: ['wed', 'thu'],
    legDay: 'withHardRuns',
  },
  style: { volume: 'progressive', difficulty: 'challenging' },
};

const createButton = () => screen.getByRole('button', { name: 'Create plan' });
const fixLink = () => screen.getByRole('link', { name: /^Change / });

describe('PreviewStep', () => {
  it('shows the plan timeline and the plan length', () => {
    const weeks = generatePlan(draftToRequest(draft)).weeks.length;
    renderStep('preview', draft);
    expect(screen.getByRole('img', { name: /^Weekly volume/ })).toBeTruthy();
    expect(
      screen.getByText(new RegExp(`^23 Nov – 24 Jan · ${weeks} weeks · \\d+ km$`)),
    ).toBeTruthy();
  });

  it('links each built-from sentence to its step', () => {
    renderStep('preview', draft);
    const list = screen.getByRole('list', { name: 'Built from' });
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      builtFrom(draft).map((s) => [s.text, `#/setup/${s.step}`]),
    );
  });

  it('shows the plan warnings', () => {
    renderStep('preview', draft);
    expect(screen.getByText(/^Weekly volume stops growing/)).toBeTruthy();
  });

  it('shows the race name as text', () => {
    renderStep('preview', { ...draft, race: { ...draft.race, name: '<b>Frost</b>' } });
    expect(screen.getByText('<b>Frost</b>: 10K on Sun 24 Jan, flat course.')).toBeTruthy();
    expect(document.body.querySelector('b')).toBeNull();
  });

  it.each([
    ['race date', { race: { ...draft.race, date: '2026-11-20' } }, '#/setup/race'],
    ['runs per week', { week: { ...draft.week, runsPerWeek: 5 } }, '#/setup/week'],
    [
      'result date',
      {
        fitness: {
          ...draft.fitness,
          result: { distanceM: 10000, timeS: 3120, date: '2027-02-01' },
        },
      },
      '#/setup/fitness',
    ],
    ['plan length', { race: { ...draft.race, date: '2026-12-06' } }, '#/setup/start'],
  ] as const)(
    'explains an engine error about the %s and links to the step that fixes it',
    (_case, patch, href) => {
      renderStep('preview', { ...draft, ...patch } as SetupDraft);
      expect(screen.getByRole('alert').textContent).not.toBe('');
      expect(fixLink().getAttribute('href')).toBe(href);
      expect(screen.queryByRole('img', { name: /^Weekly volume/ })).toBeNull();
      expect(isDisabled(createButton())).toBe(true);
    },
  );

  it('creates the plan right away when none is stored', () => {
    const { onCreate, clear } = renderStep('preview', draft);
    fireEvent.click(createButton());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onCreate.mock.calls[0]?.[0].request).toEqual(draftToRequest(draft));
    expect(onCreate.mock.calls[0]?.[0].plan.weeks.length).toBeGreaterThan(0);
    expect(clear).toHaveBeenCalledOnce();
  });

  it('asks before replacing a stored plan and keeps it on Cancel', () => {
    const { onCreate, clear } = renderStep('preview', draft, { hasPlan: true });
    fireEvent.click(createButton());
    const confirm = screen.getByRole('alertdialog', { name: 'Replace your current plan?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();

    fireEvent.click(createButton());
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(onCreate).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
  });
});
