import type { ComponentProps } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, moveSession } from '@plansays/engine';
import type { IsoDate, Plan } from '@plansays/engine';
import { beforeEach, vi } from 'vitest';
import { moveDays } from '../components/MoveSheet';
import { openPlace } from '../lib/navigation';
import { toHash } from '../lib/route';
import { yogaOn } from '../test/activity';
import { layOutRows } from '../test/layOutRows';
import { fixturePlans } from '../test/plans';
import { AllWeeks } from './AllWeeks';

vi.mock('../components/MoveSheet', async (load) => {
  const actual = await load<typeof import('../components/MoveSheet')>();
  return { ...actual, moveDays: vi.fn(actual.moveDays) };
});

const { benchmark, baseOpenEnded } = fixturePlans;

const show = (plan: Plan, today: IsoDate, more: Partial<ComponentProps<typeof AllWeeks>> = {}) =>
  render(
    <AllWeeks
      activities={[]}
      plan={plan}
      date={today}
      today={today}
      pendingIds={[]}
      propose={vi.fn()}
      chain={{}}
      {...more}
    />,
  );
const weekTitles = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
const earlier = () => screen.queryByRole('button', { name: /earlier week/ });

// The opened weeks are kept in the history entry
beforeEach(() => void openPlace());

describe('AllWeeks', () => {
  it('says how to move a session, and goes back to Plan', () => {
    show(benchmark, '2026-11-26', { date: '2026-12-01' });
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.textContent).toBe('All weeks');
    expect(title.nextElementSibling?.textContent).toBe('Hold a session to move it');
    expect(screen.getByRole('link', { name: 'Back to Plan' }).getAttribute('href')).toBe(
      toHash({ name: 'plan' }, '2026-12-01'),
    );
  });

  it('has every week of every plan', () => {
    for (const plan of Object.values(fixturePlans)) {
      const { unmount } = show(plan, plan.weeks[0]?.startDate ?? '2026-12-14');
      expect(weekTitles()).toEqual(plan.weeks.map((w) => `Week ${w.index}`));
      unmount();
    }
  });

  it('folds by today, not by the date in the route, and links with that date', () => {
    show(benchmark, '2027-01-12', { date: '2026-12-01' });
    expect(weekTitles()).toEqual(['Week 8', 'Week 9']);
    const button = screen.getByRole('button', { name: '7 earlier weeks' });
    expect(screen.getByRole('link', { current: 'date' }).getAttribute('href')).toMatch(
      /^#\/workout\/2027-01-12-.*\?date=2026-12-01$/,
    );
    fireEvent.click(button);
    expect(weekTitles()).toHaveLength(9);
  });

  it('shows the start time and the activities of a day', () => {
    show(benchmark, '2026-11-23', {
      startTimes: { '2026-11-26-run-1': '18:00' },
      activities: [yogaOn('2026-11-27')],
    });
    expect(screen.getByRole('link', { name: /^Thursday 26 November, .*, 18:00, / })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /^Friday 27 November, .*, Yoga 30 min$/ }),
    ).toBeTruthy();
  });

  it('says a run is recorded while its treadmill speeds are missing, and a race done', () => {
    show(benchmark, '2027-01-13', {
      pendingIds: ['2027-01-11-run-1'],
      goalResult: { distanceM: 10_000, timeS: 2980, date: '2027-01-24' },
    });
    expect(screen.getByRole('link', { name: /^Monday 11 January, .*, recorded$/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Sunday 24 January, .*, done$/ })).toBeTruthy();
  });

  it('works out the days to drag to only for the weeks that are not folded', () => {
    vi.mocked(moveDays).mockClear();
    show(benchmark, '2027-01-12');
    const asked = vi.mocked(moveDays).mock.calls.map(([, { date }]) => date);
    expect(asked[0]).toBe('2027-01-11');
    fireEvent.click(screen.getByRole('button', { name: '7 earlier weeks' }));
    expect(vi.mocked(moveDays).mock.calls.at(-1)?.[1].date).toBe('2027-01-09');
  });

  describe('of an open-ended base whose follower takes over on a Wednesday', () => {
    const req = benchmark.request;
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const lined = generatePlan({
      ...req,
      startDate: '2027-01-06',
      race: { ...req.race, date: '2027-05-02' },
    });
    const chain = { next: { plan: lined, lined: true, id: 'n1' }, lined: lined.request };

    it('shows no day after the takeover', () => {
      show(baseOpenEnded, '2026-12-15', { chain });
      expect(weekTitles()).toHaveLength(4);
      const days = within(screen.getByRole('list', { name: 'Week 4 days' }));
      expect(days.getAllByRole('link').map((a) => a.getAttribute('aria-label'))).toEqual([
        expect.stringMatching(/^Monday 4 January, /),
        'Tuesday 5 January, rest',
      ]);
    });

    it('folds weeks until its last day, and none from the takeover', () => {
      const { unmount } = show(baseOpenEnded, '2027-01-05', { chain });
      expect(earlier()?.textContent).toBe('3 earlier weeks');
      unmount();
      show(baseOpenEnded, '2027-01-06', { chain });
      expect(earlier()).toBeNull();
    });
  });

  it('drags a session planned after the takeover to the days before it', async () => {
    const { proposed: base } = moveSession(baseOpenEnded, '2027-01-04-run-1', '2027-01-02');
    const { request } = fixturePlans.half205Hilly;
    const lined = generatePlan({ ...request, startDate: '2027-01-04' });
    const propose = vi.fn();
    show(base, '2027-01-01', {
      propose,
      chain: { next: { plan: lined, lined: true, id: 'n1' }, lined: lined.request },
    });
    const { rows, at } = layOutRows();
    expect(rows.at(-1)?.dataset['day']).toBe('2027-01-03');
    fireEvent.mouseDown(document.querySelector('[data-drag-id="2027-01-02-run-1"] a') as Element, {
      ...at('2027-01-02'),
    });
    fireEvent.mouseMove(window, at('2027-01-03'));
    expect(rows.filter((r) => r.dataset['drop'] !== 'off').map((r) => r.dataset['day'])).toEqual([
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
    fireEvent.mouseUp(window, at('2027-01-03'));
    expect(propose).toHaveBeenCalledExactlyOnceWith({
      op: 'moveSession',
      args: { sessionId: '2027-01-02-run-1', toDate: '2027-01-03' },
    });
    // A drop swallows the click that follows it, until the next task
    await new Promise((resolve) => setTimeout(resolve));
  });
});
