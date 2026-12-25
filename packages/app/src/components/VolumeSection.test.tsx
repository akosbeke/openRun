import { render, screen, fireEvent, within } from '@testing-library/react';
import { shiftPeriod } from '@plansays/engine';
import type { VolumeRun } from '@plansays/engine';
import { expectNoKm, renderInMiles } from '../test/miles';
import { VolumeSection } from './VolumeSection';
import type { ProgressView } from './VolumeSection';

const today = '2026-12-15';

const runs: VolumeRun[] = [
  { date: '2026-12-02', distanceM: 10000, movingS: 3600 },
  { date: '2026-12-04', distanceM: 8200, movingS: 3000 },
  { date: '2026-12-07', distanceM: 10000, movingS: 3600 },
  { date: '2026-12-09', distanceM: 8000, movingS: 2900 },
  { date: '2026-12-10', distanceM: 8300, movingS: 3000 },
  { date: '2026-12-13', distanceM: 8000, movingS: 3220 },
];

// One run a year, the last in 2026
const yearlyRuns = (count: number): VolumeRun[] =>
  Array.from({ length: count }, (_, i) => ({
    date: `${2027 - count + i}-06-01`,
    distanceM: 10000,
    movingS: 3000,
  }));

function setup(view: ProgressView, list: readonly VolumeRun[] = runs) {
  const onView = vi.fn();
  const utils = render(<VolumeSection runs={list} view={view} today={today} onView={onView} />);
  return { onView, ...utils };
}

const stat = (label: string) => screen.getByText(label).parentElement?.textContent;

describe('VolumeSection', () => {
  it('starts on the month', () => {
    setup({ period: 'month', anchor: today });
    expect(screen.getByRole('button', { name: 'Month' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(stat('Distance')).toContain('52.5 km');
    expect(stat('Time')).toContain('5:22 h');
    expect(stat('Runs')).toContain('6');
  });

  it('switches period keeping the anchor', () => {
    const { onView } = setup({ period: 'month', anchor: today });
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    expect(onView).toHaveBeenCalledWith({ period: 'week', anchor: today });
  });

  it('steps back and forward', () => {
    const view: ProgressView = { period: 'month', anchor: '2026-11-10' };
    const { onView } = setup(view, [{ date: '2026-09-01', distanceM: 5000, movingS: 1500 }]);
    fireEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    expect(onView).toHaveBeenLastCalledWith({
      period: 'month',
      anchor: shiftPeriod('month', view.anchor, -1),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
    expect(onView).toHaveBeenLastCalledWith({
      period: 'month',
      anchor: shiftPeriod('month', view.anchor, 1),
    });
  });

  it('turns Next off in the period containing today and Previous in the first run period', () => {
    const { onView } = setup({ period: 'month', anchor: today });
    for (const name of ['Next period', 'Previous period']) {
      const button = screen.getByRole<HTMLButtonElement>('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      // A disabled button would lose the focus of the press that brought the runner to the end
      expect(button.disabled).toBe(false);
      fireEvent.click(button);
    }
    expect(onView).not.toHaveBeenCalled();
  });

  it('turns Previous off without runs', () => {
    setup({ period: 'month', anchor: '2026-11-10' }, []);
    expect(
      screen.getByRole('button', { name: 'Previous period' }).getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('hides the stepper buttons in All', () => {
    setup({ period: 'all', anchor: today });
    expect(screen.queryByRole('button', { name: 'Previous period' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next period' })).toBeNull();
  });

  it('draws a stub for a bucket without distance', () => {
    const { container } = setup({ period: 'month', anchor: today });
    const bars = (selector: string) =>
      [...container.querySelectorAll<HTMLElement>(selector)].map((el) => el.dataset.bar);
    expect(bars('.volume-bar')).toEqual(['2026-12-01', '2026-12-07']);
    expect(bars('.volume-stub')).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
  });

  it('shows the distance over each bar up to seven bars', () => {
    const { container } = setup({ period: 'month', anchor: today });
    expect([...container.querySelectorAll('.volume-value')].map((el) => el.textContent)).toEqual([
      '18.2',
      '34.3',
    ]);
  });

  it.each([
    { bars: 7, numbers: 7 },
    { bars: 8, numbers: 0 },
  ])('shows $numbers numbers over $bars bars', ({ bars, numbers }) => {
    const { container } = setup({ period: 'all', anchor: today }, yearlyRuns(bars));
    expect(container.querySelectorAll('.volume-bar')).toHaveLength(bars);
    expect(container.querySelectorAll('.volume-value')).toHaveLength(numbers);
  });

  it('labels every second bar from 17', () => {
    const labels = (count: number) => {
      const { container, unmount } = setup({ period: 'all', anchor: today }, yearlyRuns(count));
      const text = [...container.querySelectorAll('.volume-label')].map((el) => el.textContent);
      unmount();
      return text;
    };
    expect(labels(16).filter(Boolean)).toHaveLength(16);
    const seventeen = labels(17);
    expect(seventeen).toHaveLength(17);
    expect(seventeen.filter(Boolean)).toHaveLength(9);
    expect(seventeen.at(-1)).toBe('26');
  });

  it('shows zeros and only stubs for a month without runs', () => {
    const { container } = setup({ period: 'month', anchor: '2026-11-10' });
    expect(stat('Distance')).toContain('0.0 km');
    expect(stat('Time')).toContain('0:00 h');
    expect(stat('Runs')).toBe('Runs 0');
    expect(container.querySelectorAll('.volume-bar')).toHaveLength(0);
    expect(container.querySelectorAll('.volume-stub').length).toBeGreaterThan(0);
  });

  it('steps on from a month without runs, and shows no NaN there', () => {
    const anchor = '2026-11-10';
    const { container, onView } = setup({ period: 'month', anchor }, [
      { date: '2026-10-01', distanceM: 5000, movingS: 1500 },
    ]);
    expect(stat('Runs')).toBe('Runs 0');
    expect(container.innerHTML).not.toContain('NaN');
    fireEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    expect(onView).toHaveBeenLastCalledWith({
      period: 'month',
      anchor: shiftPeriod('month', anchor, -1),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
    expect(onView).toHaveBeenLastCalledWith({
      period: 'month',
      anchor: shiftPeriod('month', anchor, 1),
    });
  });

  it('shows All with its title and no stepper', () => {
    setup({ period: 'all', anchor: today });
    expect(screen.getByText('All time').getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByRole('button', { name: /period$/ })).toBeNull();
  });

  it('labels the chart', () => {
    setup({ period: 'month', anchor: today });
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Kilometres per week, December 2026: week of 1 Dec 18.2, week of 7 Dec 34.3',
    );
  });

  it('names the periods in full and announces the period title', () => {
    setup({ period: 'month', anchor: today });
    const group = within(screen.getByRole('group', { name: 'Period' }));
    expect(group.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Week',
      'Month',
      'Year',
      'All',
    ]);
    expect(screen.getByText('December 2026').getAttribute('aria-live')).toBe('polite');
  });

  it('shows distances in miles', () => {
    renderInMiles(
      <VolumeSection
        runs={runs}
        view={{ period: 'week', anchor: '2026-12-10' }}
        today={today}
        onView={vi.fn()}
      />,
    );
    expect(stat('Distance')).toContain('21.3 mi');
    expect(
      screen.getByRole('img', {
        name: 'Miles per day, 7–13 Dec: Monday 6.2, Wednesday 5, Thursday 5.2, Sunday 5',
      }),
    ).toBeTruthy();
    expect(screen.getByText('6.2')).toBeTruthy();
    expectNoKm();
  });
});
