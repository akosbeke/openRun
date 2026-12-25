import { createRef } from 'react';
import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  InvalidRequestError,
  cutPlanAt,
  generatePlan,
  logSession,
  removeActivity,
} from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  Proposal,
  Session,
  SessionLog,
} from '@plansays/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DayContext } from '../lib/dayState';
import { openPlace } from '../lib/navigation';
import { renderInMiles } from '../test/miles';
import { fixturePlans, withActivity, withTuneUp } from '../test/plans';
import { proposing } from '../test/propose';
import { ActivityGlyph } from './ActivityRow';
import { PlanWeeks } from './PlanWeeks';
import type { WeeksHandle } from './PlanWeeks';
import { Icon } from './ui/Icon';
import type { IconName } from './ui/Icon';

const { benchmark, baseOpenEnded, marathon315, runWalkFirstTimer } = fixturePlans;
const FIRST_DAY = '2026-11-23';

type Options = Partial<Omit<DayContext, 'plan' | 'activities'>> &
  Pick<ComponentProps<typeof PlanWeeks>, 'until' | 'readOnly' | 'ref'> & {
    activities?: readonly ActivityRecord[];
  };

const weeks = (
  plan: Plan,
  today: IsoDate,
  { until, readOnly, ref, activities = [], ...ctx }: Options = {},
) => (
  <PlanWeeks
    plan={plan}
    ctx={{ plan, today, pendingIds: [], ...ctx }}
    activities={activities}
    href={(id) => `#/workout/${id}`}
    {...(until !== undefined && { until })}
    {...(readOnly !== undefined && { readOnly })}
    {...(ref !== undefined && { ref })}
  />
);
const show = (...args: Parameters<typeof weeks>) => render(weeks(...args));

const sessionOn = (plan: Plan, date: IsoDate, kind: Session['kind'] = 'run'): Session => {
  const found = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.date === date && s.kind === kind);
  if (!found) throw new Error(`no ${kind} on ${date}`);
  return found;
};
const log = (plan: Plan, date: IsoDate, status: SessionLog['status'] = 'done'): Plan =>
  logSession(
    plan,
    {
      sessionId: sessionOn(plan, date).id,
      date,
      status,
      ...(status === 'skipped' && { skipReason: 'ill' as const }),
    },
    date,
  );

const tuned = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
const byTime = (plan: Plan): Plan => ({
  ...plan,
  weeks: plan.weeks.map((week) => {
    const timed = { ...week };
    delete (timed as { plannedDistanceM?: number }).plannedDistanceM;
    return timed;
  }),
});

const weekHead = (index: number) => {
  const head = screen.getByRole('heading', { level: 2, name: `Week ${index}` }).parentElement
    ?.parentElement;
  if (!head) throw new Error(`week ${index} has no head`);
  return within(head);
};
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const days = (index: number) => within(screen.getByRole('list', { name: `Week ${index} days` }));
const row = (name: string | RegExp) => screen.getByRole('link', { name });
const filled = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLElement>('[aria-current="date"]'),
];
const earlier = () => screen.queryByRole('button', { name: /earlier week/ });

// The opened weeks are kept in the history entry
beforeEach(() => void openPlace());

