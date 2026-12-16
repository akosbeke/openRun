import { fireEvent, render, screen, within } from '@testing-library/react';
import { followOn, generatePlan, logSession } from '@openrun/engine';
import type { IsoDate, Plan, RunSession } from '@openrun/engine';
import type { ComponentProps } from 'react';
import { afterEach, vi } from 'vitest';
import { raceSession } from '../lib/dates';
import type { ArchivedPlan } from '../lib/archiveStore';
import { formatDistance, formatRaceRange, formatRaceTime } from '../lib/format';
import { FIXTURES } from '../lib/planSource';
import type { HistoryEntry } from '../lib/planStore';
import { toHash } from '../lib/route';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, raceChain, withTuneUp } from '../test/plans';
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

const weekHeadings = () => screen.getAllByRole('heading', { level: 2, name: /^Week \d+ · / });

describe('PlanScreen', () => {
  const originalScroll = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScroll;
  });

  it('shows the race date, the countdown and the estimated finish', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(benchmark, '2027-01-10');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 km race');
    expect(screen.getByText('Sun 24 Jan 2027')).toBeTruthy();
    expect(screen.getByText('2 weeks')).toBeTruthy();
    expect(screen.getByText(formatRaceTime(race.targetTimeS))).toBeTruthy();
    expect(screen.getByText('Estimated finish')).toBeTruthy();
  });

  it('race header shows forecast, fitness today and goal', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, goalTimeS: 3000 } });
    const race = raceSession(plan);
    if (!race?.forecast) throw new Error('expected a forecast');
    show(plan, '2026-12-11');
    const value = (label: string) => screen.getByText(label).parentElement?.textContent;
    expect(value('Estimated finish')).toContain(
      formatRaceRange(race.forecast.fastS, race.forecast.slowS),
    );
    expect(value('Fitness today')).toContain(formatRaceTime(race.targetTimeS));
    expect(value('Fitness today')).toContain('from the 10K time you entered, 15 Nov');
    expect(value('Your goal')).toContain('50:00');
  });

  it("the plan header's fitness stat links to the insights page", () => {
    show(benchmark, '2026-12-11');
    const link = screen.getByRole('link', { name: /^Fitness today/ });
    expect(link.getAttribute('href')).toBe(toHash({ name: 'insights' }, '2026-12-11'));
  });

  it('shows no goal block without a goal', () => {
    show(benchmark, '2026-12-11');
    expect(screen.queryByText('Your goal')).toBeNull();
  });

  it('a stored plan without a forecast shows fitness today only', () => {
    const stored: Plan = {
      ...benchmark,
      weeks: benchmark.weeks.map((w) => ({
        ...w,
        sessions: w.sessions.map((s) => {
          if (s.kind !== 'race') return s;
          return Object.fromEntries(
            Object.entries(s).filter(([k]) => k !== 'forecast'),
          ) as typeof s;
        }),
      })),
    };
    show(stored, '2026-12-11');
    expect(screen.queryByText('Estimated finish')).toBeNull();
    expect(screen.getByText('Fitness today')).toBeTruthy();
  });

  it('says race day when viewing the race date', () => {
    show(benchmark, '2027-01-24');
    expect(screen.getByText('Race day')).toBeTruthy();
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

  it('lists one heading per week with dates, total and phase, and marks the cutback', () => {
    show(benchmark, '2026-11-23');
    const headings = weekHeadings();
    expect(headings).toHaveLength(9);
    expect(headings[0]?.textContent).toMatch(/^Week 1 · 23 Nov–29 Nov · \d+(\.\d)? km · Build$/);
    expect(headings[3]?.textContent).toContain('Cutback week');
    expect(headings[2]?.textContent).not.toContain('Cutback week');
  });

  it('shows a tune-up with its name, distance and predicted time, and notes its week', () => {
    const tuned = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    show(tuned, '2026-12-11');
    const row = screen.getByRole('link', { name: /Parkrun/ });
    expect(row.textContent).toMatch(/Parkrun.*Tune-up · Predicted \d+:\d{2}.*5 km/);
    expect(weekHeadings()[3]?.textContent).toContain('Tune-up race');
    expect(weekHeadings()[0]?.textContent).not.toContain('Tune-up race');
  });

  it('notes weeks adjusted for time off', () => {
    const adjusted: Plan = {
      ...benchmark,
      weeks: benchmark.weeks.map((w, i) =>
        i === 1
          ? { ...w, adjustment: 'away' }
          : i === 2
            ? { ...w, adjustment: 'easing' }
            : i === 4
              ? { ...w, adjustment: 'return' }
              : w,
      ),
    };
    show(adjusted, '2026-11-23');
    const headings = weekHeadings();
    expect(headings[1]?.textContent).toContain('Away');
    expect(headings[2]?.textContent).toContain('Easing off');
    expect(headings[4]?.textContent).toContain('Building back');
    expect(headings[0]?.textContent).not.toMatch(/Away|Easing off|Building back/);
  });

  it('shows seven day rows per week, with rest days as a weekday only', () => {
    show(benchmark, '2026-11-23');
    const week1 = screen.getByRole('list', { name: 'Week 1 days' });
    const weekdays = within(week1)
      .getAllByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)
      .map((el) => el.textContent);
    expect(weekdays).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const friday = within(week1).getByText('Fri').closest('li');
    expect(friday?.textContent).toBe('Fri');
  });

  it('opens a rest day of the current plan on Today', () => {
    show(benchmark, '2026-11-23');
    const week1 = screen.getByRole('list', { name: 'Week 1 days' });
    const rest = within(week1).getByRole('link', { name: 'Friday 27 November, rest' });
    expect(rest.getAttribute('href')).toBe('#/today?date=2026-11-27');
  });

  it('ends a mid-week lead-in week on its Sunday and marks week 1 from its Monday', () => {
    const request = FIXTURES.find((f) => f.id === 'marathon315')?.request;
    if (!request) throw new Error('no marathon fixture');
    const plan = generatePlan({ ...request, startDate: '2026-12-09' });
    show(plan, '2026-12-15');
    expect(weekHeadings()[0]?.textContent).toMatch(/^Week 0 · 9 Dec–13 Dec · /);
    const week0 = screen.getByRole('list', { name: 'Week 0 days' });
    expect(
      within(week0)
        .getAllByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)
        .map((el) => el.textContent),
    ).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    const timeline = screen.getByRole('group', { name: 'Weeks' });
    expect(
      within(timeline).getByRole('button', { name: 'Week 1' }).getAttribute('aria-current'),
    ).toBe('true');
  });

  it('shows strength rows with length, type and intensity', () => {
    show(benchmark, '2026-11-23');
    const week1 = screen.getByRole('list', { name: 'Week 1 days' });
    expect(within(week1).getByText('upper body, moderate')).toBeTruthy();
    expect(within(week1).getAllByText('75 min').length).toBeGreaterThan(0);
  });

  it('links a run row to its workout with the viewed date', () => {
    const run = benchmark.weeks[0]?.sessions.find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run in week 1');
    show(benchmark, '2026-12-01');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(toHash({ name: 'workout', id: run.id }, '2026-12-01'));
  });

  it('links a strength row to its detail page', () => {
    const strength = benchmark.weeks[0]?.sessions.find((s) => s.kind === 'strength');
    if (!strength) throw new Error('expected strength in week 1');
    show(benchmark, '2026-12-01');
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(toHash({ name: 'workout', id: strength.id }, '2026-12-01'));
  });

  it('links the race row to the race', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(benchmark, '2026-12-01');
    const link = screen
      .getAllByRole('link')
      .find(
        (a) => a.getAttribute('href') === toHash({ name: 'workout', id: race.id }, '2026-12-01'),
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

  it('marks the viewed week in the timeline and scrolls to a tapped week', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show(benchmark, '2026-12-01');
    const timeline = screen.getByRole('group', { name: 'Weeks' });
    expect(
      within(timeline).getByRole('button', { name: 'Week 2' }).getAttribute('aria-current'),
    ).toBe('true');
    fireEvent.click(within(timeline).getByRole('button', { name: 'Week 3' }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect((scroll.mock.contexts[0] as Element).id).toBe('week-3');
  });

  it('draws the race flag only for race plans', () => {
    show(benchmark, '2026-12-01');
    expect(screen.getByLabelText(/^Weekly volume.*Race at the end\.$/)).toBeTruthy();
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
    expect(screen.queryByText(/weeks? \d+ days?$|^Race day$|^Race was/)).toBeNull();
    expect(screen.getByLabelText(/^Weekly volume/).getAttribute('aria-label')).not.toContain(
      'Race',
    );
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

  it('an open-ended base shows no day after its follower takes over', () => {
    const req = benchmark.request;
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const lined = generatePlan({
      ...req,
      startDate: '2027-01-06',
      race: { ...req.race, date: '2027-05-02' },
    });
    showChain(baseOpenEnded, {
      chain: { next: { plan: lined, lined: true, id: 'n1' }, lined: lined.request },
    });
    expect(weekHeadings().at(-1)?.textContent).toMatch(/^Week \d+ · 4 Jan–5 Jan · /);
    const ids = new Set(
      baseOpenEnded.weeks
        .flatMap((w) => w.sessions)
        .filter((s) => s.date > '2027-01-05')
        .map((s) => s.id),
    );
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');
    expect(hrefs.some((h) => [...ids].some((id) => h.includes(`/workout/${id}?`)))).toBe(false);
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
    expect(weekHeadings()[1]?.textContent).toMatch(/ · \d+(\.\d)? mi · /);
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
