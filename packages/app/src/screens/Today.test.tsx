import { textFor } from '@plansays/text';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, logSession, summarize } from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RunRecord,
  RunSession,
  SessionLog,
  Session,
} from '@plansays/engine';
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import { raceSession, sessionsOn } from '../lib/dates';
import { toHash } from '../lib/route';
import type { WatchState } from '../lib/watch/sync';
import runFixture from '../test/fixtures/run.json';
import { fixturePlans, withActivity, withTreadmillLogs, withTuneUp } from '../test/plans';
import { Today } from './Today';

const text = textFor('en');

const tracks = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), remove: vi.fn() }));
vi.mock('../lib/storage', async (original) => ({
  ...(await original<typeof import('../lib/storage')>()),
  trackStore: () => tracks,
}));

const benchmark = fixturePlans.benchmark;
const record = runFixture as RunRecord;
// A run with lower body strength, 2026-11-26
const RUN_DAY = '2026-11-26';

const runOn = (date: IsoDate, plan: Plan = benchmark): RunSession => {
  const run = sessionsOn(plan, date).find((s) => s.kind === 'run');
  if (!run) throw new Error(`expected a run on ${date}`);
  return run;
};
const cruise = runOn(RUN_DAY);
const logged = (entry: Partial<SessionLog>): Plan =>
  logSession(benchmark, { sessionId: cruise.id, date: RUN_DAY, status: 'done', ...entry }, RUN_DAY);

type Props = ComponentProps<typeof Today>;

// Today as it opens on a day, which is also the real day unless `over` says otherwise
const view = (date: IsoDate, over: Partial<Props> = {}) => (
  <Today
    plan={benchmark}
    date={date}
    today={date}
    go={vi.fn()}
    runs={[]}
    activities={[]}
    hr={{ maxHr: 190 }}
    pendingIds={over.pendingTreadmill?.map((t) => t.sessionId) ?? []}
    pendingTreadmill={[]}
    indoor={[]}
    propose={vi.fn()}
    onDismiss={vi.fn()}
    onLog={vi.fn()}
    counted={[]}
    takenRunIds={new Set()}
    onLink={vi.fn()}
    watch={{ kind: 'idle' }}
    onTurnOn={vi.fn()}
    importSettled
    {...over}
  />
);

const show = (date: IsoDate, over: Partial<Props> = {}) => {
  const go = vi.fn();
  const onLog = vi.fn<(entry: SessionLog) => void>();
  render(view(date, { go, onLog, ...over }));
  const logged = () => {
    const [entry] = onLog.mock.calls[0] ?? [];
    if (!entry) throw new Error('expected a log');
    return entry;
  };
  return { go, onLog, logged };
};

const dayPanel = () => screen.getByRole('heading', { level: 2 });
const workout = (s: Session, date: IsoDate) => toHash({ name: 'workout', id: s.id }, date);
const isAfter = (a: Node, b: Node) =>
  Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('Today with a calendar that is not updated', () => {
  const NOT_UPDATED = /^The calendar isn't being updated\. Tap to see why\./;

  it.each([
    ['a run day', RUN_DAY],
    ['a day without a run', '2026-11-27'],
  ])('says so on %s and leads to the calendar’s page', (_, date) => {
    show(date, { calendarStopped: true });
    expect(screen.getByRole('link', { name: NOT_UPDATED }).getAttribute('href')).toBe(
      toHash({ name: 'settingsCalendar' }, date),
    );
  });

  it('says nothing while it is updated or off', () => {
    show(RUN_DAY);
    expect(screen.queryByText(NOT_UPDATED)).toBeNull();
  });
});