describe('a week', () => {
  it('heads a week with its number, dates, phase and distance', () => {
    show(baseOpenEnded, '2026-12-14');
    expect(weekHead(3).getByText('28 Dec–3 Jan · Base')).toBeTruthy();
    expect(weekHead(3).getByText('26 km')).toBeTruthy();
    expect(weekHead(1).getByText('14–20 Dec · Base')).toBeTruthy();
  });

  it('starts a mid-week lead-in week on its first day and ends it on Sunday', () => {
    const plan = generatePlan({ ...marathon315.request, startDate: '2026-12-09' });
    show(plan, '2026-12-09');
    expect(weekHead(0).getByText(/^9–13 Dec · /)).toBeTruthy();
    expect(
      days(0)
        .getAllByText(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/)
        .map((el) => el.textContent),
    ).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('counts the distance of the runs done', () => {
    const plan = log(log(benchmark, '2026-11-30'), '2026-12-01');
    show(log(plan, '2026-12-03', 'skipped'), '2026-12-05', { readOnly: true });
    expect(weekHead(2).getByText('19 of 33.4 km')).toBeTruthy();
    expect(weekHead(3).getByText('36.9 km')).toBeTruthy();
  });

  it('counts the race once its result is saved', () => {
    const goalResult = { distanceM: 10_000, timeS: 2980, date: '2027-01-24' };
    show(benchmark, '2027-01-25', { readOnly: true, goalResult });
    expect(weekHead(9).getByText('10 of 22.1 km')).toBeTruthy();
  });

  it.each([
    ['distance', tuned, '25 of 25 km', '25 km'],
    ['time', byTime(tuned), '2 h 32 min of 2 h 32 min', '2 h 32 min'],
  ])('by %s, counts a tune-up that is over once a run is done', (_case, plan, all, total) => {
    const done = ['2026-12-14', '2026-12-15', '2026-12-17'].reduce((p, d) => log(p, d), plan);
    const { unmount } = show(done, '2026-12-20');
    expect(weekHead(4).getByText(all)).toBeTruthy();
    unmount();
    show(plan, '2026-12-20');
    expect(weekHead(4).getByText(total)).toBeTruthy();
  });

  it('does not count a tune-up before its day is over', () => {
    show(log(tuned, '2026-12-14'), '2026-12-19');
    expect(weekHead(4).getByText('7.5 of 25 km')).toBeTruthy();
  });

  it('counts a race that is over without a result once a run is done', () => {
    show(log(benchmark, '2027-01-18'), '2027-01-25');
    expect(weekHead(9).getByText('14 of 22.1 km')).toBeTruthy();
  });

  it('measures a week by time when a run has no distance', () => {
    show(log(runWalkFirstTimer, '2026-12-14'), '2026-12-15');
    expect(weekHead(1).getByText('34 min of 1 h 46 min')).toBeTruthy();
    expect(weekHead(2).getByText('1 h 55 min')).toBeTruthy();
  });

  it('says which weeks are cut back or adjusted', () => {
    const adjustments = ['away', 'easing', 'tuneUp', undefined, 'return'] as const;
    const plan: Plan = {
      ...benchmark,
      weeks: benchmark.weeks.map((w, i) => {
        const adjustment = adjustments[i];
        return adjustment ? { ...w, adjustment } : w;
      }),
    };
    show(plan, FIRST_DAY);
    expect(weekHead(1).getByText('23–29 Nov · Build · Away')).toBeTruthy();
    expect(weekHead(2).getByText(/ · Easing off$/)).toBeTruthy();
    expect(weekHead(3).getByText(/ · Tune-up race$/)).toBeTruthy();
    expect(weekHead(4).getByText('14–20 Dec · Build · Cutback week')).toBeTruthy();
    expect(weekHead(5).getByText(/ · Building back$/)).toBeTruthy();
    expect(weekHead(6).getByText('28 Dec–3 Jan · Build')).toBeTruthy();
  });

  it('shows its distances in miles', () => {
    renderInMiles(weeks(log(benchmark, FIRST_DAY), '2026-11-24'));
    expect(weekHead(1).getByText('6.2 of 19.6 mi')).toBeTruthy();
    expect(row('Monday 23 November, Long run, 6.2 mi, done')).toBeTruthy();
  });
});

describe('a day', () => {
  it('names each day with its session and state', () => {
    const plan = log(log(benchmark, FIRST_DAY), '2026-11-24', 'skipped');
    show(plan, '2026-11-28', { pendingIds: [sessionOn(plan, '2026-11-28').id] });
    expect(
      days(1)
        .getAllByRole('link')
        .map((a) => a.getAttribute('aria-label')),
    ).toEqual([
      'Monday 23 November, Long run, 10 km, done',
      'Tuesday 24 November, Easy run, 9 km, skipped',
      'Wednesday 25 November, Strength, upper body, moderate, 75 min',
      'Thursday 26 November, Cruise kilometres, 6.5 km, missed',
      expect.stringMatching(/^Thursday 26 November, Strength, .*, 75 min$/),
      'Friday 27 November, rest',
      'Saturday 28 November, Structured fartlek, 6.1 km, recorded',
      'Sunday 29 November, rest',
    ]);
    expect(row('Thursday 10 December, Continuous tempo, 8.1 km, planned')).toBeTruthy();
  });

  it('a waiting treadmill run is recorded, not missed', () => {
    show(benchmark, '2026-11-25', { pendingIds: [sessionOn(benchmark, FIRST_DAY).id] });
    const waiting = row(/^Monday 23 November, Long run/);
    expect(waiting.getAttribute('aria-label')).toMatch(/, recorded$/);
    expect(waiting.textContent).toContain('Recorded');
    expect(waiting.textContent).not.toMatch(/missed/i);
  });

  it('a done run has a check, others a chevron; skipped and missed say so', () => {
    show(log(log(benchmark, FIRST_DAY), '2026-11-24', 'skipped'), '2026-11-27');
    const done = row(/^Monday 23 November/);
    const skipped = row(/^Tuesday 24 November/);
    const missed = row(/^Thursday 26 November, Cruise/);
    const planned = row(/^Saturday 28 November/);
    const mark = (el: HTMLElement) => el.querySelector('.plan-day-mark')?.innerHTML;
    const icon = (name: IconName) => render(<Icon name={name} size={18} />).container.innerHTML;
    expect(mark(done)).toBe(icon('check'));
    for (const el of [skipped, missed, planned]) expect(mark(el)).toBe(icon('chevron'));
    expect(within(skipped).getByText('Skipped')).toBeTruthy();
    expect(within(missed).getByText('Missed')).toBeTruthy();
    expect(planned.textContent).not.toMatch(/skipped|missed/i);
  });

  it('opens its session', () => {
    show(benchmark, FIRST_DAY);
    const { id } = sessionOn(benchmark, FIRST_DAY);
    expect(row(/^Monday 23 November/).getAttribute('href')).toBe(`#/workout/${id}`);
  });

  it('shows what a strength session and a tune-up are', () => {
    show(tuned, '2026-12-11');
    expect(
      within(row(/^Wednesday 16 December, Strength/)).getByText('Upper body, light'),
    ).toBeTruthy();
    const race = row(
      /^Saturday 19 December, Parkrun, Tune-up · Predicted \d+:\d\d, 5 km, planned$/,
    );
    expect(race.textContent).toMatch(/Parkrun.*Tune-up · Predicted \d+:\d\d.*5\u00a0km/);
  });

  it('a rest day says Rest and opens Today on that date', () => {
    show(benchmark, FIRST_DAY);
    const rest = row('Friday 27 November, rest');
    expect(rest.textContent).toContain('Rest');
    expect(rest.getAttribute('href')).toBe('#/today?date=2026-11-27');
  });

  it('shows an activity’s line on its day', () => {
    const on = (date: IsoDate, over: Partial<ActivityRecord> = {}): ActivityRecord => ({
      id: `a-${date}`,
      source: { bundleId: 'com.apple.health.test' },
      start: `${date}T08:00:00.000Z`,
      end: `${date}T11:00:00.000Z`,
      date,
      type: 'hike',
      durationS: 10800,
      ...over,
    });
    show(benchmark, FIRST_DAY, {
      activities: [
        on('2026-11-27', { distanceM: 12000 }),
        on(FIRST_DAY, { type: 'yoga', durationS: 1800 }),
      ],
    });
    const rest = row('Friday 27 November, rest, Hike 12.00 km');
    expect(within(rest).getByText('Hike · 12.00 km')).toBeTruthy();
    const run = row(/^Monday 23 November, Long run, 10 km, planned, Yoga 30 min$/);
    expect(within(run).getByText('Yoga · 30 min')).toBeTruthy();
    expect(screen.getAllByText(/^(Hike|Yoga) · /)).toHaveLength(2);
  });

  it('shows a planned activity as its own row, then done once one like it is logged', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'hike', minutes: 180, effort: 5 },
      FIRST_DAY,
    );
    const hike = sessionOn(plan, '2026-11-27', 'activity');
    const mark = (el: HTMLElement) => el.querySelector('.plan-day-mark')?.innerHTML;
    const icon = (name: IconName) => render(<Icon name={name} size={18} />).container.innerHTML;
    const { unmount } = show(plan, FIRST_DAY);
    const planned = row('Friday 27 November, Hike, Planned · hard, 3 h');
    expect(planned.getAttribute('href')).toBe(`#/workout/${hike.id}`);
    expect(planned.querySelector('.plan-day-glyph')?.innerHTML).toBe(
      render(<ActivityGlyph type="hike" size={20} />).container.innerHTML,
    );
    expect(planned.style.background).toBe('');
    expect(mark(planned)).toBe(icon('chevron'));
    expect(screen.getAllByText('Moved for your hike').length).toBeGreaterThan(0);
    unmount();

    show(plan, '2026-11-28', {
      activities: [
        {
          id: 'h',
          source: { bundleId: 'com.apple.health.test' },
          start: '2026-11-27T08:00:00.000Z',
          end: '2026-11-27T11:00:00.000Z',
          date: '2026-11-27',
          type: 'hike',
          durationS: 10800,
        },
      ],
    });
    const done = row(/^Friday 27 November, Hike, Done · hard, 3 h, Hike /);
    expect(mark(done)).toBe(icon('check'));
  });

  it('says only the effort for a past activity that was not done', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'hike', minutes: 180, effort: 5 },
      FIRST_DAY,
    );
    show(plan, '2026-11-28');
    const past = row('Friday 27 November, Hike, Hard, 3 h');
    expect(within(past).getByText('Hard')).toBeTruthy();
    expect(past.textContent).not.toContain('Planned');
  });

  it('says a run moved for a hike only while the hike is still planned', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'hike', minutes: 180, effort: 5 },
      FIRST_DAY,
    );
    const { unmount } = show(plan, FIRST_DAY);
    expect(screen.getAllByText('Moved for your hike').length).toBeGreaterThan(0);
    unmount();
    const hike = sessionOn(plan, '2026-11-27', 'activity');
    show(removeActivity(plan, hike.id, FIRST_DAY).proposed, FIRST_DAY);
    expect(screen.queryByText('Moved for your hike')).toBeNull();
  });

  it('says only Planned for an activity without an effort', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'yoga', minutes: 45 },
      FIRST_DAY,
    );
    show(plan, FIRST_DAY);
    expect(within(row(/^Friday 27 November, Yoga/)).getByText('Planned')).toBeTruthy();
  });

  it('a rest day of a read-only plan is not a link', () => {
    show(benchmark, FIRST_DAY, { readOnly: true });
    expect(screen.queryByRole('link', { name: /, rest$/ })).toBeNull();
    expect(days(1).getByText('Fri').closest('li')?.textContent).toContain('Rest');
  });

  it('two sessions on a day: the weekday is shown once, and the run carries the fill', () => {
    const { container } = show(benchmark, '2026-12-10');
    expect(days(3).getAllByText('Thu')).toHaveLength(1);
    expect(within(row(/^Thursday 10 December, Continuous tempo/)).getByText('Thu')).toBeTruthy();
    expect(row(/^Thursday 10 December, Strength/)).toBeTruthy();
    expect(filled(container)).toEqual([row(/^Thursday 10 December, Continuous tempo/)]);
  });
});

