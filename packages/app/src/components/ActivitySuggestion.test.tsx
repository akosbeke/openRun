import { fireEvent, render, screen } from '@testing-library/react';
import {
  activitySuggestion,
  dismissActivitySuggestion,
  easeSession,
  shortenForActivity,
  shortenLimits,
  shortenSession,
} from '@openrun/engine';
import type { ActivityRecord, IsoDate, Plan } from '@openrun/engine';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { ActivitySuggestion } from './ActivitySuggestion';

const benchmark = fixturePlans.benchmark;
// Week 3: long run Mon 7 December, easy run Tue 8, quality run Thu 10
const SUN = '2026-12-06';
const MON = '2026-12-07';
const HR = { maxHr: 190 };

const hike = (date: IsoDate, durationS = 3 * 3600): ActivityRecord => ({
  id: `a-${date}`,
  source: { bundleId: 'com.apple.health', app: 'Health' },
  start: `${date}T08:00:00Z`,
  end: `${date}T11:00:00Z`,
  date,
  type: 'hike',
  durationS,
});

const show = (
  activities: ActivityRecord[],
  today: IsoDate = MON,
  plan: Plan = benchmark,
  pendingIds: readonly string[] = [],
) => {
  const propose = vi.fn();
  const update = vi.fn();
  const view = render(
    <ActivitySuggestion
      plan={plan}
      activities={activities}
      hr={HR}
      today={today}
      pendingIds={pendingIds}
      propose={propose}
      update={update}
    />,
  );
  return { propose, update, ...view };
};

describe('ActivitySuggestion', () => {
  it('renders nothing without a big activity', () => {
    const { container } = show([hike(SUN, 20 * 60)]);
    expect(container.textContent).toBe('');
  });

  it.each([
    [1.5, '1 h 30 min', 'nearly as hard as'],
    [2, '2 h', 'about as hard as'],
    [3, '3 h', 'harder than'],
  ])('shows the comparison in words for a %s h hike', (hours, shown, words) => {
    show([hike(SUN, hours * 3600)]);
    expect(
      screen.getByText(`Your ${shown} hike yesterday was ${words} your long run today.`),
    ).toBeTruthy();
    expect(screen.getByText('Go easier on it?')).toBeTruthy();
  });

  it('says tomorrow for a run the day after the activity', () => {
    show([hike(SUN)], SUN);
    expect(
      screen.getByText('Your 3 h hike today was harder than your long run tomorrow.'),
    ).toBeTruthy();
  });

  it('calls a quality run a workout', () => {
    const wed = '2026-12-09';
    show([hike(wed)], wed);
    expect(
      screen.getByText('Your 3 h hike today was harder than your workout tomorrow.'),
    ).toBeTruthy();
  });

  it('Shorten it proposes the shortened run', () => {
    const s = activitySuggestion(benchmark, [hike(SUN)], HR, MON);
    if (!s) throw new Error('expected a suggestion');
    const { propose } = show([hike(SUN)]);
    fireEvent.click(screen.getByRole('button', { name: 'Shorten it' }));
    expect(propose).toHaveBeenCalledWith(
      shortenForActivity(benchmark, s, MON),
      'Shorten after your hike',
    );
  });

  it('Make it easy proposes the eased run', () => {
    const s = activitySuggestion(benchmark, [hike(SUN)], HR, MON);
    if (!s) throw new Error('expected a suggestion');
    const { propose } = show([hike(SUN)]);
    fireEvent.click(screen.getByRole('button', { name: 'Make it easy' }));
    expect(propose).toHaveBeenCalledWith(
      easeSession(benchmark, s.sessionId, MON),
      'Ease after your hike',
    );
  });

  it('hides Shorten it when canShorten is false', () => {
    const long = activitySuggestion(benchmark, [hike(SUN)], HR, MON)?.sessionId;
    if (!long) throw new Error('expected a suggestion');
    const limits = shortenLimits(benchmark, long, MON);
    if (!limits) throw new Error('expected the long run to be shortenable');
    const plan = shortenSession(benchmark, long, { seconds: limits.minS }, MON).proposed;
    const s = activitySuggestion(plan, [hike(SUN)], HR, MON);
    expect(s).toMatchObject({ sessionId: long, run: 'long', canShorten: false });
    show([hike(SUN)], MON, plan);
    expect(screen.queryByRole('button', { name: 'Shorten it' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Make it easy' })).toBeTruthy();
  });

  it('gives no card for a run waiting for treadmill speeds', () => {
    const long = activitySuggestion(benchmark, [hike(SUN)], HR, MON)?.sessionId;
    if (!long) throw new Error('expected a suggestion');
    const { container } = show([hike(SUN)], MON, benchmark, [long]);
    expect(container.textContent).toBe('');
  });

  it('calls an other activity an activity, not a workout', () => {
    const wed = '2026-12-09';
    show([{ ...hike(wed), type: 'other' }], wed);
    expect(
      screen.getByText(/^Your 3 h activity today was .* your workout tomorrow\.$/),
    ).toBeTruthy();
  });

  it('keeps HIIT in capitals', () => {
    show([{ ...hike(SUN), type: 'hiit' }]);
    expect(screen.getByText(/^Your 3 h HIIT session yesterday was /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Make it easy' })).toBeTruthy();
  });

  it('Not now dismisses and saves the plan', () => {
    const { update } = show([hike(SUN)]);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(update).toHaveBeenCalledWith(dismissActivitySuggestion(benchmark, `a-${SUN}`));
  });
});