describe('Today header', () => {
  it('names the day, with the date under it', () => {
    show(RUN_DAY);
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.textContent).toBe('Today');
    expect(title.nextElementSibling?.textContent).toBe('Thursday 26 November');
    expect(screen.queryByRole('button', { name: 'Today' })).toBeNull();
  });

  it('offers the way back to today on another day', () => {
    const { go } = show('2026-11-28', { today: RUN_DAY });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Saturday');
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(go).toHaveBeenCalledWith({ name: 'today' }, RUN_DAY);
  });

  it.each(['2026-11-28', '2026-12-05'])(
    'moves focus to today in the week when the button leaves with %s',
    (other) => {
      function Opened() {
        const [date, setDate] = useState<IsoDate>(other);
        return view(date, { today: RUN_DAY, go: (_route, to) => setDate(to ?? RUN_DAY) });
      }
      render(<Opened />);
      const button = screen.getByRole('button', { name: 'Today' });
      button.focus();
      fireEvent.click(button);
      expect(screen.queryByRole('button', { name: 'Today' })).toBeNull();
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: /^Thursday 26 November/ }),
      );
    },
  );

  it('links to Settings with the date, and no longer to the plans', () => {
    show(RUN_DAY);
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      toHash({ name: 'settings' }, RUN_DAY),
    );
    expect(screen.queryByRole('link', { name: 'Plans' })).toBeNull();
  });

  it('has no controls to pick a date beside the week', () => {
    show(RUN_DAY);
    expect(screen.queryByLabelText('Date')).toBeNull();
    for (const name of ['Previous day', 'Next day', 'Plan start', 'Race day']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });
});

describe('Today', () => {
  it('goes to a day tapped in the week', () => {
    const { go } = show(RUN_DAY);
    const week = screen.getByRole('group', { name: 'Week' });
    fireEvent.click(within(week).getByRole('button', { name: /^Saturday 28 November/ }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-28');
  });

  it('marks the goal race with a saved result as done in the week', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    const day = () => screen.getByRole('button', { name: /^Sunday 24 January/ });
    const { rerender } = render(view(race.date));
    expect(day().getAttribute('aria-label')).not.toMatch(/, done$/);
    const goalResult = { distanceM: 10_000, timeS: 3000, date: race.date };
    rerender(view(race.date, { goalResult }));
    expect(day().getAttribute('aria-label')).toMatch(/, done$/);
  });

  it('Today shows the card only while a change waits for re-check', () => {
    const card = () => screen.queryByRole('region', { name: 'Check a change again' });
    const { rerender } = render(view(RUN_DAY));
    expect(card()).toBeNull();
    const onOpen = vi.fn();
    rerender(view(RUN_DAY, { recheck: { change: { op: 'logSession' }, behind: 1, onOpen } }));
    expect(card()).toBeTruthy();
    // Above the day
    expect(isAfter(dayPanel(), card() as Node)).toBe(true);
    fireEvent.click(within(card() as HTMLElement).getByRole('button'));
    expect(onOpen).toHaveBeenCalledOnce();
    rerender(view(RUN_DAY));
    expect(card()).toBeNull();
  });

  it('says when the date is outside the plan and jumps to its start', () => {
    const { go } = show('2026-11-01');
    expect(
      screen.getByText('This day is outside this plan (Mon 23 Nov 2026 – Sun 24 Jan 2027).'),
    ).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Go to plan start' }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-23');
  });

  it('names the days a lined-up plan takes over as outside this plan, in the week too', () => {
    const { request } = benchmark;
    if (request.kind !== 'race') throw new Error('benchmark is a race request');
    // A Wednesday
    const startDate = '2027-01-06';
    const next = generatePlan({
      ...request,
      startDate,
      race: { ...request.race, date: '2027-05-02' },
    });
    expect(next.weeks[0]?.sessions.some((s) => s.date <= '2027-01-10')).toBe(true);
    show('2027-01-05', { plan: fixturePlans.baseOpenEnded, next });
    const day = (name: RegExp) => screen.getByRole('button', { name });
    expect(day(/^Tuesday 5 January, rest$/)).toBeTruthy();
    for (const name of [/^Wednesday 6 January/, /^Sunday 10 January/]) {
      expect(day(name).getAttribute('aria-label')).toMatch(/, outside this plan$/);
      expect(day(name).querySelector('.week-bar, .week-rest')).toBeNull();
    }
  });

  it('shows the recorded run behind a done run', async () => {
    tracks.read.mockResolvedValue(JSON.stringify(record.track));
    const other = { ...summarize(record), id: 'other', movingS: 60 };
    show(RUN_DAY, {
      plan: logged({ runId: record.id, effort: 6 }),
      runs: [other, summarize(record)],
    });
    await act(async () => undefined);
    expect(dayPanel().textContent).toBe(`${text.runName(cruise.nameId)}\n5.00\u00a0km`);
    expect(screen.getByText('27:30')).toBeTruthy();
  });
});

