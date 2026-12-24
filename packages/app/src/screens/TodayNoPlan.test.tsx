import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { summarize } from '@plansays/engine';
import type { ActivityRecord, IsoDate, RunRecord, RunSummary } from '@plansays/engine';
import runFixture from '../test/fixtures/run.json';
import { TodayNoPlan } from './TodayNoPlan';

const base = summarize(runFixture as RunRecord);
const runOn = (date: IsoDate): RunSummary => ({
  ...base,
  id: `run-${date}`,
  date,
  start: `${date}T07:00:00.000Z`,
  end: `${date}T07:40:00.000Z`,
});
const yoga = (date: IsoDate): ActivityRecord => ({
  id: `yoga-${date}`,
  source: { bundleId: 'com.apple.health.test' },
  start: `${date}T18:00:00.000Z`,
  end: `${date}T18:30:00.000Z`,
  date,
  type: 'yoga',
  durationS: 1800,
});

const show = (props: Partial<Parameters<typeof TodayNoPlan>[0]> = {}) =>
  render(
    <TodayNoPlan
      date="2026-12-21"
      today="2026-12-21"
      runs={[]}
      activities={[]}
      onStart={() => undefined}
      {...props}
    />,
  );

describe('TodayNoPlan', () => {
  it('leads with Start a plan', () => {
    const onStart = vi.fn();
    show({ onStart });
    const headings = screen.getAllByRole('heading');
    expect(headings[0]?.textContent).toBe('Today');
    expect(headings[1]?.textContent).toBe("What's next?");
    fireEvent.click(screen.getByRole('button', { name: 'Start a plan' }));
    expect(onStart).toHaveBeenCalledOnce();
  });

  it('says when the calendar is not updated', () => {
    show();
    expect(screen.queryByText(/calendar/)).toBeNull();
    cleanup();
    show({ calendarStopped: true });
    const row = screen.getByRole('link', { name: /^The calendar isn't being updated\./ });
    expect(row.getAttribute('href')).toBe('#/settings/calendar?date=2026-12-21');
  });

  it('cannot be dismissed', () => {
    show();
    expect(screen.queryByRole('button', { name: /dismiss|close/i })).toBeNull();
  });

  it('shows the runs and activities of today under Done today', () => {
    show({
      runs: [runOn('2026-12-21'), runOn('2026-12-20')],
      activities: [yoga('2026-12-21'), yoga('2026-12-20')],
    });
    const group = screen.getByRole('region', { name: 'Done today' });
    expect(within(group).getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows the runs of today whatever day is in the hash', () => {
    show({ date: '2026-12-20', runs: [runOn('2026-12-21')] });
    expect(
      within(screen.getByRole('region', { name: 'Done today' })).getAllByRole('listitem'),
    ).toHaveLength(1);
  });

  it('has no Done today group without a run or activity today', () => {
    show({ runs: [runOn('2026-12-20')], activities: [yoga('2026-12-20')] });
    expect(screen.queryByText('Done today')).toBeNull();
  });

  it('says when runs or activities could not be imported, above the card', () => {
    const at = '2026-12-21T13:02:00Z';
    const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    show({ importFailedAt: at });
    const failed = screen.getByRole('status');
    expect(failed.textContent).toBe(`Your runs couldn't be imported. The last try was at ${time}.`);
    const card = screen.getByRole('heading', { name: "What's next?" });
    expect(failed.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    show({ importFailedAt: at, importFailedActivitiesOnly: true });
    expect(screen.getByRole('status').textContent).toBe(
      `Your activities couldn't be imported. The last try was at ${time}.`,
    );
  });

  it('has a Settings button', () => {
    show();
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toMatch(
      /^#\/settings/,
    );
  });
});
