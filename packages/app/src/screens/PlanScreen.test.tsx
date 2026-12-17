import { fireEvent, render, screen, within } from '@testing-library/react';
import { followOn, generatePlan, logSession } from '@openrun/engine';
import type { IsoDate, Plan, RunSession } from '@openrun/engine';
import type { ComponentProps } from 'react';
import { afterEach, vi } from 'vitest';
import { raceSession } from '../lib/dates';
import type { ArchivedPlan } from '../lib/archiveStore';
import { formatDistance, formatRaceTime } from '../lib/format';
import { FIXTURES } from '../lib/planSource';
import type { HistoryEntry } from '../lib/planStore';
import { toHash } from '../lib/route';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, raceChain } from '../test/plans';
import { PlanScreen } from './PlanScreen';

const { benchmark, runWalkFirstTimer, baseOpenEnded } = fixturePlans;

const show = (
  plan: Plan,
  date: IsoDate,
  onNewPlan = vi.fn(),
  history: readonly HistoryEntry[] = [],
  onUndo = vi.fn(),
  propose = vi.fn(),
) =>
  render(
    <PlanScreen
      plan={plan}
      date={date}
      today={date}
      pendingIds={[]}
      history={history}
      onNewPlan={onNewPlan}
      onUndo={onUndo}
      propose={propose}
      chain={{}}
      archive={{ entries: [], dropped: 0, indexReadable: true }}
      onLineUp={vi.fn()}
      onRemoveLined={vi.fn()}
    />,
  );

type Editable = Extract<ComponentProps<typeof PlanScreen>, { onLineUp: unknown }>;

const showChain = (plan: Plan, more: Partial<Editable>) =>
  render(
    <PlanScreen
      plan={plan}
      date="2027-01-10"
      today="2027-01-10"
      pendingIds={[]}
      history={[]}
      onNewPlan={vi.fn()}
      onUndo={vi.fn()}
      propose={vi.fn()}
      chain={{}}
      archive={{ entries: [], dropped: 0, indexReadable: true }}
      onLineUp={vi.fn()}
      onRemoveLined={vi.fn()}
      {...more}
    />,
  );

const weekButtons = () =>
  within(screen.getByRole('group', { name: 'Weeks' })).getAllByRole('button');
const currentWeeks = () =>
  weekButtons()
    .filter((b) => b.getAttribute('aria-current') === 'true')
    .map((b) => b.getAttribute('aria-label'));

const weekHeadings = () => screen.getAllByRole('heading', { level: 2, name: /^Week \d+$/ });