// RUN_DAY with the run of the Saturday after it as its second run
function withTwoRuns(): { plan: Plan; second: RunSession } {
  const other = runOn('2026-11-28');
  const second: RunSession = { ...other, id: 'second', date: RUN_DAY };
  const weeks = benchmark.weeks.map((w) => ({
    ...w,
    sessions: w.sessions.flatMap((s) => (s === cruise ? [s, second] : s === other ? [] : [s])),
  }));
  return { plan: { ...benchmark, weeks }, second };
}

describe('Today rows under the panel', () => {
  const sheet = () => screen.getByRole('dialog', { name: 'Log run' });
  const pressed = (group: string, name: string) =>
    within(within(sheet()).getByRole('group', { name: group }))
      .getByRole('button', { name })
      .getAttribute('aria-pressed');

  it.each([
    ['today', RUN_DAY],
    ['missed', '2026-11-27'],
  ])('logs a run %s through the log sheet', (_state, today) => {
    const { logged } = show(RUN_DAY, { today });
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    expect(pressed('Where you ran', 'Outdoors')).toBe('true');
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(logged()).toMatchObject({ sessionId: cruise.id, status: 'done' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens the log on the treadmill when the runner chose it for the run', () => {
    show(RUN_DAY, { indoor: [cruise.id] });
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    expect(pressed('Where you ran', 'Treadmill')).toBe('true');
  });

  it('offers no log for a run to come or one already logged', () => {
    const { rerender } = render(view(RUN_DAY, { today: '2026-11-25' }));
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
    rerender(view(RUN_DAY, { plan: logged({ effort: 6 }) }));
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'How did it feel?' })).toBeNull();
    const skipped = logged({ status: 'skipped', skipReason: 'ill' });
    rerender(view(RUN_DAY, { plan: skipped }));
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'How did it feel?' })).toBeNull();
  });

  it('asks for the speeds of a recorded treadmill run and links the run on Save', () => {
    const { logged } = show(RUN_DAY, {
      today: '2026-11-27',
      runs: [{ ...summarize(record), id: 'w1' }],
      pendingTreadmill: [
        {
          planId: 'p1',
          plannedId: cruise.id,
          sessionId: cruise.id,
          date: RUN_DAY,
          workoutId: 'w1',
          effort: 8,
        },
      ],
    });
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    expect(pressed('Where you ran', 'Treadmill')).toBe('true');
    expect(pressed('Effort', '8')).toBe('true');
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(logged()).toMatchObject({
      sessionId: cruise.id,
      runId: 'w1',
      effort: 8,
      where: 'treadmill',
    });
  });

  it('logs the main run of a day with two, and leaves the other', () => {
    const { plan, second } = withTwoRuns();
    const { onLog, logged } = show(RUN_DAY, { plan });
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(onLog).toHaveBeenCalledOnce();
    expect(logged()).toMatchObject({ sessionId: cruise.id, status: 'done' });
    expect(logged().sessionId).not.toBe(second.id);
  });

  it('logs a waiting treadmill run without a link when its record is not stored', () => {
    const { logged } = show(RUN_DAY, {
      runs: [{ ...summarize(record), id: 'other' }],
      pendingTreadmill: [
        {
          planId: 'p1',
          plannedId: cruise.id,
          sessionId: cruise.id,
          date: RUN_DAY,
          workoutId: 'w1',
          effort: 8,
        },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(logged()).toMatchObject({ sessionId: cruise.id, status: 'done', where: 'treadmill' });
    expect(logged()).not.toHaveProperty('runId');
  });

  it('asks how a done run felt while its log has no effort, and keeps the linked run', () => {
    const shown = show(RUN_DAY, { plan: logged({ where: 'outdoors', runId: 'w1' }) });
    fireEvent.click(screen.getByRole('button', { name: 'How did it feel?' }));
    fireEvent.click(
      within(within(sheet()).getByRole('group', { name: 'Effort' })).getByRole('button', {
        name: '4',
      }),
    );
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(shown.logged()).toMatchObject({ sessionId: cruise.id, effort: 4, runId: 'w1' });
  });

  it('does not ask how a run felt before the day of its session', () => {
    show(RUN_DAY, { today: '2026-11-25', plan: logged({ where: 'outdoors', runId: 'w1' }) });
    expect(screen.queryByRole('button', { name: 'How did it feel?' })).toBeNull();
  });

  it('logs a run of a plan a follower cuts short', () => {
    const base = fixturePlans.baseOpenEnded;
    const req = benchmark.request;
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const next = generatePlan({
      ...req,
      startDate: '2027-01-06',
      race: { ...req.race, date: '2027-05-02' },
    });
    const run = base.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run');
    const { logged } = show(run.date, { plan: base, next });
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    fireEvent.click(within(sheet()).getByRole('button', { name: 'Save' }));
    expect(logged()).toMatchObject({ sessionId: run.id, date: run.date, status: 'done' });
  });

  it('closes the log sheet when the day changes', () => {
    const { rerender } = render(view(RUN_DAY));
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    rerender(view('2026-11-28', { today: '2026-11-28' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('links the strength of a run day to its page, under the run', () => {
    show(RUN_DAY);
    const strength = sessionsOn(benchmark, RUN_DAY).find((s) => s.kind === 'strength');
    if (strength?.kind !== 'strength') throw new Error('expected strength');
    const row = screen.getByRole('link', { name: /^Strength/ });
    expect(row.textContent).toContain(`Strength, ${strength.minutes}\u00a0min`);
    expect(row.textContent).toContain(`Lower body, ${strength.intensity}`);
    expect(row.getAttribute('href')).toBe(workout(strength, RUN_DAY));
    expect(isAfter(row, dayPanel())).toBe(true);
  });

  it('shows a strength-only day once, in the panel', () => {
    show('2026-11-25');
    const strength = sessionsOn(benchmark, '2026-11-25')[0];
    if (strength?.kind !== 'strength') throw new Error('expected strength');
    const links = screen.getAllByRole('link', { name: /strength/i });
    expect(links).toHaveLength(1);
    expect(links[0]?.textContent).toContain('Upper body');
    expect(links[0]?.textContent).toContain(`${strength.minutes}\u00a0min`);
  });

  it('shows a further run of the day as a row with a link', () => {
    const { plan, second } = withTwoRuns();
    show(RUN_DAY, { plan });
    expect(dayPanel().textContent).toContain(text.runName(cruise.nameId));
    const row = screen.getByRole('link', { name: /^Structured fartlek/ });
    expect(row.getAttribute('href')).toBe(workout(second, RUN_DAY));
  });
});

describe('Today watch row', () => {
  const DENIED = 'Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.';
  const denied: WatchState = { kind: 'denied' };

  it('comes with the strength row under the day’s activities', () => {
    show(RUN_DAY, {
      watch: denied,
      activities: [
        {
          id: 'hike-1',
          source: { bundleId: 'com.apple.health.test' },
          start: `${RUN_DAY}T08:00:00.000Z`,
          end: `${RUN_DAY}T11:00:00.000Z`,
          date: RUN_DAY,
          type: 'hike',
          durationS: 10800,
        },
      ],
    });
    const hike = screen.getByRole('region', { name: 'Activities' });
    expect(isAfter(screen.getByRole('link', { name: /^Strength/ }), hike)).toBe(true);
    expect(isAfter(screen.getByText(DENIED), hike)).toBe(true);
  });

  it('comes last under a run', () => {
    show(RUN_DAY, { watch: denied });
    expect(isAfter(screen.getByText(DENIED), screen.getByRole('link', { name: /^Strength/ }))).toBe(
      true,
    );
  });

  it('turns sync on', () => {
    const onTurnOn = vi.fn();
    show(RUN_DAY, { watch: { kind: 'off' }, onTurnOn });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(onTurnOn).toHaveBeenCalledOnce();
  });

  it('is absent while a recorded treadmill run waits for its speeds', () => {
    show(RUN_DAY, {
      watch: { kind: 'synced', result: { at: '2026-11-26T08:00:00Z', sessionIds: [] } },
      pendingTreadmill: [
        {
          planId: 'p1',
          plannedId: cruise.id,
          sessionId: cruise.id,
          date: RUN_DAY,
          workoutId: 'w1',
        },
      ],
    });
    expect(screen.getByRole('button', { name: 'Add your treadmill speeds' })).toBeTruthy();
    expect(screen.queryByText(/watch/i)).toBeNull();
  });

  it('is absent on the web, on a past run, on a logged run, a race and a tune-up', () => {
    const { rerender } = render(view(RUN_DAY));
    const expectNone = () => expect(screen.queryByText(/Watch/)).toBeNull();
    expectNone();
    rerender(view(RUN_DAY, { watch: denied, today: '2026-11-27' }));
    expectNone();
    rerender(view(RUN_DAY, { watch: denied, plan: logged({ where: 'outdoors' }) }));
    expectNone();
    rerender(view(raceSession(benchmark)?.date ?? '', { watch: denied }));
    expectNone();
    const tuned = withTuneUp(
      benchmark,
      { date: '2026-11-28', distanceM: 5000, name: 'Parkrun' },
      '2026-11-23',
    );
    rerender(view('2026-11-28', { watch: denied, plan: tuned }));
    expect(dayPanel().textContent).toContain('Parkrun');
    expectNone();
  });
});

describe('Today notices', () => {
  const at = '2026-12-13T13:02:00Z';
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  it('say activities when only they could not be imported', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    show(today, { plan, importFailedAt: at, importFailedActivitiesOnly: true });
    expect(screen.getByRole('status').textContent).toBe(
      `Your activities couldn't be imported. The last try was at ${time}.`,
    );
  });

  it('stand between the week and the day', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    show(today, { plan, importFailedAt: at });
    const week = screen.getByRole('group', { name: 'Week' });
    const failed = screen.getByRole('status');
    const pace = screen.getByRole('region', { name: 'Pace suggestion' });
    expect(failed.textContent).toBe(`Your runs couldn't be imported. The last try was at ${time}.`);
    expect(within(pace).getByText(/^Your last sessions look easier than planned\./)).toBeTruthy();
    expect(isAfter(failed, week)).toBe(true);
    expect(isAfter(pace, failed)).toBe(true);
    expect(isAfter(dayPanel(), pace)).toBe(true);
  });

  it('show no failed import and no pace suggestion without one', () => {
    show(RUN_DAY);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('Today after a tired or sore skip', () => {
  it('offers to ease off', () => {
    const run = sessionsOn(benchmark, '2026-12-10').find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run on 2026-12-10');
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: '2026-12-10', status: 'skipped', skipReason: 'tiredOrSore' },
      '2026-12-10',
    );
    show('2026-12-10', { plan });
    const card = screen.getByRole('region', { name: 'Skipped run' });
    expect(within(card).getByText('Ease off for a few days?')).toBeTruthy();
  });

  it('shows only the skip card when runs were missed too', () => {
    const run = sessionsOn(benchmark, '2026-12-12').find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run on 2026-12-12');
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: '2026-12-12', status: 'skipped', skipReason: 'ill' },
      '2026-12-13',
    );
    show('2026-12-13', { plan });
    expect(screen.getByText('Take a few days off?')).toBeTruthy();
    expect(screen.queryByText('Ease back in?')).toBeNull();
  });
});

describe('Today after missed runs', () => {
  it('I ran them opens the day of the first missed run', () => {
    const { go } = show('2026-12-02');
    const card = screen.getByRole('region', { name: 'Missed runs' });
    expect(within(card).getByText("You've missed 6 runs since Mon 23 Nov.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I ran them' }));
    expect(go).toHaveBeenCalledWith({ name: 'today' }, '2026-11-23');
  });

  it('waits for the launch Health import before offering to ease back in', () => {
    const { rerender } = render(view('2026-12-02', { importSettled: false }));
    expect(screen.queryByText('Ease back in?')).toBeNull();
    rerender(view('2026-12-02'));
    expect(screen.getByText('Ease back in?')).toBeTruthy();
  });
});

const hike: ActivityRecord = {
  id: 'hike',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-06T08:00:00Z',
  end: '2026-12-06T11:00:00Z',
  date: '2026-12-06',
  type: 'hike',
  durationS: 3 * 3600,
};

describe('Today activity card', () => {
  it('offers to ease the long run after a big hike, once the import has settled', () => {
    const { rerender } = render(view('2026-12-07', { activities: [hike], importSettled: false }));
    expect(screen.queryByRole('region', { name: 'Big activity' })).toBeNull();
    rerender(view('2026-12-07', { activities: [hike] }));
    expect(
      within(screen.getByRole('region', { name: 'Big activity' })).getByText(
        'Your 3 h hike yesterday was harder than your long run today.',
      ),
    ).toBeTruthy();
  });
});

describe('Today activity card heart rate', () => {
  // A gentle 3 h walk: big by its type, small by its heart rate
  const gentle: ActivityRecord = { ...hike, id: 'gentle', avgHr: 70 };

  it('measures the activity with the heart rate it is given', () => {
    const { rerender } = render(view('2026-12-07', { activities: [gentle], hr: {} }));
    expect(screen.getByRole('region', { name: 'Big activity' })).toBeTruthy();
    rerender(view('2026-12-07', { activities: [gentle], hr: { maxHr: 190 } }));
    expect(screen.queryByRole('region', { name: 'Big activity' })).toBeNull();
  });

  it('gives no card for a run waiting for treadmill speeds', () => {
    const long = runOn('2026-12-07');
    render(view('2026-12-07', { activities: [gentle], hr: {}, pendingIds: [long.id] }));
    expect(screen.queryByRole('region', { name: 'Big activity' })).toBeNull();
  });
});

describe('Today cards for the next goal and the race result', () => {
  const render2 = (extra: Partial<Props>) => render(view('2026-12-11', extra));

  it('offers to pick the next goal, or not now', () => {
    const goal = { onPick: vi.fn(), onDismiss: vi.fn() };
    render2({ goal });
    const card = screen.getByRole('region', { name: 'Pick your next goal' });
    fireEvent.click(within(card).getByRole('button', { name: 'Set up next plan' }));
    expect(goal.onPick).toHaveBeenCalledOnce();
    fireEvent.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(goal.onDismiss).toHaveBeenCalledOnce();
  });

  it('saves the race result at the race distance and date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00'));
    const onSave = vi.fn();
    render2({ raceResult: { distanceM: 10000, date: '2026-12-06', onSave } });
    const card = screen.getByRole('region', { name: 'Add your race result' });
    fireEvent.click(within(card).getByRole('button', { name: 'Add your race result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    expect((within(sheet).getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-06');
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '50:00' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledWith({ distanceM: 10000, timeS: 3000, date: '2026-12-06' });
    vi.useRealTimers();
  });

  it('shows neither card without their props', () => {
    render2({});
    expect(screen.queryByRole('region', { name: 'Pick your next goal' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add your race result' })).toBeNull();
  });
});

describe('Today on an open-ended base with a follower', () => {
  it('a day after the follower takes over is outside the plan', () => {
    const base = fixturePlans.baseOpenEnded;
    const req = benchmark.request;
    if (req.kind !== 'race') throw new Error('benchmark is a race request');
    const next = generatePlan({
      ...req,
      startDate: '2027-01-06',
      race: { ...req.race, date: '2027-05-02' },
    });
    show('2027-01-07', { plan: base, next, today: '2027-01-05' });
    expect(
      screen.getByText(/^This day is outside this plan \(.+ – Tue 5 Jan 2027\)\.$/),
    ).toBeTruthy();
  });
});

describe('Today Add an activity', () => {
  const add = () => screen.queryByRole('button', { name: 'Add an activity' });

  it('opens the activity sheet on the day shown, today or later', () => {
    show('2026-11-28', { today: RUN_DAY });
    fireEvent.click(add() as HTMLElement);
    const sheet = screen.getByRole('dialog', { name: 'Add an activity' });
    expect((within(sheet).getByLabelText('Date') as HTMLInputElement).value).toBe('2026-11-28');
  });

  it('ends the sheet’s dates where a lined-up plan takes over', () => {
    const { request } = benchmark;
    if (request.kind !== 'race') throw new Error('benchmark is a race request');
    const next = generatePlan({
      ...request,
      startDate: '2027-01-06',
      race: { ...request.race, date: '2027-05-02' },
    });
    show('2027-01-05', { plan: fixturePlans.baseOpenEnded, next });
    fireEvent.click(add() as HTMLElement);
    const sheet = screen.getByRole('dialog', { name: 'Add an activity' });
    expect((within(sheet).getByLabelText('Date') as HTMLInputElement).max).toBe('2027-01-05');
  });

  it('is offered today, and on a rest day above its next run link', () => {
    show('2026-11-27', { today: '2026-11-27' });
    const next = screen.getByRole('link', { name: /^Tomorrow / });
    expect(isAfter(next, add() as HTMLElement)).toBe(true);
  });

  it('is not offered on a past day or outside the plan', () => {
    show('2026-11-24', { today: RUN_DAY });
    expect(add()).toBeNull();
    cleanup();
    show('2027-02-01', { today: RUN_DAY });
    expect(add()).toBeNull();
  });

  it('shows a planned hike as the day’s panel and its done state in the week', () => {
    const plan = withActivity(
      benchmark,
      { date: '2026-11-27', type: 'hike', minutes: 180, effort: 5 },
      '2026-11-23',
    );
    const hike: ActivityRecord = {
      id: 'h',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-11-27T08:00:00.000Z',
      end: '2026-11-27T11:00:00.000Z',
      date: '2026-11-27',
      type: 'hike',
      durationS: 10800,
    };
    show('2026-11-27', { plan, activities: [hike] });
    expect(dayPanel().textContent).toBe('Hike');
    expect(
      screen.getByRole('button', { name: /^Friday 27 November, Hike 3 h, done$/ }),
    ).toBeTruthy();
  });
});

describe('Today with a run of another app', () => {
  const other = {
    ...summarize(record),
    id: 'other',
    date: RUN_DAY,
    distanceM: 8200,
    movingS: 2520,
    source: { bundleId: 'com.example.runner', app: 'Runner' },
  };
  const row = () => screen.queryByRole('button', { name: /^Link a run/ });

  it('offers to link a run made on the day of the session', () => {
    const onLink = vi.fn();
    show(RUN_DAY, { counted: [other], onLink });
    expect(row()?.textContent).toContain('8.20\u00a0km · 42:00 · Runner');
    fireEvent.click(row() as HTMLElement);
    const sheet = screen.getByRole('dialog', { name: 'Link a run' });
    fireEvent.click(within(within(sheet).getByRole('list')).getByRole('button'));
    expect(onLink).toHaveBeenCalledWith({ runId: 'other', sessionId: cruise.id });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('counts the runs when the day has more than one', () => {
    show(RUN_DAY, { counted: [other, { ...other, id: 'second' }] });
    expect(row()?.textContent).toContain('2 runs on this day');
  });

  it('leaves a run of another day to the workout page', () => {
    // Of the same week, and of the week after
    show(RUN_DAY, {
      counted: [
        { ...other, date: '2026-11-25' },
        { ...other, id: 'later', date: '2026-12-02' },
      ],
    });
    expect(row()).toBeNull();
  });

  it('offers no run that is linked already', () => {
    show(RUN_DAY, { counted: [other], takenRunIds: new Set(['other']) });
    expect(row()).toBeNull();
  });

  it('offers nothing while the session waits for its treadmill speeds', () => {
    show(RUN_DAY, {
      counted: [other],
      pendingTreadmill: [
        {
          planId: 'p1',
          plannedId: cruise.id,
          sessionId: cruise.id,
          date: RUN_DAY,
          workoutId: 'w1',
        },
      ],
    });
    expect(row()).toBeNull();
  });
});

it('shows the note it is given under the week, before the other notices', () => {
  show(RUN_DAY, { note: <p>A note</p>, importFailedAt: `${RUN_DAY}T07:00:00.000Z` });
  const note = screen.getByText('A note');
  expect(note.previousElementSibling?.classList.contains('week')).toBe(true);
  expect(note.nextElementSibling?.classList.contains('notice')).toBe(true);
});

describe('Today with start times', () => {
  const strength = sessionsOn(benchmark, RUN_DAY).find((s) => s.kind === 'strength');
  if (!strength) throw new Error('expected strength');
  const startTimes = { [cruise.id]: '18:00', [strength.id]: '19:30' };

  it('shows the time of each session of the day, and says it in the week strip', () => {
    show(RUN_DAY, { startTimes });
    expect(screen.getByText('Plan says threshold · 18:00')).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Strength/ }).textContent).toMatch(/ · 19:30/);
    expect(
      screen.getByRole('button', { name: /^Thursday 26 November, .*18:00, .*19:30, planned$/ }),
    ).toBeTruthy();
  });

  it('shows no time for a run that is logged', () => {
    show(RUN_DAY, { startTimes, plan: logged({ status: 'skipped', skipReason: 'noTime' }) });
    expect(screen.queryByText(/18:00/)).toBeNull();
    expect(screen.getByText(/19:30/)).toBeTruthy();
  });

  it('shows and says no time for a run that waits for its treadmill speeds', () => {
    show(RUN_DAY, {
      startTimes: { [cruise.id]: '18:00' },
      pendingTreadmill: [
        { planId: 'p1', plannedId: cruise.id, sessionId: cruise.id, date: RUN_DAY, effort: 8 },
      ],
    });
    expect(screen.getByText('Recorded')).toBeTruthy();
    expect(screen.queryByText(/18:00/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Thursday 26 November, .*recorded/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /18:00/ })).toBeNull();
  });

  it('shows and says no time for a planned activity that is done', () => {
    const day = '2026-11-27';
    const plan = withActivity(benchmark, { date: day, type: 'hike', minutes: 180 }, '2026-11-23');
    const hike = sessionsOn(plan, day).find((s) => s.kind === 'activity');
    const done: ActivityRecord = {
      id: 'a1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-11-27T07:00:00.000Z',
      end: '2026-11-27T08:00:00.000Z',
      date: '2026-11-27',
      type: 'hike',
      durationS: 3600,
    };
    show(day, { plan, activities: [done], startTimes: { [hike?.id ?? '']: '20:00' } });
    expect(screen.getByText('Planned activity · done')).toBeTruthy();
    expect(screen.queryByText(/20:00/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Friday 27 November, .*done/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /20:00/ })).toBeNull();
  });
});
