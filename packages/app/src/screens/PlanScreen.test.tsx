import { textFor } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, moveSession } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { findSession, raceSession } from '../lib/dates';
import { FIXTURES } from '../lib/planSource';
import type { ArchivedPlan, HistoryEntry } from '@plansays/training';
import { openPlace, pushHash } from '../lib/navigation';
import { toHash } from '../lib/route';
import { yogaOn } from '../test/activity';
import { expectNoKm, renderInMiles } from '../test/miles';
import { layOutRows } from '../test/layOutRows';
import { customRacePlan, fixturePlans, raceChain } from '../test/plans';
import { proposing } from '../test/propose';
import { PlanEmpty, PlanScreen } from './PlanScreen';

const { benchmark, runWalkFirstTimer, baseOpenEnded } = fixturePlans;

const NO_ARCHIVE = { entries: [], dropped: 0, indexReadable: true };

const show = (
  plan: Plan,
  date: IsoDate,
  onNewPlan = vi.fn(),
  history: readonly HistoryEntry[] = [],
  propose = vi.fn(),
) =>
  render(
    <PlanScreen
      activities={[]}
      planId="p1"
      plan={plan}
      date={date}
      today={date}
      pendingIds={[]}
      history={history}
      onNewPlan={onNewPlan}
      propose={propose}
      chain={{}}
      archive={NO_ARCHIVE}
    />,
  );

type Editable = Extract<ComponentProps<typeof PlanScreen>, { onNewPlan: unknown }>;