describe('today', () => {
  it('fills today in the effort of its day', () => {
    const { container } = show(benchmark, '2026-12-10');
    const [tempo] = filled(container);
    expect(tempo?.classList.contains('on-fill')).toBe(true);
    expect(tempo?.style.background).toBe('var(--fill-4)');
  });

  it.each([
    ['a rest day', benchmark, '2026-12-11', /, rest$/],
    ['a strength day', benchmark, '2026-12-09', /, Strength, /],
    ['a skipped run', log(benchmark, '2026-12-08', 'skipped'), '2026-12-08', /, skipped$/],
  ] as const)('%s has the neutral fill', (_case, plan, today, name) => {
    const { container } = show(plan, today);
    const [now, ...others] = filled(container);
    expect(others).toEqual([]);
    expect(now?.getAttribute('aria-label')).toMatch(name);
    expect(now?.classList.contains('plan-day-today')).toBe(true);
    expect(now?.classList.contains('on-fill')).toBe(false);
    expect(now?.style.background).toBe('');
  });

  it('is not filled in a read-only plan', () => {
    const { container } = show(benchmark, '2026-12-10', { readOnly: true });
    expect(filled(container)).toEqual([]);
  });
});

describe('the weeks that are over', () => {
  it('are folded', () => {
    show(benchmark, '2027-01-19');
    expect(headings()).toEqual(['Week 9']);
    const button = screen.getByRole('button', { name: '8 earlier weeks' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(headings()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Week ${n}`));
    fireEvent.click(button);
    expect(headings()).toEqual(['Week 9']);
  });

  it('are counted in the singular too, from the Monday after', () => {
    const { unmount } = show(benchmark, '2026-11-29');
    expect(earlier()).toBeNull();
    unmount();
    show(benchmark, '2026-11-30');
    expect(earlier()?.textContent).toBe('1 earlier week');
  });

  it('include a mid-week lead-in week', () => {
    show(generatePlan({ ...marathon315.request, startDate: '2026-12-09' }), '2026-12-14');
    expect(earlier()?.textContent).toBe('1 earlier week');
    expect(headings()[0]).toBe('Week 1');
    fireEvent.click(screen.getByRole('button', { name: '1 earlier week' }));
    expect(headings()[0]).toBe('Week 0');
  });

  it('stay folded on the last day of the plan, which is filled', () => {
    const { container } = show(benchmark, '2027-01-24');
    expect(earlier()?.textContent).toBe('8 earlier weeks');
    expect(filled(container)).toEqual([row(/^Sunday 24 January/)]);
  });

  it.each([
    ['in the first week', '2026-11-25', {}],
    ['before the plan starts', '2026-11-01', {}],
    ['after the plan has ended', '2027-01-25', {}],
    ['in a read-only plan', '2027-01-19', { readOnly: true }],
  ])('are not folded %s', (_case, today, options) => {
    show(benchmark, today, options);
    expect(earlier()).toBeNull();
    expect(headings()).toHaveLength(9);
  });

  it('stay open for the history entry, and not once closed again', () => {
    const { unmount } = show(benchmark, '2027-01-19');
    fireEvent.click(screen.getByRole('button', { name: '8 earlier weeks' }));
    unmount();
    const second = show(benchmark, '2027-01-19');
    expect(headings()).toHaveLength(9);
    fireEvent.click(screen.getByRole('button', { name: '8 earlier weeks' }));
    second.unmount();
    show(benchmark, '2027-01-19');
    expect(headings()).toHaveLength(1);
  });
});

describe('a plan cut short by its follower', () => {
  const until = '2027-01-05';
  const cut = cutPlanAt(baseOpenEnded, until);
  if (!cut) throw new Error('expected a part of the base');

  it('shows no day after a follower takes over', () => {
    show(cut, '2027-01-04', { until });
    expect(weekHead(4).getByText(/^4–5 Jan · /)).toBeTruthy();
    expect(days(4).getAllByRole('listitem')).toHaveLength(2);
    expect(earlier()?.textContent).toBe('3 earlier weeks');
  });

  it('still folds the earlier weeks and fills today on its last day', () => {
    const { container } = show(cut, until, { until });
    expect(earlier()?.textContent).toBe('3 earlier weeks');
    expect(filled(container)).toEqual([row(/^Tuesday 5 January/)]);
  });

  it('folds and fills nothing from the day its follower takes over', () => {
    const { container } = show(cut, '2027-01-06', { until });
    expect(earlier()).toBeNull();
    expect(headings()).toHaveLength(4);
    expect(filled(container)).toEqual([]);
  });
});

describe('showing a week', () => {
  const originalScroll = Element.prototype.scrollIntoView;
  const scroll = vi.fn();
  const reducedMotion = (reduced: boolean) =>
    vi
      .spyOn(window, 'matchMedia')
      .mockImplementation(
        (query) => ({ matches: query.includes('reduce') && reduced }) as MediaQueryList,
      );
  const showWeek = (index: number) => {
    const ref = createRef<WeeksHandle>();
    show(benchmark, '2027-01-12', { ref });
    act(() => ref.current?.show(index));
  };
  beforeEach(() => {
    scroll.mockReset();
    Element.prototype.scrollIntoView = scroll;
  });
  afterEach(() => {
    Element.prototype.scrollIntoView = originalScroll;
    vi.restoreAllMocks();
  });

  it.each([
    ['smoothly', false, 'smooth'],
    ['at once with Reduced Motion', true, 'auto'],
  ])('scrolls to it %s', (_case, reduced, behavior) => {
    reducedMotion(reduced);
    showWeek(9);
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior, block: 'start' });
    expect((scroll.mock.contexts[0] as Element).textContent).toBe('Week 9');
    expect(headings()).toEqual(['Week 8', 'Week 9']);
  });

  it('opens the earlier weeks for one of them', () => {
    reducedMotion(false);
    showWeek(3);
    expect(earlier()?.getAttribute('aria-expanded')).toBe('true');
    const target = scroll.mock.contexts[0] as Element;
    expect(target.textContent).toBe('Week 3');
    expect(target.isConnected).toBe(true);
  });
});

describe('dragging a session', () => {
  // Week 3: Mon long, Tue easy, Wed upper, Thu tempo + lower, Sat easy
  const TODAY = '2026-12-08';
  const ROW_PX = 50;

  const showDraggable = (
    plan: Plan = benchmark,
    {
      today = TODAY,
      pendingIds = [],
      ...options
    }: Options & { today?: IsoDate; pendingIds?: readonly string[] } = {},
  ) => {
    const { propose, proposed } = proposing(plan, today);
    const result = render(
      <PlanWeeks
        plan={plan}
        ctx={{ plan, today, pendingIds }}
        activities={[]}
        href={(id) => `#/workout/${id}`}
        drag={{ plan, propose }}
        {...(options.until !== undefined && { until: options.until })}
      />,
    );
    return { ...result, proposed };
  };
  // Of every week on the page
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-day]')];
  const inWeek3 = (day: string | undefined) =>
    day !== undefined && day >= '2026-12-07' && day <= '2026-12-13';
  const rowOn = (date: IsoDate) => {
    const found = rows().find((r) => r.dataset['day'] === date);
    if (!found) throw new Error(`no row on ${date}`);
    return found;
  };
  const y = (date: IsoDate) => 200 + rows().indexOf(rowOn(date)) * ROW_PX + ROW_PX / 2;
  // jsdom has no layout
  const layOut = () => {
    const box = (top: number, bottom: number) => ({ left: 0, right: 300, top, bottom }) as DOMRect;
    rows().forEach((r, i) => {
      r.getBoundingClientRect = () => box(200 + i * ROW_PX, 200 + (i + 1) * ROW_PX);
    });
    const weeks = document.querySelector('.plan-weeks') as HTMLElement;
    weeks.getBoundingClientRect = () => box(200, 200 + rows().length * ROW_PX);
  };
  const dragOver = (from: IsoDate, to: IsoDate) => {
    layOut();
    const link = within(rowOn(from)).getByRole('link');
    fireEvent.mouseDown(link, { clientX: 100, clientY: y(from) });
    fireEvent.mouseMove(window, { clientX: 100, clientY: y(to) });
  };
  const drop = (on: IsoDate) => fireEvent.mouseUp(window, { clientX: 100, clientY: y(on) });
  const marked = (mark: string) =>
    rows()
      .filter((r) => r.dataset['drop'] === mark)
      .map((r) => r.dataset['day']);

  it('proposes the move of a run onto the strength day it joins', () => {
    const { proposed } = showDraggable();
    dragOver('2026-12-08', '2026-12-09');
    expect(marked('over')).toEqual(['2026-12-09']);
    drop('2026-12-09');
    const [proposal, label] = proposed.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Move Easy run to Wednesday');
    expect(proposal.diff.days.map((d) => d.after.map((s) => s.kind))).toEqual([
      [],
      ['run', 'strength'],
    ]);
    expect(marked('over')).toEqual([]);
  });

  it('dims the days that cannot take the session, and a drop there does nothing', () => {
    const { proposed } = showDraggable(benchmark, { until: '2026-12-12' });
    dragOver('2026-12-08', '2026-12-07');
    expect(marked('off').filter(inWeek3)).toEqual(['2026-12-07']);
    expect(marked('over')).toEqual([]);
    drop('2026-12-07');
    expect(proposed).not.toHaveBeenCalled();
    expect(marked('off')).toEqual([]);
  });

  it('drops Monday’s run on the Sunday before', () => {
    const { proposed } = showDraggable(benchmark, { today: '2026-12-04' });
    dragOver('2026-12-07', '2026-12-06');
    expect(marked('over')).toEqual(['2026-12-06']);
    drop('2026-12-06');
    const [proposal, label] = proposed.mock.calls[0] as [Proposal, string];
    expect(label).toBe('Move Long run to Sun 6 Dec');
    expect(proposal.diff.days.map((d) => d.date)).toEqual(['2026-12-06', '2026-12-07']);
    expect(proposal.weekChanges?.map((w) => w.index)).toEqual([2, 3]);
  });

  it('proposes the operation the menu proposes', () => {
    const propose = vi.fn();
    render(
      <PlanWeeks
        plan={benchmark}
        ctx={{ plan: benchmark, today: '2026-12-04', pendingIds: [] }}
        activities={[]}
        href={(id) => `#/workout/${id}`}
        drag={{ plan: benchmark, propose }}
      />,
    );
    dragOver('2026-12-07', '2026-12-06');
    drop('2026-12-06');
    expect(propose).toHaveBeenCalledExactlyOnceWith({
      op: 'moveSession',
      args: { sessionId: '2026-12-07-run-1', toDate: '2026-12-06' },
    });
  });

  it('dims the days out of range in every unfolded week', () => {
    showDraggable(benchmark, { today: '2026-12-04' });
    dragOver('2026-12-07', '2026-12-06');
    const off = [...new Set(marked('off'))];
    // Week 2 before today, then the weeks from 5 on
    expect(off.slice(0, 5)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-21',
    ]);
    expect(off.at(-1)).toBe('2027-01-24');
    expect(off).toHaveLength(4 + 5 * 7);
    drop('2026-12-07');
    expect(marked('off')).toEqual([]);
  });

  it('a session put back on its own day stays', () => {
    const { proposed } = showDraggable();
    dragOver('2026-12-08', '2026-12-09');
    fireEvent.mouseMove(window, { clientX: 100, clientY: y('2026-12-08') });
    drop('2026-12-08');
    expect(proposed).not.toHaveBeenCalled();
  });

  it('a treadmill run waiting for its speeds stays on its day', () => {
    const { proposed } = showDraggable(benchmark, { pendingIds: ['2026-12-08-run-1'] });
    expect(document.querySelector('[data-drag-id="2026-12-08-run-1"]')).toBeNull();
    dragOver('2026-12-12', '2026-12-08');
    expect(marked('off')).toContain('2026-12-08');
    drop('2026-12-08');
    expect(proposed).not.toHaveBeenCalled();
  });

  it('done, past and race sessions and rest days cannot be dragged', () => {
    showDraggable(log(benchmark, '2026-12-08'));
    const draggable = (r: HTMLElement) => r.dataset['dragId'] !== undefined;
    expect(
      rows()
        .filter(draggable)
        .map((r) => r.dataset['day'])
        .filter(inWeek3),
    ).toEqual(['2026-12-09', '2026-12-10', '2026-12-10', '2026-12-12']);
    expect(document.querySelector('[data-drag-id*="race"]')).toBeNull();
  });

  it('says in the week why a move is refused', () => {
    render(
      <PlanWeeks
        plan={benchmark}
        ctx={{ plan: benchmark, today: TODAY, pendingIds: [] }}
        activities={[]}
        href={(id) => `#/workout/${id}`}
        drag={{
          plan: benchmark,
          propose: () => {
            throw new InvalidRequestError('toDate', 'other week', { code: 'move-other-week' });
          },
        }}
      />,
    );
    dragOver('2026-12-08', '2026-12-09');
    drop('2026-12-09');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(
      'A session can only move to its own week, the week before or the week after.',
    );
    // In the week that holds the session
    expect(alert.parentElement?.contains(rowOn('2026-12-08'))).toBe(true);
  });

  it('a plan that is only read has nothing to drag', () => {
    show(benchmark, TODAY, { readOnly: true });
    expect(document.querySelector('[data-drag-id]')).toBeNull();
  });
});

describe('PlanWeeks with start times', () => {
  const run = sessionOn(benchmark, '2026-11-26');
  const strength = sessionOn(benchmark, '2026-11-26', 'strength');
  const startTimes = { [run.id]: '18:00', [strength.id]: '19:30' };

  it('shows the time on its own line under the name, and reads it out', () => {
    show(benchmark, FIRST_DAY, { startTimes });
    const timed = row(/^Thursday 26 November, .*, 18:00, planned$/);
    expect(within(timed).getByText('18:00').className).toBe('plan-day-note');
    expect(within(row(/19:30, planned$/)).getByText('19:30')).toBeTruthy();
  });

  it('shows no time for a run that is logged', () => {
    show(log(benchmark, '2026-11-26', 'skipped'), '2026-11-26', { startTimes });
    expect(screen.queryByText(/18:00/)).toBeNull();
    expect(screen.queryByRole('link', { name: /18:00/ })).toBeNull();
  });

  it('shows no time for a run that waits for its treadmill speeds', () => {
    show(benchmark, '2026-11-26', { startTimes, pendingIds: [run.id] });
    expect(row(/^Thursday 26 November, .*, recorded$/).textContent).not.toContain('18:00');
    expect(screen.queryByRole('link', { name: /18:00/ })).toBeNull();
  });

  it('shows no time for a planned activity that is done, and keeps its check', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'hike', minutes: 180 },
      FIRST_DAY,
    );
    const hike = sessionOn(plan, '2026-11-27', 'activity');
    const done: ActivityRecord = {
      id: 'a1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-11-27T07:00:00.000Z',
      end: '2026-11-27T08:00:00.000Z',
      date: '2026-11-27',
      type: 'hike',
      durationS: 3600,
    };
    show(plan, '2026-11-27', { startTimes: { [hike.id]: '20:00' }, activities: [done] });
    const line = row(/^Friday 27 November, Hike, Done/);
    expect(line.getAttribute('aria-label')).not.toContain('20:00');
    expect(line.textContent).not.toContain('20:00');
    expect(line.querySelector('.plan-day-mark')?.innerHTML).toBe(
      render(<Icon name="check" size={18} />).container.innerHTML,
    );
  });

  it('keeps the time of a missed run', () => {
    show(benchmark, '2026-11-27', { startTimes });
    expect(row(/^Thursday 26 November, .*, 18:00, missed$/)).toBeTruthy();
  });
});
