import { textFor } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  atAltitude,
  countsForPaceCheck,
  hotDay,
  logSession,
  paceCheck,
  pacedReps,
} from '@plansays/engine';
import type { IsoDate, Plan, RunSession } from '@plansays/engine';
import { afterEach, vi } from 'vitest';
import { openPlace } from '../lib/navigation';
import { toHash } from '../lib/route';
import { fixturePlans, withTreadmillLogs } from '../test/plans';
import { PaceInsights } from './PaceInsights';

const text = textFor('en');

const { tapHaptic } = vi.hoisted(() => ({ tapHaptic: vi.fn() }));
vi.mock('../lib/haptics', () => ({ tapHaptic }));

const { benchmark, runWalkFirstTimer } = fixturePlans;

const show = (plan: Plan, today: IsoDate) =>
  render(<PaceInsights plan={plan} date={today} today={today} />);

const logTreadmill = (plan: Plan, run: RunSession, repKph: readonly number[], effort = 6) =>
  logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', where: 'treadmill', effort, repKph },
    run.date,
  );

const atPlanned = (run: RunSession) => pacedReps(run, 'km').map((r) => r.plannedKph);

// The engine decides whether a counted run is speed or long work
function kindOf(plan: Plan, run: RunSession) {
  const kind = paceCheck(logTreadmill(plan, run, atPlanned(run)), run.date)?.sessions[0]?.kind;
  if (!kind) throw new Error('expected a counted session');
  return kind;
}

const countedRuns = (plan: Plan, kind: 'speed' | 'long') =>
  plan.weeks
    .flatMap((w) => w.sessions)
    .filter((s): s is RunSession => s.kind === 'run' && countsForPaceCheck(s))
    .filter((s) => kindOf(plan, s) === kind);

const firstRun = (plan: Plan, kind: 'speed' | 'long') => {
  const run = countedRuns(plan, kind)[0];
  if (!run) throw new Error(`no counted ${kind} run`);
  return run;
};

// The panel that holds an element
const panelOf = (el: HTMLElement) => el.closest('section');

const openedFrom = (from: string | undefined) => {
  history.replaceState(from === undefined ? { index: 0 } : { index: 1, from }, '', '#/insights');
  openPlace();
};

const columns = () => screen.queryAllByTestId('pace-column');

