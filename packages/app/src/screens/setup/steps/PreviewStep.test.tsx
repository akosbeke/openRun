import { textFor, unbroken } from '@plansays/text';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { PlanInvariantError, generatePlan, moveSession } from '@plansays/engine';
import type { Reason } from '@plansays/engine';
import { vi } from 'vitest';
import { builtFrom } from '../../../lib/setup/builtFrom';
import { draftToRequest } from '../../../lib/setup/draft';
import type { SetupDraft } from '../../../lib/setup/draft';
import { toKm } from '../../../lib/unit';
import { expectNoKm } from '../../../test/miles';
import { fixturePlans } from '../../../test/plans';
import { isDisabled, renderStep } from '../../../test/setupFlow';

const text = textFor('en');

const engine = vi.hoisted(() => ({
  fail: undefined as Error | undefined,
  warnings: [] as Reason[],
}));
vi.mock('@plansays/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@plansays/engine')>();
  return {
    ...actual,
    generatePlan: (...args: Parameters<typeof actual.generatePlan>) => {
      if (engine.fail) throw engine.fail;
      const plan = actual.generatePlan(...args);
      return { ...plan, warnings: [...plan.warnings, ...engine.warnings] };
    },
  };
});

afterEach(() => {
  engine.fail = undefined;
  engine.warnings = [];
  vi.restoreAllMocks();
});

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
    focus: 'running',
    minutes: 30,
    equipment: 'gym',
  },
  style: { volume: 'progressive', difficulty: 'challenging' },
};

const createButton = () => screen.getByRole('button', { name: 'Create plan' });
const heading = (name: string) => screen.getByRole('heading', { level: 2, name });
const fixLink = () => screen.getByRole('link', { name: /^Change / });

