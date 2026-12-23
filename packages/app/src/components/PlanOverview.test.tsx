import { textFor } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, logSession } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import { vi } from 'vitest';
import { raceSession } from '../lib/dates';
import { renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { PlanOverview } from './PlanOverview';

const text = textFor('en');

const { benchmark, beginner5k, marathon315, runWalkFirstTimer, baseOpenEnded } = fixturePlans;
const TODAY = '2026-12-11';

const overview = (plan: Plan, more: Partial<Parameters<typeof PlanOverview>[0]> = {}) => (
  <PlanOverview plan={plan} shown={plan} current={undefined} onWeek={vi.fn()} {...more} />
);

const figure = (label: string) => screen.getByText(label).parentElement?.textContent;
const weeks = () => screen.getByRole('group', { name: 'Weeks' });
const weekButtons = () => within(weeks()).getAllByRole('button');

function withGoal(plan: Plan, goalTimeS: number): Plan {
  const { request } = plan;
  if (request.kind !== 'race') throw new Error('expected a race plan');
  return generatePlan({ ...request, race: { ...request.race, goalTimeS } });
}

function raceOf(plan: Plan) {
  const race = raceSession(plan);
  if (!race?.forecast) throw new Error('expected a race with a forecast');
  return { ...race, forecast: race.forecast };
}

function withoutForecast(plan: Plan): Plan {
  return {
    ...plan,
    weeks: plan.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => {
        if (s.kind !== 'race') return s;
        return Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'forecast')) as typeof s;
      }),
    })),
  };
}