const showChain = (plan: Plan, more: Partial<Editable>) =>
  render(
    <PlanScreen
      activities={[]}
      planId="p1"
      plan={plan}
      date="2027-01-10"
      today="2027-01-10"
      pendingIds={[]}
      history={[]}
      onNewPlan={vi.fn()}
      propose={vi.fn()}
      chain={{}}
      archive={NO_ARCHIVE}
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
const shownWeeks = () => weekHeadings().map((h) => h.textContent);
const pressedWeeks = () =>
  weekButtons()
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('aria-label')?.split(',')[0]);
const pickWeek = (index: number) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Week ${index}, `) }));

const originalScroll = Element.prototype.scrollIntoView;
const scroll = vi.fn();
beforeEach(() => {
  // The week picked is kept in the history entry
  openPlace();
  scroll.mockReset();
  Element.prototype.scrollIntoView = scroll;
});
afterEach(() => {
  Element.prototype.scrollIntoView = originalScroll;
  vi.restoreAllMocks();
});

describe('PlanScreen', () => {
  const subLine = () => screen.getByRole('heading', { level: 1 }).nextElementSibling?.textContent;

  const namedRace = (name: string): Plan => {
    const { request } = benchmark;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    return generatePlan({ ...request, race: { ...request.race, name } });
  };

  it('names the race and its day under the title, without a button', () => {
    show(namedRace('Spring 10K'), '2027-01-10');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Plan');
    expect(subLine()).toBe('Spring 10K, 24 January');
    const header = screen.getByRole('heading', { level: 1 }).closest('header');
    if (!header) throw new Error('expected a header');
    expect(within(header).queryByRole('button')).toBeNull();
  });

  it('adds the year of a race that is not this year, whatever the date in the route', () => {
    showChain(namedRace('Spring 10K'), { date: '2027-01-10', today: '2026-12-10' });
    expect(subLine()).toBe('Spring 10K, 24 January 2027');
  });

  it('shows the overview of a race plan', () => {
    show(benchmark, '2027-01-10');
    expect(screen.getByText('Race in').parentElement?.textContent).toBe('Race in 2 weeks');
    expect(screen.getByText('Estimated finish')).toBeTruthy();
  });

  it('counts down and marks the week from today, not from the date in the route', () => {
    showChain(benchmark, { date: '2026-12-01', today: '2027-01-12' });
    expect(screen.getByText('Race in').parentElement?.textContent).toBe('Race in 1 week 5 days');
    expect(currentWeeks()).toEqual([expect.stringMatching(/^Week 8, /)]);
  });

  it('shows the race name as literal text', () => {
    const { container } = show(namedRace('<b>Frost</b>'), '2027-01-10');
    expect(subLine()).toBe('<b>Frost</b>, 24 January');
    expect(container.querySelector('b')).toBeNull();
  });

  it('names an unnamed race by its distance', () => {
    show(namedRace(''), '2027-01-10');
    expect(subLine()).toBe('10\u00a0km race, 24 January');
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
    show(benchmark, '2027-01-20');
    const link = screen
      .getAllByRole('link')
      .find(
        (a) => a.getAttribute('href') === toHash({ name: 'workout', id: race.id }, '2027-01-20'),
      );
    expect(link?.textContent).toContain('10\u00a0km');
  });

  describe('after the week', () => {
    const entry: HistoryEntry = {
      id: 'e1',
      note: { kind: 'move', session: 'long-easy', fromDate: '2026-12-12', toDate: '2026-12-13' },
      appliedAt: new Date(2026, 11, 10, 12).toISOString(),
      before: benchmark,
    };
    const rows = () =>
      screen
        .getAllByRole('link', { name: /^(Your plans|Paces and zones|Changes) / })
        .map((a) => [a.textContent?.trim(), a.getAttribute('href')]);
    const to = (name: 'plans' | 'paces' | 'changes', date: IsoDate) => toHash({ name }, date);

    it('opens the plans, the paces and the changes from rows', () => {
      const date = '2026-12-01';
      const { recovery } = raceChain();
      showChain(benchmark, {
        date,
        history: [entry],
        chain: { next: { plan: recovery, lined: false, id: 'n1' } },
      });
      const race = raceSession(benchmark);
      const time = textFor('en').format.raceTime(race?.targetTimeS ?? NaN);
      expect(rows()).toEqual([
        ['Your plans Next: Recovery, 1 week', to('plans', date)],
        [`Paces and zones Fitness today: 10\u00a0km in ${time}`, to('paces', date)],
        ['Changes Last one 10 Dec, with Undo', to('changes', date)],
      ]);
    });

    it('has no changes before the first, and no fitness without a race', () => {
      show(runWalkFirstTimer, '2026-12-14');
      expect(rows()).toEqual([
        ['Your plans Past and next plans', to('plans', '2026-12-14')],
        ['Paces and zones What your sessions are based on', to('paces', '2026-12-14')],
      ]);
    });

    // Whichever side of UTC the clock is, one of them is on another day there
    it.each([
      ['just after midnight', 0],
      ['just before midnight', 23],
    ])('dates the newest change by the day it was here, %s', (_case, hour) => {
      const newest = {
        ...entry,
        id: 'e2',
        appliedAt: new Date(2026, 11, 21, hour, 30).toISOString(),
      };
      showChain(benchmark, { history: [newest, entry] });
      expect(screen.getByRole('link', { name: 'Changes Last one 21 Dec, with Undo' })).toBeTruthy();
    });

    it('says that the next plan could not be built', () => {
      showChain(benchmark, { chain: { nextError: { code: 'general' } } });
      expect(
        screen.getByRole('link', { name: "Your plans Your next plan couldn't be built." }),
      ).toBeTruthy();
    });

    it('has a button for a new plan, unless stored data could not be read', () => {
      const onNewPlan = vi.fn();
      const { unmount } = show(benchmark, '2026-12-01', onNewPlan);
      fireEvent.click(screen.getByRole('button', { name: 'New plan' }));
      expect(onNewPlan).toHaveBeenCalledOnce();
      unmount();
      showChain(benchmark, { onNewPlan: undefined });
      expect(screen.queryByRole('button', { name: 'New plan' })).toBeNull();
    });

    it('has none of what the rows open', () => {
      show(benchmark, '2026-12-01', vi.fn(), [entry]);
      const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(titles.at(-1)).toBe('Week 2');
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
      expect(screen.queryByRole('link', { name: /^Fitness today/ })).toBeNull();
    });
  });

  describe('the week', () => {
    it('is the current one, by today and not by the date in the route', () => {
      showChain(benchmark, { date: '2026-12-01', today: '2027-01-12' });
      expect(shownWeeks()).toEqual(['Week 8']);
      expect(pressedWeeks()).toEqual(['Week 8']);
      expect(screen.getByRole('link', { current: 'date' }).getAttribute('aria-label')).toMatch(
        /^Tuesday 12 January, /,
      );
    });

    it.each([
      ['the first before the plan starts', '2026-11-01', 'Week 1'],
      ['the last after its end', '2027-02-01', 'Week 9'],
    ])('is %s', (_case, today, week) => {
      show(benchmark, today);
      expect(shownWeeks()).toEqual([week]);
      expect(currentWeeks()).toEqual([]);
    });

    it('is the one tapped in the chart, scrolled to only as far as needed', () => {
      show(benchmark, '2027-01-12');
      pickWeek(3);
      expect(shownWeeks()).toEqual(['Week 3']);
      expect(pressedWeeks()).toEqual(['Week 3']);
      expect(currentWeeks()).toEqual([expect.stringMatching(/^Week 8, /)]);
      expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'nearest' });
      // With the line under the title, however many rows it takes
      expect((scroll.mock.contexts[0] as Element).textContent).toMatch(/^Week 37–13 Dec · .*\skm$/);
    });

    it('changes with its buttons, without a scroll', () => {
      show(benchmark, '2027-01-12');
      fireEvent.click(screen.getByRole('button', { name: 'Previous week' }));
      expect(shownWeeks()).toEqual(['Week 7']);
      expect(pressedWeeks()).toEqual(['Week 7']);
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
      expect(shownWeeks()).toEqual(['Week 9']);
      expect(scroll).not.toHaveBeenCalled();
    });

    it('stays picked for the history entry only', () => {
      const first = show(benchmark, '2027-01-12');
      pickWeek(3);
      first.unmount();
      const back = show(benchmark, '2027-01-12');
      expect(shownWeeks()).toEqual(['Week 3']);
      back.unmount();
      pushHash('#/settings');
      show(benchmark, '2027-01-12');
      expect(shownWeeks()).toEqual(['Week 8']);
    });

    const screenOf = (plan: Plan, today: IsoDate, planId = 'p1') => (
      <PlanScreen
        activities={[]}
        planId={planId}
        plan={plan}
        date={today}
        today={today}
        pendingIds={[]}
        history={[]}
        onNewPlan={vi.fn()}
        propose={vi.fn()}
        chain={{}}
        archive={NO_ARCHIVE}
      />
    );

    it('stays picked as the plan changes, while the plan has it', () => {
      const { rerender } = render(screenOf(baseOpenEnded, '2026-12-15'));
      pickWeek(4);
      rerender(screenOf({ ...baseOpenEnded, warnings: [] }, '2026-12-15'));
      expect(shownWeeks()).toEqual(['Week 4']);
      const shorter = { ...baseOpenEnded, weeks: baseOpenEnded.weeks.slice(0, 3) };
      rerender(screenOf(shorter, '2026-12-15'));
      expect(shownWeeks()).toEqual(['Week 1']);
      expect(pressedWeeks()).toEqual(['Week 1']);
    });

    it('is the current one of another plan, while Plan is open and on the way back', () => {
      const { request } = fixturePlans.half205Hilly;
      const half = generatePlan({ ...request, startDate: '2027-01-04' });
      const { rerender, unmount } = render(screenOf(baseOpenEnded, '2027-01-03'));
      pickWeek(2);
      rerender(screenOf(half, '2027-01-04', 'p2'));
      expect(shownWeeks()).toEqual(['Week 1']);
      expect(pressedWeeks()).toEqual(['Week 1']);
      unmount();
      render(screenOf(half, '2027-01-04', 'p2'));
      expect(shownWeeks()).toEqual(['Week 1']);
    });

    it.each([
      [
        'its buttons',
        () => void fireEvent.click(screen.getByRole('button', { name: 'Previous week' })),
      ],
      ['its bar', () => pickWeek(7)],
    ])('follows the day again once %s went back to the current one', (_case, goBack) => {
      const { rerender, unmount } = render(screenOf(benchmark, '2027-01-10'));
      expect(shownWeeks()).toEqual(['Week 7']);
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
      goBack();
      expect(shownWeeks()).toEqual(['Week 7']);
      rerender(screenOf(benchmark, '2027-01-11'));
      expect(shownWeeks()).toEqual(['Week 8']);
      unmount();
      render(screenOf(benchmark, '2027-01-11'));
      expect(shownWeeks()).toEqual(['Week 8']);
    });

    it('opens all weeks with the viewed date', () => {
      showChain(benchmark, { date: '2026-12-01' });
      expect(screen.getByRole('link', { name: 'All weeks' }).getAttribute('href')).toBe(
        toHash({ name: 'weeks' }, '2026-12-01'),
      );
    });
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
    pickWeek(9);
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('shows the start time and the activities of a day in the week', () => {
    showChain(benchmark, {
      today: '2026-11-23',
      startTimes: { '2026-11-26-run-1': '18:00' },
      activities: [yogaOn('2026-11-27')],
    });
    expect(screen.getByRole('link', { name: /^Thursday 26 November, .*, 18:00, / })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /^Friday 27 November, .*, Yoga 30 min$/ }),
    ).toBeTruthy();
  });

  it('shows a run/walk plan by kind and length', () => {
    show(runWalkFirstTimer, '2026-12-14');
    expect(subLine()).toBe('Run/walk plan, 7 weeks');
    expect(screen.queryByText(/^Race/)).toBeNull();
    expect(screen.queryByRole('img', { name: 'Race' })).toBeNull();
  });

  it('says open-ended for an open-ended base plan', () => {
    show(baseOpenEnded, '2026-12-14');
    expect(subLine()).toBe('Base plan, open-ended');
  });

  it('says 1 week for a plan of one', () => {
    const { recovery } = raceChain();
    show(recovery, '2027-01-26');
    expect(subLine()).toBe('Recovery plan, 1 week');
  });

  it('renders every fixture without throwing', () => {
    for (const plan of Object.values(fixturePlans)) {
      const { unmount } = show(plan, plan.weeks[0]?.startDate ?? '2026-12-14');
      expect(weekHeadings()).toHaveLength(1);
      unmount();
    }
  });

  it('opens one sheet at a time from Adjust to the race time preview', () => {
    const propose = vi.fn();
    show(benchmark, '2026-12-11', vi.fn(), [], propose);
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    expect(screen.getByRole('dialog', { name: 'Adjust your plan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Race time/ }));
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

  describe('adjusting', () => {
    const panel = () =>
      within(screen.getByRole('region', { name: 'Not feeling well, or going away?' }));
    const dialogs = () => screen.queryAllByRole('dialog').map((d) => d.getAttribute('aria-label'));

    it('has its panel between the overview and the week', () => {
      show(benchmark, '2026-12-11');
      const title = panel().getByRole('heading', { level: 2 });
      const chart = screen.getByRole('group', { name: 'Weeks' });
      const [week] = weekHeadings();
      if (!week) throw new Error('expected weeks');
      expect(chart.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(title.compareDocumentPosition(week)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it.each(['Not feeling 100%', 'Going away'])(
      'opens %s from its button, and gives the focus back',
      (name) => {
        show(benchmark, '2026-12-11');
        const button = panel().getByRole('button', { name });
        button.focus();
        fireEvent.click(button);
        expect(dialogs()).toEqual([name]);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(dialogs()).toEqual([]);
        expect(document.activeElement).toBe(button);
      },
    );

    it.each(['Not feeling 100%', 'Going away', 'At altitude'])(
      'opens %s from the Adjust sheet, and gives the focus back to what opened that',
      (name) => {
        show(benchmark, '2026-12-11');
        const more = panel().getByRole('button', { name: 'More ways to adjust' });
        more.focus();
        fireEvent.click(more);
        expect(dialogs()).toEqual(['Adjust your plan']);
        const row = within(screen.getByRole('dialog')).getByRole('button', {
          name: new RegExp(`^${name}`),
        });
        row.focus();
        fireEvent.click(row);
        expect(dialogs()).toEqual([name]);
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(document.activeElement).toBe(more);
      },
    );
  });

  it('opens the Change running days sheet from Adjust', () => {
    show(benchmark, '2026-12-11');
    fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
    fireEvent.click(screen.getByRole('button', { name: /^Running days/ }));
    expect(screen.getAllByRole('dialog').map((d) => d.getAttribute('aria-label'))).toEqual([
      'Change running days',
    ]);
  });
});

describe('PlanScreen chain', () => {
  const { race } = raceChain();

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

    it('shows no week and no day after the takeover', () => {
      showOn('2026-12-15');
      expect(weekButtons()).toHaveLength(4);
      pickWeek(4);
      const days = within(screen.getByRole('list', { name: 'Week 4 days' }));
      expect(days.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
        expect.stringMatching(/^Monday 4 January, /),
        'Tuesday 5 January, rest',
      ]);
      const next = screen.getByRole('button', { name: 'Next week' });
      expect(next.getAttribute('aria-disabled')).toBe('true');
    });

    it('ends the activity sheet’s dates at the takeover', () => {
      showOn('2026-12-15');
      fireEvent.click(screen.getByRole('button', { name: 'More ways to adjust' }));
      fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
      const sheet = screen.getByRole('dialog', { name: 'Add an activity' });
      expect((within(sheet).getByLabelText('Date') as HTMLInputElement).max).toBe('2027-01-05');
    });

    it.each([
      ['on its last day', '2027-01-05', [expect.stringMatching(/^Week 4, /)]],
      ['once its follower should have taken over', '2027-01-06', []],
    ])('shows the last week %s', (_case, today, current) => {
      showOn(today);
      expect(shownWeeks()).toEqual(['Week 4']);
      expect(currentWeeks()).toEqual(current);
    });
  });

  it('shows and drags a session planned after the takeover and moved before it', async () => {
    const { proposed: base } = moveSession(baseOpenEnded, '2027-01-04-run-1', '2027-01-02');
    const { request } = fixturePlans.half205Hilly;
    const lined = generatePlan({ ...request, startDate: '2027-01-04' });
    const propose = vi.fn();
    showChain(base, {
      today: '2027-01-01',
      propose,
      chain: { next: { plan: lined, lined: true, id: 'n1' }, lined: lined.request },
    });
    expect(shownWeeks()).toEqual(['Week 3']);
    const { at } = layOutRows();
    fireEvent.mouseDown(
      document.querySelector('[data-drag-id="2027-01-02-run-1"] a') as Element,
      at('2027-01-02'),
    );
    fireEvent.mouseMove(window, at('2027-01-03'));
    fireEvent.mouseUp(window, at('2027-01-03'));
    expect(propose).toHaveBeenCalledExactlyOnceWith({
      op: 'moveSession',
      args: { sessionId: '2027-01-02-run-1', toDate: '2027-01-03' },
    });
    // A drop swallows the click that follows it, until the next task
    await new Promise((resolve) => setTimeout(resolve));
  });

  it('drags a session within the week shown', async () => {
    const { propose, proposed } = proposing(benchmark, '2026-12-08');
    showChain(benchmark, { today: '2026-12-08', propose });
    const { rows, at } = layOutRows();
    expect([rows[0], rows.at(-1)].map((r) => r?.dataset['day'])).toEqual([
      '2026-12-07',
      '2026-12-13',
    ]);
    fireEvent.mouseDown(document.querySelector('[data-day="2026-12-08"] a') as Element, {
      ...at('2026-12-08'),
    });
    fireEvent.mouseMove(window, at('2026-12-09'));
    fireEvent.mouseUp(window, at('2026-12-09'));
    expect(proposed.mock.calls[0]?.[1]).toBe('Move Easy run to Wednesday');
    // A drop swallows the click that follows it, until the next task
    await new Promise((resolve) => setTimeout(resolve));
  });

  it('a read-only plan has every week, and a bar scrolls to one', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{ title: 'Spring 10K', outcome: 'completed', id: 'a1', pendingIds: [] }}
      />,
    );
    expect(weekHeadings()).toHaveLength(9);
    expect(pressedWeeks()).toEqual([]);
    expect(screen.queryByRole('link', { name: 'All weeks' })).toBeNull();
    pickWeek(3);
    expect(weekHeadings()).toHaveLength(9);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
    expect((scroll.mock.contexts[0] as Element).textContent).toBe('Week 3');
  });

  it('a past plan stopped halfway has no missed run after that day, and no current week', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2026-12-29"
        today="2026-12-29"
        readOnly={{
          title: 'Spring 10K',
          outcome: 'abandoned',
          id: 'a1',
          pendingIds: [],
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

  it('a run of a past plan that waits for its treadmill speeds is recorded, not missed', () => {
    const run = findSession(race, '2026-12-08-run-1');
    if (!run) throw new Error('expected a run');
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2026-12-11"
        today="2026-12-11"
        readOnly={{
          title: 'Spring 10K',
          outcome: 'abandoned',
          id: 'a1',
          pendingIds: [run.id],
          archivedOn: '2026-12-10',
        }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Tuesday 8 December, .*, recorded$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Monday 7 December, .*, missed$/ })).toBeTruthy();
  });

  it('a past race with a saved result is done', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{
          title: 'Spring 10K',
          outcome: 'completed',
          id: 'a1',
          pendingIds: [],
          archivedOn: '2027-01-25',
          goalResult: { distanceM: 10_000, timeS: 2980, date: '2027-01-24' },
        }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('an open-ended past base shows the day it stopped', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={baseOpenEnded}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{
          title: 'Base plan',
          outcome: 'completed',
          id: 'a1',
          pendingIds: [],
          end: '2027-01-05',
        }}
      />,
    );
    expect(screen.getByText('14 Dec–5 Jan · Completed')).toBeTruthy();
  });

  it('the next plan has its dates alone under its name', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2026-11-01"
        today="2026-11-01"
        readOnly={{ title: '10 km race', id: 'next', pendingIds: [] }}
      />,
    );
    expect(screen.getByText('23 Nov–24 Jan')).toBeTruthy();
  });

  it('a past plan opens read-only, with its dates and outcome under its name', () => {
    render(
      <PlanScreen
        activities={[]}
        plan={race}
        date="2027-03-01"
        today="2027-03-01"
        readOnly={{ title: 'Spring 10K', outcome: 'completed', id: 'a1', pendingIds: [] }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Spring 10K');
    expect(screen.getByText('23 Nov–24 Jan · Completed')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Not feeling well, or going away?' })).toBeNull();
    for (const name of ['New plan', 'Set up next plan']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(
      screen.queryByRole('link', { name: /^(Your plans|Paces and zones|Changes) / }),
    ).toBeNull();
    expect(screen.getByRole('region', { name: 'Notes on your plan' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Plan' }).getAttribute('href')).toBe(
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
  it('shows the header, the weeks and the rows in miles', () => {
    renderInMiles(
      <PlanScreen
        activities={[]}
        planId="p1"
        plan={{ ...benchmark, warnings: [] }}
        date="2027-01-10"
        today="2027-01-10"
        pendingIds={[]}
        history={[]}
        onNewPlan={vi.fn()}
        propose={vi.fn()}
        chain={{}}
        archive={NO_ARCHIVE}
      />,
    );
    expect(screen.getByText('10K race, 24 January')).toBeTruthy();
    expect(screen.getByText('26 mi')).toBeTruthy();
    expectNoKm();
  });

  it('names an unnamed race of another length in its row', () => {
    renderInMiles(
      <PlanScreen
        activities={[]}
        plan={customRacePlan()}
        date="2027-01-10"
        today="2027-01-10"
        readOnly={{ title: 'Next', id: 'next', pendingIds: [] }}
      />,
    );
    expect(screen.getByRole('link', { name: /^Sun.*9\.3 mi race/ })).toBeTruthy();
    expectNoKm();
  });
});

describe('PlanEmpty', () => {
  const archived = (id: string, plan: Plan): ArchivedPlan => ({
    id,
    plan,
    history: [],
    outcome: 'completed',
    archivedAt: '2027-01-27T10:00:00.000Z',
  });
  const empty = (entries: ArchivedPlan[] = [], onStart = vi.fn()) =>
    render(
      <PlanEmpty
        date="2027-01-10"
        archive={{ entries, dropped: 0, indexReadable: true }}
        onStart={onStart}
      />,
    );

  it('offers to start a plan', () => {
    const onStart = vi.fn();
    empty([], onStart);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Plan');
    screen.getByText('No plan right now');
    fireEvent.click(screen.getByRole('button', { name: 'Start a plan' }));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('lists past plans when there are some', () => {
    empty([archived('a1', benchmark)]);
    const past = within(screen.getByRole('region', { name: 'Past plans' }));
    expect(past.getByRole('link').getAttribute('href')).toBe(
      toHash({ name: 'past', id: 'a1' }, '2027-01-10'),
    );
  });

  it('shows no past plans heading without any', () => {
    empty();
    expect(screen.queryByRole('region', { name: 'Past plans' })).toBeNull();
  });
});
