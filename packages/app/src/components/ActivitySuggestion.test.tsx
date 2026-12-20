import { fireEvent, render, screen } from '@testing-library/react';
import { activitySuggestion, easeForActivity, shortenForActivity } from '@openrun/engine';
import type { ActivityRecord, IsoDate, Plan } from '@openrun/engine';
import { vi } from 'vitest';
import { proposing } from '../test/propose';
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
  const { propose, proposed } = proposing(plan, today, pendingIds);
  const onDismiss = vi.fn();
  const view = render(
    <ActivitySuggestion
      plan={plan}
      activities={activities}
      hr={HR}
      today={today}
      pendingIds={pendingIds}
      propose={propose}
      onDismiss={onDismiss}
    />,
  );
  return { propose: proposed, onDismiss, ...view };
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

  it('Shorten it proposes the shortened run, and the proposal dismisses the card', () => {
    const s = activitySuggestion(benchmark, [hike(SUN)], HR, MON);
    if (!s) throw new Error('expected a suggestion');
    const { propose } = show([hike(SUN)]);
    fireEvent.click(screen.getByRole('button', { name: 'Shorten it' }));
    expect(propose).toHaveBeenCalledWith(
      shortenForActivity(benchmark, s, MON),
      'Shorten after your hike',
    );
    expect(propose.mock.calls[0]?.[0].proposed.activityDismissed).toEqual({
      plannedId: s.sessionId,
    });
  });

  it('Make it easy proposes the eased run, and the proposal dismisses the card', () => {
    const wed = '2026-12-09';
    const s = activitySuggestion(benchmark, [hike(wed)], HR, wed);
    if (!s) throw new Error('expected a suggestion');
    const { propose } = show([hike(wed)], wed);
    fireEvent.click(screen.getByRole('button', { name: 'Make it easy' }));
    expect(propose).toHaveBeenCalledWith(
      easeForActivity(benchmark, s, wed),
      'Ease after your hike',
    );
    expect(propose.mock.calls[0]?.[0].proposed.activityDismissed).toEqual({
      plannedId: s.sessionId,
    });
  });

  it('hides Make it easy for a long run that is already easy', () => {
    show([hike(SUN)]);
    expect(screen.getByRole('button', { name: 'Shorten it' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Make it easy' })).toBeNull();
  });

  it('hides Shorten it when canShorten is false', () => {
    // The sharpener of 2027-01-19 is too short to shorten by a third
    const day = '2027-01-18';
    const s = activitySuggestion(benchmark, [hike(day)], HR, day);
    expect(s).toMatchObject({ run: 'quality', canShorten: false, canEase: true });
    show([hike(day)], day);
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
  });

  it('Not now dismisses the run and saves the plan', () => {
    const long = activitySuggestion(benchmark, [hike(SUN)], HR, MON)?.sessionId;
    if (!long) throw new Error('expected a suggestion');
    const { onDismiss } = show([hike(SUN)]);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onDismiss).toHaveBeenCalledWith({ kind: 'activity', sessionId: long });
  });
});