describe('PlanOverview', () => {
  it('shows the countdown, the estimated finish and the goal', () => {
    const plan = withGoal(benchmark, 3000);
    const { forecast } = raceOf(plan);
    render(overview(plan, { today: TODAY }));
    expect(figure('Race in')).toBe('Race in 6 weeks 2 days');
    expect(figure('Estimated finish')).toContain(
      text.format.raceRange(forecast.fastS, forecast.slowS),
    );
    expect(figure('Your goal')).toContain('50:00');
  });

  it('shows no goal without one, and no other target', () => {
    render(overview(benchmark, { today: TODAY }));
    expect(screen.getByText('Estimated finish')).toBeTruthy();
    expect(screen.queryByText('Your goal')).toBeNull();
    expect(screen.queryByText('Target')).toBeNull();
  });

  it('shows no estimated finish without a forecast', () => {
    render(overview(withoutForecast(benchmark), { today: TODAY }));
    expect(screen.queryByText('Estimated finish')).toBeNull();
    expect(screen.getByText('Race in')).toBeTruthy();
    expect(screen.getByText('Fitness today')).toBeTruthy();
  });

  it('opens the pace check from the fitness row', () => {
    render(overview(benchmark, { today: TODAY, fitnessHref: '#/insights' }));
    const link = screen.getByRole('link', { name: /^Fitness today/ });
    expect(link.getAttribute('href')).toBe('#/insights');
    expect(link.textContent).toContain(text.format.raceTime(raceOf(benchmark).targetTimeS));
    expect(link.textContent).toContain('from the 10K time you entered, 15 Nov');
  });

  it.each([
    ['a plan without a race', runWalkFirstTimer, { today: TODAY }],
    ['a read-only race plan', benchmark, {}],
  ])('%s shows only the chart', (_case, plan, more) => {
    const { container } = render(overview(plan, more));
    expect(weekButtons()).toHaveLength(plan.weeks.length);
    expect(container.querySelector('.figures')).toBeNull();
    expect(screen.queryByText('Fitness today')).toBeNull();
  });

  it('each week is a button that jumps to it', () => {
    const onWeek = vi.fn();
    render(overview(benchmark, { current: 3, onWeek }));
    expect(weekButtons().map((b) => b.getAttribute('aria-label'))).toEqual(
      benchmark.weeks.map(
        (w) => `Week ${w.index}, ${text.format.distance(w.plannedDistanceM ?? NaN, 'km')}`,
      ),
    );
    const week3 = screen.getByRole('button', { name: /^Week 3,/ });
    expect(weekButtons().filter((b) => b.getAttribute('aria-current') === 'true')).toEqual([week3]);
    fireEvent.click(week3);
    expect(onWeek).toHaveBeenCalledExactlyOnceWith(3);
  });

  it('only names the weeks when they open nothing', () => {
    render(<PlanOverview plan={benchmark} shown={benchmark} current={undefined} />);
    expect(within(weeks()).queryByRole('button')).toBeNull();
    const names = within(weeks())
      .getAllByRole('img')
      .map((w) => w.getAttribute('aria-label'));
    expect(names).toEqual([
      ...benchmark.weeks.map(
        (w) => `Week ${w.index}, ${text.format.distance(w.plannedDistanceM ?? NaN, 'km')}`,
      ),
      'Race',
    ]);
  });

  it('names the weeks by duration when one has no distance', () => {
    render(overview(runWalkFirstTimer));
    expect(weekButtons().map((b) => b.getAttribute('aria-label'))).toEqual(
      runWalkFirstTimer.weeks.map(
        (w) => `Week ${w.index}, ${text.format.duration(w.plannedDurationS)}`,
      ),
    );
  });

  it('names the weeks in miles', () => {
    renderInMiles(overview(benchmark));
    expect(weekButtons().every((b) => / mi$/.test(b.getAttribute('aria-label') ?? ''))).toBe(true);
  });

  it('draws the bars by volume, the largest 96 high and none under 8', () => {
    const [first, second, third, ...rest] = benchmark.weeks;
    if (!first || !second || !third) throw new Error('expected weeks');
    const plan: Plan = {
      ...benchmark,
      weeks: [
        { ...first, plannedDistanceM: 40_000 },
        { ...second, plannedDistanceM: 20_000 },
        { ...third, plannedDistanceM: 0 },
        ...rest.map((w) => ({ ...w, plannedDistanceM: 10_000 })),
      ],
    };
    const { container } = render(overview(plan));
    const heights = [...container.querySelectorAll<HTMLElement>('.chart-bar')].map(
      (b) => b.style.height,
    );
    expect(heights.slice(0, 4)).toEqual(['96px', '48px', '8px', '24px']);
  });

  it('draws a plan without any volume', () => {
    const plan: Plan = {
      ...baseOpenEnded,
      weeks: baseOpenEnded.weeks
        .slice(0, 1)
        .map((w) => ({ ...w, sessions: [], plannedDistanceM: 0, plannedDurationS: 0 })),
    };
    const { container } = render(overview(plan));
    expect(container.querySelector<HTMLElement>('.chart-bar')?.style.height).toBe('8px');
  });

  it('fills a week by the share of its runs done', () => {
    const runs = benchmark.weeks[0]?.sessions.filter((s) => s.kind === 'run') ?? [];
    expect(runs).toHaveLength(4);
    const logged = runs
      .slice(0, 2)
      .reduce(
        (plan, s) =>
          logSession(plan, { sessionId: s.id, date: s.date, status: 'done' }, '2026-11-29'),
        benchmark,
      );
    const { container } = render(overview(logged));
    const done = [...container.querySelectorAll<HTMLElement>('.chart-done')];
    expect(done.map((d) => d.style.height)).toEqual(['50%']);
    expect(weekButtons()[0]?.contains(done[0] ?? null)).toBe(true);
  });

  it('names the phases under their weeks', () => {
    const { container } = render(overview(marathon315));
    const names = [...container.querySelectorAll<HTMLElement>('.chart-phase')];
    expect(names).toHaveLength(marathon315.phases.length);
    for (const name of ['Base', 'Build', 'Taper'])
      expect(within(weeks()).getByText(name)).toBeTruthy();
    const [first] = marathon315.phases;
    expect(names[0]?.style.gridColumn).toBe(`1 / ${(first?.endWeek ?? NaN) + 1}`);
  });

  it('starts the phases at their week when the plan has a week 0', () => {
    const plan = generatePlan({ ...marathon315.request, startDate: '2026-12-09' });
    expect(plan.weeks[0]?.index).toBe(0);
    const { container } = render(overview(plan));
    const columns = [...container.querySelectorAll<HTMLElement>('.chart-phase')].map(
      (p) => p.style.gridColumn,
    );
    expect(columns[0]).toMatch(/^2 \/ /);
    expect(columns.at(-1)).toMatch(new RegExp(` / ${plan.weeks.length + 1}$`));
  });

  it('shortens a phase name that does not fit, with the full name for a screen reader', () => {
    const { container } = render(overview(beginner5k));
    const taper = [...container.querySelectorAll('.chart-phase')].at(-1);
    expect(taper?.querySelector('[aria-hidden]')?.textContent).toBe('T');
    expect(taper?.querySelector('.visually-hidden')?.textContent).toMatch(/^Taper, week \d+$/);
  });

  it('draws the flag only for a race plan', () => {
    const { unmount } = render(overview(benchmark));
    expect(within(weeks()).getByRole('img', { name: 'Race' })).toBeTruthy();
    unmount();
    render(overview(runWalkFirstTimer));
    expect(within(weeks()).queryByRole('img')).toBeNull();
  });

  // Only the number of weeks and their volumes matter here
  const ofLength = (count: number): Plan => ({
    ...baseOpenEnded,
    phases: [{ name: 'base', startWeek: 1, endWeek: count }],
    weeks: Array.from({ length: count }, (_, i) => ({
      ...(baseOpenEnded.weeks[0] as Plan['weeks'][number]),
      index: i + 1,
    })),
  });
  const numbers = (count: number, current?: number) => {
    const { container, unmount } = render(overview(ofLength(count), { current }));
    const shown = [...container.querySelectorAll('.chart-number')]
      .map((n) => n.textContent)
      .filter(Boolean)
      .map(Number);
    unmount();
    return shown;
  };

  it('numbers every week, every second from 17 weeks and every third from 25', () => {
    expect(numbers(16)).toHaveLength(16);
    expect(numbers(17)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17]);
    expect(numbers(25)).toEqual([1, 4, 7, 10, 13, 16, 19, 22, 25]);
  });

  it('always numbers the current week, and then none too close to it', () => {
    expect(numbers(17, 4)).toEqual([1, 4, 7, 9, 11, 13, 15, 17]);
    expect(numbers(25, 12)).toEqual([1, 4, 7, 12, 16, 19, 22, 25]);
    expect(numbers(16, 4)).toHaveLength(16);
  });
});