describe('PlanScreen', () => {
  const originalScroll = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScroll;
    vi.restoreAllMocks();
  });

  it('shows the race, its date and the overview', () => {
    show(benchmark, '2027-01-10');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 km race');
    expect(screen.getByText('Sun 24 Jan 2027')).toBeTruthy();
    expect(screen.getByText('Race in').parentElement?.textContent).toBe('Race in 2 weeks');
    expect(screen.getByText('Estimated finish')).toBeTruthy();
  });

  it('links the fitness row to the insights page', () => {
    show(benchmark, '2026-12-11');
    const link = screen.getByRole('link', { name: /^Fitness today/ });
    expect(link.getAttribute('href')).toBe(toHash({ name: 'insights' }, '2026-12-11'));
  });

  it('counts down and marks the week from today, not from the date in the route', () => {
    showChain(benchmark, { date: '2026-12-01', today: '2027-01-12' });
    expect(screen.getByText('Race in').parentElement?.textContent).toBe('Race in 1 week 5 days');
    expect(currentWeeks()).toEqual([expect.stringMatching(/^Week 8, /)]);
  });

  it('shows the race name as literal text', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, name: '<b>Frost</b>' } });
    const { container } = show(plan, '2026-11-23');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('<b>Frost</b>');
    expect(container.querySelector('b')).toBeNull();
  });

  it('falls back to the distance when the race name is empty', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    show(generatePlan({ ...request, race: { ...request.race, name: '' } }), '2026-11-23');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 km race');
  });

  it('marks week 1 from its Monday after a mid-week lead-in week', () => {
    const request = FIXTURES.find((f) => f.id === 'marathon315')?.request;
    if (!request) throw new Error('no marathon fixture');
    show(generatePlan({ ...request, startDate: '2026-12-09' }), '2026-12-15');
    expect(currentWeeks()).toEqual([expect.stringMatching(/^Week 1, /)]);
  });

  it('links a run row to its workout with the viewed date', () => {
    const run = benchmark.weeks[0]?.sessions.find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run in week 1');
    show(benchmark, '2026-11-26');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(toHash({ name: 'workout', id: run.id }, '2026-11-26'));
  });

  it('links a strength row to its detail page', () => {
    const strength = benchmark.weeks[0]?.sessions.find((s) => s.kind === 'strength');
    if (!strength) throw new Error('expected strength in week 1');
    show(benchmark, '2026-11-26');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(toHash({ name: 'workout', id: strength.id }, '2026-11-26'));
  });

  it('links the race row to the race', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(benchmark, '2026-11-26');
    const link = screen
      .getAllByRole('link')
      .find(
        (a) => a.getAttribute('href') === toHash({ name: 'workout', id: race.id }, '2026-11-26'),
      );
    expect(link?.textContent).toContain('10 km');
  });

  it('links the Plans button to the picker', () => {
    show(benchmark, '2026-12-01');
    expect(screen.getByRole('link', { name: 'Plans' }).getAttribute('href')).toBe(
      toHash({ name: 'plans' }, '2026-12-01'),
    );
  });

  it('starts a new plan from the New plan button', () => {
    const onNewPlan = vi.fn();
    show(benchmark, '2026-12-01', onNewPlan);
    fireEvent.click(screen.getByRole('button', { name: 'New plan' }));
    expect(onNewPlan).toHaveBeenCalledOnce();
  });

  it('lists applied changes below the weeks and undoes one', () => {
    const onUndo = vi.fn();
    const entry: HistoryEntry = {
      id: 'e1',
      label: 'Move Long run to Sunday',
      appliedAt: new Date(2026, 11, 10, 12).toISOString(),
      before: benchmark,
    };
    show(benchmark, '2026-12-01', vi.fn(), [entry], onUndo);
    const heading = screen.getByRole('heading', { name: 'History' });
    const lastWeek = weekHeadings().at(-1);
    if (!lastWeek) throw new Error('expected weeks');
    expect(
      lastWeek.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledExactlyOnceWith('e1');
  });

  it('shows no History section before any change', () => {
    show(benchmark, '2026-12-01');
    expect(screen.queryByRole('heading', { name: 'History' })).toBeNull();
  });

  it('opens the earlier weeks and scrolls to the one tapped in the chart', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show(benchmark, '2027-01-12');
    expect(weekHeadings().map((h) => h.textContent)).toEqual(['Week 8', 'Week 9']);
    fireEvent.click(screen.getByRole('button', { name: /^Week 3, / }));
    expect(weekHeadings()).toHaveLength(9);
    expect(scroll).toHaveBeenCalledOnce();
    expect((scroll.mock.contexts[0] as Element).textContent).toBe('Week 3');
  });

  it('folds and fills by today, not by the date in the route', () => {
    showChain(benchmark, { date: '2026-12-01', today: '2027-01-12' });
    expect(screen.getByRole('button', { name: '7 earlier weeks' })).toBeTruthy();
    expect(screen.getByRole('link', { current: 'date' }).getAttribute('aria-label')).toMatch(
      /^Tuesday 12 January, /,
    );
  });

  it('says a run is recorded while its treadmill speeds are missing, and a race done', () => {
    const run = benchmark.weeks[7]?.sessions[0];
    const race = raceSession(benchmark);
    if (!run || !race) throw new Error('expected a run and a race');
    showChain(benchmark, {
      today: '2027-01-13',
      pendingIds: [run.id],
      goalResult: { distanceM: 10_000, timeS: 2980, date: race.date },
    });
    expect(screen.getByRole('link', { name: /^Monday 11 January, .*, recorded$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('shows the VDOT, the pace zones and the HR zones for a paced plan', () => {
    show(benchmark, '2026-12-01');
    expect(screen.getByText(/^VDOT \d+\.\d$/)).toBeTruthy();
    const paces = screen.getByRole('table', { name: 'Pace zones' });
    expect(within(paces).getByText(/^no faster than \d+:\d\d \/km$/)).toBeTruthy();
    expect(within(paces).getAllByRole('row')).toHaveLength(5);
    const hr = screen.getByRole('table', { name: 'Heart rate zones' });
    expect(within(hr).getAllByText(/^\d+–\d+ bpm$/)).toHaveLength(5);
  });

  it('lists the plan warnings', () => {
    show(benchmark, '2026-12-01');
    expect(screen.getByText(/^Weekly volume stops growing/)).toBeTruthy();
  });

  it('shows a run/walk plan by kind and length, paced by effort', () => {
    show(runWalkFirstTimer, '2026-12-14');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Run/walk plan');
    expect(screen.getByText('7 weeks')).toBeTruthy();
    expect(screen.getByText('Paces by effort')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Pace zones' })).toBeNull();
    expect(screen.queryByText(/^Race/)).toBeNull();
    expect(screen.queryByRole('img', { name: 'Race' })).toBeNull();
  });

  it('says open-ended for an open-ended base plan', () => {
    show(baseOpenEnded, '2026-12-14');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Base plan');
    expect(screen.getByText('open-ended')).toBeTruthy();
  });

  it('renders every fixture without throwing', () => {
    for (const plan of Object.values(fixturePlans)) {
      const { unmount } = show(plan, plan.weeks[0]?.startDate ?? '2026-12-14');
      expect(weekHeadings()).toHaveLength(plan.weeks.length);
      unmount();
    }
  });
  it('opens one sheet at a time from Adjust to the race time preview', () => {
    const propose = vi.fn();
    show(benchmark, '2026-12-11', vi.fn(), [], vi.fn(), propose);
    fireEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    expect(screen.getByRole('dialog', { name: 'Adjust your plan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Update race time/ }));
    expect(screen.getAllByRole('dialog').map((d) => d.getAttribute('aria-label'))).toEqual([
      'Update race time',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '10K' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '48:30' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    expect(propose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the Change running days sheet from Adjust', () => {
    show(benchmark, '2026-12-11');
    fireEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Change running days/ }));
    expect(screen.getAllByRole('dialog').map((d) => d.getAttribute('aria-label'))).toEqual([
      'Change running days',
    ]);
  });
});

describe('PlanScreen chain', () => {
  const { race, recovery } = raceChain();
  const details = () => screen.getByRole('region', { name: 'Plan details' });

  it('the plan ends with a Then row naming the recovery', () => {
    showChain(race, { chain: { next: { plan: recovery, lined: false, id: 'n1' } } });
    const then = screen.getByRole('link', { name: 'Then: Recovery, 1 week' });
    expect(then.getAttribute('href')).toBe(toHash({ name: 'next' }, '2027-01-10'));
    const lastWeek = weekHeadings().at(-1);
    if (!lastWeek) throw new Error('expected weeks');
    expect(lastWeek.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says easy running follows when nothing is lined up', () => {
    const base = generatePlan(followOn(recovery));
    showChain(recovery, { chain: { next: { plan: base, lined: false, id: 'n1' } } });
    expect(
      screen.getByRole('link', { name: 'Then: easy running until you pick a goal' }),
    ).toBeTruthy();
  });

  it('names a lined-up plan and its start', () => {
    showChain(recovery, {
      chain: {
        next: { plan: runWalkFirstTimer, lined: true, id: 'n1' },
        lined: runWalkFirstTimer.request,
      },
    });
    expect(screen.getByRole('link', { name: 'Then: Run/walk plan, starts 14 Dec' })).toBeTruthy();
    expect(within(details()).getByText('Run/walk plan, starts 14 Dec')).toBeTruthy();
  });

  describe('an open-ended base whose follower takes over on a Wednesday', () => {
    const req = benchmark.request;
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const lined = generatePlan({
      ...req,
      startDate: '2027-01-06',
      race: { ...req.race, date: '2027-05-02' },
    });
    const showOn = (today: IsoDate) =>
      showChain(baseOpenEnded, {
        today,
        chain: { next: { plan: lined, lined: true, id: 'n1' }, lined: lined.request },
      });

    it('shows no day after the takeover', () => {
      showOn('2026-12-15');
      expect(weekHeadings()).toHaveLength(4);
      const days = within(screen.getByRole('list', { name: 'Week 4 days' }));
      expect(days.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
        expect.stringMatching(/^Monday 4 January, /),
        'Tuesday 5 January, rest',
      ]);
    });

    it('marks and folds weeks until its last day', () => {
      showOn('2027-01-05');
      expect(currentWeeks()).toEqual([expect.stringMatching(/^Week 4, /)]);
      expect(screen.getByRole('button', { name: '3 earlier weeks' })).toBeTruthy();
    });

    it('marks and folds none once its follower should have taken over', () => {
      showOn('2027-01-06');
      expect(currentWeeks()).toEqual([]);
      expect(screen.queryByRole('button', { name: /earlier week/ })).toBeNull();
    });
  });

  it('a lined-up plan behind a race plan shows the start after the recovery', () => {
    showChain(race, {
      chain: {
        next: { plan: recovery, lined: false, id: 'n1' },
        lined: { ...runWalkFirstTimer.request, startDate: '2027-03-01' },
      },
    });
    expect(within(details()).getByText('Run/walk plan, starts 1 Feb')).toBeTruthy();
  });

  it('a follower that could not be built shows the reason', () => {
    showChain(recovery, { chain: { nextError: 'the start is past the end' } });
    const line = "Your next plan couldn't be built: the start is past the end";
    expect(within(details()).getByText(line)).toBeTruthy();
    expect(screen.getAllByText(line)).toHaveLength(1);
    expect(screen.queryByText(/^Then:/)).toBeNull();
  });

  it('a base that could not be extended says so', () => {
    showChain(baseOpenEnded, { chain: { extendError: 'long run share' } });
    expect(screen.getByText("Your plan couldn't be extended: long run share")).toBeTruthy();
    expect(screen.queryByText(/next plan couldn't be built/)).toBeNull();
  });

  it('shows no Then row while nothing follows', () => {
    showChain(baseOpenEnded, {});
    expect(screen.queryByText(/^Then:/)).toBeNull();
  });

  it('sets up a next plan from Plan details', () => {
    const onLineUp = vi.fn();
    showChain(race, { onLineUp, chain: { next: { plan: recovery, lined: false, id: 'n1' } } });
    fireEvent.click(within(details()).getByRole('button', { name: 'Set up next plan' }));
    expect(onLineUp).toHaveBeenCalledOnce();
    expect(within(details()).queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('changes or removes the lined-up plan', () => {
    const onLineUp = vi.fn();
    const onRemoveLined = vi.fn();
    // Behind a race plan the lined-up plan waits for the recovery
    showChain(race, {
      onLineUp,
      onRemoveLined,
      chain: {
        next: { plan: recovery, lined: false, id: 'n1' },
        lined: { ...runWalkFirstTimer.request, startDate: '2027-02-01' },
      },
    });
    expect(within(details()).getByText('Run/walk plan, starts 1 Feb')).toBeTruthy();
    fireEvent.click(within(details()).getByRole('button', { name: 'Change' }));
    expect(onLineUp).toHaveBeenCalledOnce();
    fireEvent.click(within(details()).getByRole('button', { name: 'Remove' }));
    expect(onRemoveLined).toHaveBeenCalledOnce();
    expect(within(details()).queryByRole('button', { name: 'Set up next plan' })).toBeNull();
  });

  it('past plans list their outcome and km', () => {
    const runs = race.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run');
    const [first, second, third] = runs;
    if (!first || !second || !third) throw new Error('expected runs');
    const done = (plan: Plan, s: RunSession) =>
      logSession(plan, { sessionId: s.id, date: s.date, status: 'done' }, s.date);
    const logged = logSession(
      done(done(race, first), second),
      { sessionId: third.id, date: third.date, status: 'skipped', skipReason: 'noTime' },
      third.date,
    );
    const plannedM = runs.reduce((sum, s) => sum + (s.estimatedDistanceM ?? 0), 0);
    const archive: ArchivedPlan[] = [
      {
        id: 'a2',
        plan: recovery,
        history: [],
        outcome: 'abandoned',
        archivedAt: '2027-01-27T10:00:00.000Z',
      },
      {
        id: 'a1',
        plan: logged,
        history: [],
        outcome: 'completed',
        archivedAt: '2027-01-25T10:00:00.000Z',
        raceResult: { distanceM: 10000, timeS: 2980, date: '2027-01-24' },
      },
    ];
    showChain(baseOpenEnded, { archive: { entries: archive, dropped: 0, indexReadable: true } });
    const past = screen.getByRole('region', { name: 'Past plans' });
    const rows = within(past).getAllByRole('link');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      toHash({ name: 'past', id: 'a2' }, '2027-01-10'),
      toHash({ name: 'past', id: 'a1' }, '2027-01-10'),
    ]);
    const [abandoned, completed] = rows;
    expect(abandoned?.textContent).toContain('Recovery plan');
    expect(abandoned?.textContent).toContain('Abandoned');
    expect(completed?.textContent).toContain('10 km race');
    expect(completed?.textContent).toContain('23 Nov–24 Jan');
    expect(completed?.textContent).toContain('Completed');
    expect(completed?.textContent).toContain(`19 km of ${formatDistance(plannedM, 'km')}`);
    expect(completed?.textContent).toContain(formatRaceTime(2980));
  });

  it('a past plan timed by minutes shows no km', () => {
    const archive: ArchivedPlan[] = [
      {
        id: 'a1',
        plan: runWalkFirstTimer,
        history: [],
        outcome: 'completed',
        archivedAt: '2027-01-27T10:00:00.000Z',
      },
    ];
    showChain(baseOpenEnded, { archive: { entries: archive, dropped: 0, indexReadable: true } });
    const [row] = within(screen.getByRole('region', { name: 'Past plans' })).getAllByRole('link');
    expect(row?.textContent).toContain('Completed');
    expect(row?.textContent).not.toContain('km');
  });

  it('says when some past plans or the list of them could not be read', () => {
    const entries: ArchivedPlan[] = [
      {
        id: 'a1',
        plan: runWalkFirstTimer,
        history: [],
        outcome: 'completed',
        archivedAt: '2027-01-27T10:00:00.000Z',
      },
    ];
    const { unmount } = showChain(baseOpenEnded, {
      archive: { entries, dropped: 1, indexReadable: true },
    });
    const past = screen.getByRole('region', { name: 'Past plans' });
    expect(within(past).getByRole('status').textContent).toBe("Some past plans couldn't be read.");
    expect(within(past).getAllByRole('link')).toHaveLength(1);
    unmount();
    showChain(baseOpenEnded, { archive: { entries: [], dropped: 0, indexReadable: false } });
    expect(
      within(screen.getByRole('region', { name: 'Past plans' })).getByRole('status').textContent,
    ).toBe("Past plans couldn't be read.");
  });

  it('shows no Past plans section before any plan is archived', () => {
    showChain(baseOpenEnded, {});
    expect(screen.queryByRole('region', { name: 'Past plans' })).toBeNull();
  });

  it('a past plan stopped halfway has no missed run after that day, and no current week', () => {
    render(
      <PlanScreen
        plan={race}
        date="2026-12-29"
        today="2026-12-29"
        readOnly={{
          title: 'Spring 10K',
          outcome: 'abandoned',
          id: 'a1',
          archivedOn: '2026-12-10',
        }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Tuesday 8 December, .*, missed$/ })).toBeTruthy();
    for (const day of [
      'Thursday 10 December, Continuous tempo',
      'Saturday 12 December',
      'Monday 28 December',
    ]) {
      expect(screen.getByRole('link', { name: new RegExp(`^${day}, .*, planned$`) })).toBeTruthy();
    }
    expect(currentWeeks()).toEqual([]);
    expect(screen.queryByRole('link', { current: 'date' })).toBeNull();
    expect(screen.queryByRole('button', { name: /earlier week/ })).toBeNull();
  });

  it('a past race with a saved result is done', () => {
    render(
      <PlanScreen
        plan={race}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{
          title: 'Spring 10K',
          outcome: 'completed',
          id: 'a1',
          archivedOn: '2027-01-25',
          goalResult: { distanceM: 10_000, timeS: 2980, date: '2027-01-24' },
        }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('a past plan opens read-only without Adjust', () => {
    render(
      <PlanScreen
        plan={race}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{ title: 'Spring 10K', outcome: 'completed', id: 'a1' }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Spring 10K');
    expect(screen.getByText('Completed')).toBeTruthy();
    for (const name of ['Adjust', 'New plan', 'Set up next plan']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByRole('link', { name: 'Plans' })).toBeNull();
    expect(screen.queryByText(/^Then:/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'Past plans' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe(
      toHash({ name: 'plan' }, '2027-03-01'),
    );
    const first = race.weeks[0]?.sessions[0];
    if (!first) throw new Error('expected a session');
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toContain(
      toHash({ name: 'pastWorkout', plan: 'a1', id: first.id }, '2027-03-01'),
    );
    expect(screen.queryByRole('link', { name: /, rest$/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Fitness today/ })).toBeNull();
  });
});

describe('PlanScreen in miles', () => {
  it('shows weeks, sessions, pace zones, warnings and past plans in miles', () => {
    const warned: Plan = {
      ...benchmark,
      warnings: [
        { code: 'START_VOLUME_RAISED', params: { fromKm: 16.09344, toKm: 32.18688, stated: true } },
      ],
    };
    const past: ArchivedPlan = {
      id: 'a1',
      plan: benchmark,
      history: [],
      outcome: 'completed',
      archivedAt: '2027-01-25T10:00:00.000Z',
    };
    renderInMiles(
      <PlanScreen
        plan={warned}
        date="2027-01-10"
        today="2027-01-10"
        pendingIds={[]}
        history={[]}
        onNewPlan={vi.fn()}
        onUndo={vi.fn()}
        propose={vi.fn()}
        chain={{}}
        archive={{ entries: [past], dropped: 0, indexReadable: true }}
        onLineUp={vi.fn()}
        onRemoveLined={vi.fn()}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10K race');
    expect(screen.getByText('21.8 mi')).toBeTruthy();
    const zones = within(screen.getByRole('table', { name: 'Pace zones' }));
    expect(zones.getAllByRole('cell').every((c) => c.textContent?.endsWith(' /mi'))).toBe(true);
    expect(screen.getByText(/starts at about 20 mi a week/)).toBeTruthy();
    const link = within(screen.getByRole('region', { name: 'Past plans' })).getByRole('link');
    expect(link.textContent).toMatch(/^10K race.* · 0 mi of \d+(\.\d)? mi$/);
    expectNoKm();
  });

  it('names an unnamed race of another length in its row', () => {
    renderInMiles(
      <PlanScreen
        plan={customRacePlan()}
        date="2027-01-10"
        today="2027-01-10"
        readOnly={{ title: 'Next', id: 'next' }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Sun.*9\.3 mi race/ })).toBeTruthy();
    expectNoKm();
  });
});