describe('PreviewStep', () => {
  it('shows the plan name, its length under it and the volume of the weeks', () => {
    const weeks = generatePlan(draftToRequest(draft)).weeks.length;
    renderStep('preview', draft);
    const chart = within(screen.getByRole('group', { name: 'Weeks' }));
    expect(chart.getAllByRole('img', { name: /^Week \d+, [\d.]+ km$/ })).toHaveLength(weeks);
    expect(chart.queryByRole('button')).toBeNull();
    expect(chart.getByRole('img', { name: 'Race' })).toBeTruthy();
    expect(screen.queryByText('Race in')).toBeNull();
    const title = screen.getByRole('heading', { level: 1, name: '10\u00a0km race' });
    expect(title.nextElementSibling?.textContent).toMatch(
      new RegExp(`^23 Nov – 24 Jan · ${weeks} weeks · \\d+\u00a0km$`),
    );
  });

  it('writes the dates and lengths as the region does', () => {
    renderStep('preview', draft, { region: 'US' });
    expect(screen.getByText(/^Nov 23 – Jan 24 · /)).toBeTruthy();
    expect(screen.getByRole('link', { name: /^10K on Sun, Jan 24, flat/ })).toBeTruthy();
    cleanup();
    renderStep(
      'preview',
      { ...draft, race: { ...draft.race, distance: { customM: 12_500 } } },
      { region: 'DE' },
    );
    expect(screen.getByRole('heading', { level: 1, name: '12,5\u00a0km race' })).toBeTruthy();
  });

  it('creates no plan on the second click of a double one, which was for Continue', () => {
    const { onCreate } = renderStep('preview', draft);
    fireEvent.click(createButton(), { detail: 2 });
    expect(onCreate).not.toHaveBeenCalled();
    fireEvent.click(createButton(), { detail: 1 });
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it('links each built-from sentence to its step', () => {
    renderStep('preview', draft);
    const list = screen.getByRole('list', { name: 'Built from' });
    expect(list.closest('.panel')?.contains(heading('Built from'))).toBe(true);
    const facts = builtFrom(draft, 'km', text);
    expect(within(list).getAllByRole('link')).toHaveLength(facts.length);
    for (const { step, text: fact } of facts) {
      const link = within(list).getByRole('link', { name: unbroken(fact) });
      expect(link.getAttribute('href')).toBe(`#/setup/${step}`);
    }
  });

  it('lists the plan warnings in a panel', () => {
    renderStep('preview', draft);
    const list = screen.getByRole('list', { name: 'Warnings' });
    expect(within(list).getByText(/^Weekly volume stops growing/)).toBeTruthy();
    expect(list.closest('.panel')?.contains(heading('Warnings'))).toBe(true);
  });

  it('shows a warning that repeats by week as one line', () => {
    const week = (w: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week: w } });
    engine.warnings = [week(2), week(3)];
    renderStep('preview', draft);
    const list = screen.getByRole('list', { name: 'Warnings' });
    expect(
      within(list).getAllByText(/^Weeks 2 and 3 are too small for a 5K time trial/),
    ).toHaveLength(1);
    expect(within(list).queryByText(/^Week 2 /)).toBeNull();
  });

  it('says that a session moved past the start of a next plan drops out', () => {
    const base = fixturePlans.baseOpenEnded;
    const follows = moveSession(base, '2027-01-10-run-1', '2027-01-11').proposed;
    const next: SetupDraft = {
      ...draft,
      mode: 'next',
      race: { date: '2027-04-04', distance: '10k', elevation: 'flat' },
    };
    const line = /, Mon 11 Jan: this session drops out/;
    const starts = (startDate: string) =>
      renderStep('preview', { ...next, startDate }, { follows });
    starts('2027-01-11');
    expect(within(screen.getByRole('list', { name: 'Warnings' })).getByText(line)).toBeTruthy();
    expect(isDisabled(screen.getByRole('button', { name: 'Create plan' }))).toBe(false);
    cleanup();
    starts('2027-01-18');
    expect(screen.queryByText(line)).toBeNull();
  });

  it('has no warnings panel for a plan without warnings', () => {
    const easy: SetupDraft = {
      ...draft,
      strength: { mode: 'off' },
      style: { volume: 'steady', difficulty: 'comfortable' },
    };
    expect(generatePlan(draftToRequest(easy)).warnings).toEqual([]);
    renderStep('preview', easy);
    expect(screen.getByRole('group', { name: 'Weeks' })).toBeTruthy();
    expect(screen.queryByText('Warnings')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Warnings' })).toBeNull();
  });

  it('shows the race name as text', () => {
    renderStep('preview', { ...draft, race: { ...draft.race, name: '<b>Frost</b>' } });
    expect(screen.getByText('<b>Frost</b>: 10K on Sun 24 Jan, flat course.')).toBeTruthy();
    expect(document.body.querySelector('b')).toBeNull();
  });

  it.each([
    [
      'race date',
      { race: { ...draft.race, date: '2026-11-20' } },
      '#/setup/race',
      /^The race date must be after the start date\.$/,
    ],
    [
      'runs per week',
      { week: { ...draft.week, runsPerWeek: 5 } },
      '#/setup/week',
      /^You have more runs a week than days to run\. Add a day or run less often\.$/,
    ],
    [
      'result date',
      {
        fitness: {
          ...draft.fitness,
          result: { distanceM: 10000, timeS: 3120, date: '2027-02-01' },
        },
      },
      '#/setup/fitness',
      /^The result can't be from after your race day\.$/,
    ],
    [
      'too short plan',
      { race: { ...draft.race, date: '2026-12-06' } },
      '#/setup/start',
      /^This race needs at least \d+ weeks of training, and only \d+ fits? before it\.$/,
    ],
    [
      'too long plan',
      { race: { ...draft.race, date: '2028-01-02' } },
      '#/setup/start',
      /^The race is too far away\. The earliest start that makes sense is \w{3} \d+ \w{3} \d{4}\.$/,
    ],
  ] as const)(
    'explains an engine error about the %s in a plain sentence and links to the step that fixes it',
    (_case, patch, href, message) => {
      renderStep('preview', { ...draft, ...patch } as SetupDraft);
      const alert = screen.getByRole('alert');
      expect(alert.classList).toContain('panel');
      expect(within(alert).getByText(message)).toBeTruthy();
      expect(alert.textContent).not.toMatch(/[a-z]\.[a-z]|[a-z][A-Z]|\d{4}-\d\d/);
      expect(alert.contains(fixLink())).toBe(true);
      expect(fixLink().getAttribute('href')).toBe(href);
      expect(fixLink().className).toBe('button button-primary');
      expect(screen.getByRole('list', { name: 'Built from' })).toBeTruthy();
      expect(screen.queryByRole('group', { name: 'Weeks' })).toBeNull();
      expect(isDisabled(createButton())).toBe(true);
    },
  );

  it.each([
    [
      'too short',
      { race: { ...draft.race, date: '2026-12-06' } },
      'This race is too soon to fit after your current plan. Pick a later race.',
    ],
    [
      'too long',
      { race: { ...draft.race, date: '2028-01-02' } },
      "This race is too far off to start right after your current plan. Pick a closer race, or set it up later once you're on easy running.",
    ],
  ] as const)('sends a %s race with a fixed start to the race step', (_case, patch, message) => {
    renderStep('preview', { ...draft, ...patch, mode: 'next' } as SetupDraft, {
      fixedStart: '2026-11-23',
    });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText(message)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Change the race' });
    expect(link.getAttribute('href')).toBe('#/setup/race');
  });

  it('says an engine bug plainly, and logs it once without its message', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    engine.fail = new PlanInvariantError('volume', 3, 'grew too fast');
    renderStep('preview', draft);
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('No plan can be made from these answers.')).toBeTruthy();
    expect(within(alert).getByRole('link', { name: 'Change your level' })).toBeTruthy();
    expect(isDisabled(createButton())).toBe(true);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      'An engine error without a problem: rule volume broken in week 3',
    );
  });

  it('lets any other error reach the error boundary', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    engine.fail = new TypeError('boom');
    expect(() => renderStep('preview', draft)).toThrow(TypeError);
  });

  it('creates the plan right away when none is stored', () => {
    const { onCreate, clear } = renderStep('preview', draft);
    fireEvent.click(createButton());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCreate).toHaveBeenCalledOnce();
    expect(onCreate.mock.calls[0]?.[0].request).toEqual(draftToRequest(draft));
    expect(onCreate.mock.calls[0]?.[0].plan.weeks.length).toBeGreaterThan(0);
    expect(clear).toHaveBeenCalledOnce();
  });

  it('asks before replacing a stored plan and keeps it on Cancel', () => {
    const { onCreate, clear } = renderStep('preview', draft, { confirmReplace: true });
    fireEvent.click(createButton());
    const confirm = screen.getByRole('dialog', { name: 'Start a new plan?' });
    expect(confirm.textContent).toContain(
      'Your current plan will be kept under Past plans as abandoned.',
    );
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();

    fireEvent.click(createButton());
    fireEvent.click(screen.getByRole('button', { name: 'Start new plan' }));
    expect(onCreate).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
  });

  it('asks nothing on the second click of a double one, which was for Continue', () => {
    renderStep('preview', draft, { confirmReplace: true });
    fireEvent.click(createButton(), { detail: 2 });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(createButton(), { detail: 1 });
    expect(screen.getByRole('dialog', { name: 'Start a new plan?' })).toBeTruthy();
  });

  it('shows the plan and the answers in miles', () => {
    const fitness = { ...draft.fitness, weeklyVolumeKm: 32.18688, longestRunKm: 11 };
    renderStep('preview', { ...draft, fitness }, { unit: 'mi' });
    expect(screen.getByText(/ weeks · \d+ mi$/)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /20\u00a0mi a week, longest run 6\.84\u00a0mi\.$/ }),
    ).toBeTruthy();
    expectNoKm();
  });

  it('creates the plan in the app unit', () => {
    const { onCreate, setUnit } = renderStep('preview', { ...draft, mode: 'first' });
    fireEvent.click(createButton());
    expect(onCreate.mock.calls[0]?.[0].plan.request.unit).toBeUndefined();
    setUnit('mi');
    fireEvent.click(createButton());
    const loaded = onCreate.mock.calls[1]?.[0];
    expect(loaded?.request.unit).toBe('mi');
    expect(loaded?.plan.request.unit).toBe('mi');
  });

  it('names a race without a name by its distance in miles', () => {
    renderStep('preview', draft, { unit: 'mi' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10K race');
  });

  it('gives the goal pace range per mile in miles', () => {
    renderStep('preview', { ...draft, race: { ...draft.race, goalTimeS: 600 } }, { unit: 'mi' });
    expect(screen.getByRole('alert').textContent).toContain(
      'Enter a goal time that gives a pace from 4:02 to 24:08 per mile.',
    );
    expectNoKm();
  });

  const withVolume = (km: number): SetupDraft => ({
    ...draft,
    fitness: { ...draft.fitness, weeklyVolumeKm: km },
  });
  const withLongest = (km: number): SetupDraft => ({
    ...draft,
    fitness: { ...draft.fitness, longestRunKm: km },
  });
  const withCustom = (km: number): SetupDraft => ({
    ...draft,
    race: { ...draft.race, distance: { customM: Math.round(km * 1000) } },
  });

  it.each([
    ['km', withVolume, 300, 'Enter a weekly distance of up to 300 km.'],
    ['mi', withVolume, 186, 'Enter a weekly distance of up to 186 mi.'],
    ['km', withLongest, 100, 'Enter a longest run of up to 100 km.'],
    ['mi', withLongest, 62, 'Enter a longest run of up to 62 mi.'],
    ['km', withCustom, 50, 'Enter a race distance of up to 50 km.'],
    ['mi', withCustom, 31, 'Enter a race distance of up to 31 mi.'],
  ] as const)('in %s accepts the limit it names (%#)', (unit, withKm, limit, message) => {
    renderStep('preview', withKm(toKm(limit, unit)), { unit });
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    renderStep('preview', withKm(toKm(limit + 1, unit)), { unit });
    expect(within(screen.getByRole('alert')).getByText(message)).toBeTruthy();
  });

  it('says a race too short to predict plainly', () => {
    renderStep('preview', withCustom(0.1), { unit: 'mi' });
    expect(
      within(screen.getByRole('alert')).getByText(
        "Plan Says Run can't predict a time for this race distance. Enter another distance.",
      ),
    ).toBeTruthy();
  });
});