describe('PaceInsights', () => {
  afterEach(() => {
    openedFrom(undefined);
    tapHaptic.mockClear();
  });

  it('is titled Pace check', () => {
    show(benchmark, '2026-12-11');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Pace check');
  });

  it.each([
    [[6, 6, 6], 'On target'],
    [[4, 4, 6], 'Running fast'],
    [[10, 6, 10], 'Struggling'],
  ])('status line for efforts %j reads %s', (efforts, text) => {
    const { plan, today } = withTreadmillLogs(benchmark, efforts);
    show(plan, today);
    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it('status line says since when no paced run is logged', () => {
    const check = paceCheck(benchmark, '2026-12-11');
    if (!check) throw new Error('expected a pace check');
    show(benchmark, '2026-12-11');
    expect(screen.getByRole('status').textContent).toBe(
      `No paced runs since ${text.format.date(check.sinceDate, 'short')}`,
    );
    expect(screen.queryByText(/^Since /)).toBeNull();
  });

  it('the start of the window is under the status, in the same panel', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [6, 6, 6]);
    const check = paceCheck(plan, today);
    if (!check) throw new Error('expected a pace check');
    show(plan, today);
    const status = screen.getByRole('status');
    const since = screen.getByText(`Since ${text.format.date(check.sinceDate, 'short')}`);
    expect(status.nextElementSibling).toBe(since);
    expect(panelOf(status)).not.toBeNull();
  });

  it.each([
    ['heat', 'Hot day: not counted'],
    ['altitude', 'At altitude: not counted'],
    ['both', 'Heat and altitude: not counted'],
  ] as const)('a run in %s conditions says it is not counted', (conditions, note) => {
    const run = firstRun(benchmark, 'speed');
    const hot = () => hotDay(benchmark, { date: run.date, celsius: 27 }, run.date).proposed;
    const high = (plan: Plan) =>
      atAltitude(plan, { window: { start: run.date, days: 3 }, metres: 2000 }, run.date).proposed;
    const plan =
      conditions === 'heat' ? hot() : conditions === 'altitude' ? high(benchmark) : high(hot());
    const logged = logTreadmill(plan, run, atPlanned(run));
    expect(paceCheck(logged, run.date)?.sessions[0]?.conditions).toBe(conditions);
    show(logged, run.date);
    expect(screen.getByText(new RegExp(`${note}$`))).toBeTruthy();
  });

  it('a session in normal conditions has no note', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [6, 6, 6]);
    show(plan, today);
    expect(screen.queryByText(/not counted/)).toBeNull();
  });

  it('a tap on the other kind of session gives a haptic, one on the same kind none', () => {
    show(benchmark, '2026-12-11');
    const sessions = within(screen.getByRole('group', { name: 'Sessions' }));
    expect(sessions.getAllByRole('button').map((b) => b.textContent)).toEqual(['Speed', 'Long']);
    fireEvent.click(sessions.getByRole('button', { name: 'Speed' }));
    expect(tapHaptic).not.toHaveBeenCalled();
    fireEvent.click(sessions.getByRole('button', { name: 'Long' }));
    expect(tapHaptic).toHaveBeenCalledTimes(1);
  });

  it('a kind without sessions says so in its panel', () => {
    show(benchmark, '2026-12-11');
    expect(panelOf(screen.getByText('None logged yet.'))).not.toBeNull();
  });

  it('the chart and the sessions without rep paces share a panel', () => {
    const [paced, unpaced] = countedRuns(benchmark, 'speed');
    if (!paced || !unpaced) throw new Error('expected two counted speed runs');
    const plan = logSession(
      logTreadmill(benchmark, paced, atPlanned(paced)),
      { sessionId: unpaced.id, date: unpaced.date, status: 'done', where: 'outdoors', effort: 6 },
      unpaced.date,
    );
    show(plan, unpaced.date);
    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    const panel = panelOf(list);
    expect(panel).not.toBeNull();
    expect(panelOf(columns()[0] as HTMLElement)).toBe(panel);
  });

  it('Speed and Long tabs list their sessions', () => {
    const speed = firstRun(benchmark, 'speed');
    const long = firstRun(benchmark, 'long');
    const plan = logTreadmill(
      logTreadmill(benchmark, speed, atPlanned(speed), 7),
      long,
      atPlanned(long),
      4,
    );
    const today = speed.date > long.date ? speed.date : long.date;
    show(plan, today);

    const speedTab = screen.getByRole('button', { name: 'Speed' });
    const longTab = screen.getByRole('button', { name: 'Long' });
    expect(speedTab.getAttribute('aria-pressed')).toBe('true');
    expect(longTab.getAttribute('aria-pressed')).toBe('false');
    expect(columns()).toHaveLength(1);
    const speedColumn = columns()[0] as HTMLElement;
    expect(within(speedColumn).getByText(text.format.date(speed.date, 'short'))).toBeTruthy();
    expect(within(speedColumn).getByText('effort 7')).toBeTruthy();

    fireEvent.click(longTab);
    expect(longTab.getAttribute('aria-pressed')).toBe('true');
    expect(columns()).toHaveLength(1);
    const longColumn = columns()[0] as HTMLElement;
    expect(within(longColumn).getByText(text.format.date(long.date, 'short'))).toBeTruthy();
    expect(within(longColumn).getByText('effort 4')).toBeTruthy();
  });

  it('lists the sessions oldest first', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [6, 6, 6]);
    const check = paceCheck(plan, today);
    if (!check) throw new Error('expected a pace check');
    show(plan, today);
    const dates = check.sessions
      .filter((s) => s.kind === 'speed')
      .map((s) => text.format.date(s.date, 'short'));
    expect(columns().map((c) => within(c).getByText(/^\d+ \w+$/).textContent)).toEqual(dates);
  });

  it('a session with spread reps draws a bar, a single speed draws a dot', () => {
    const run = countedRuns(benchmark, 'speed').find((s) => pacedReps(s, 'km').length > 1);
    if (!run) throw new Error('expected a run with several reps');
    const planned = atPlanned(run);
    const even = show(
      logTreadmill(
        benchmark,
        run,
        planned.map(() => 14),
      ),
      run.date,
    );
    expect(screen.getAllByTestId('pace-dot')).toHaveLength(1);
    expect(screen.queryByTestId('pace-bar')).toBeNull();
    even.unmount();

    show(
      logTreadmill(
        benchmark,
        run,
        planned.map((_, i) => (i === 0 ? 13 : 15)),
      ),
      run.date,
    );
    expect(screen.getAllByTestId('pace-bar')).toHaveLength(1);
    expect(screen.queryByTestId('pace-dot')).toBeNull();
  });

  it('outdoor counted sessions without speeds are listed as no rep paces recorded', () => {
    const run = firstRun(benchmark, 'speed');
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors', effort: 6 },
      run.date,
    );
    show(plan, run.date);
    expect(columns()).toHaveLength(0);
    const item = screen.getByRole('listitem');
    expect(item.textContent).toContain('no rep paces recorded');
    expect(item.textContent).toContain(text.format.date(run.date, 'short'));
    expect(item.textContent).toContain(text.runName(run.nameId));
  });

  it('a speed-only session draws in the chart with no effort label', () => {
    const run = firstRun(benchmark, 'speed');
    const speeds = atPlanned(run).map((kph) => kph + 0.5);
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: run.date, status: 'done', where: 'outdoors', repKph: speeds },
      run.date,
    );
    show(plan, run.date);
    const column = columns()[0] as HTMLElement;
    expect(column.getAttribute('aria-label')).toMatch(
      new RegExp(`^${text.format.date(run.date, 'short')}, no effort: .* km/h against `),
    );
    expect(within(column).queryByText(/effort/)).toBeNull();
  });

  it('a plan without paces says it has no pace check', () => {
    show(runWalkFirstTimer, '2026-12-11');
    expect(
      screen.getByText('This plan sets paces by effort, so it has no pace check.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Speed' })).toBeNull();
  });

  it('opened from Plan, Back returns to Plan', () => {
    openedFrom('#/plan?date=2026-12-11');
    show(benchmark, '2026-12-11');
    expect(screen.getByRole('link', { name: 'Back to Plan' }).getAttribute('href')).toBe(
      '#/plan?date=2026-12-11',
    );
  });

  it('with nothing before it, Back goes to Today', () => {
    openedFrom(undefined);
    show(benchmark, '2026-12-11');
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe(
      toHash({ name: 'today' }, '2026-12-11'),
    );
  });
});
