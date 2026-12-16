import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { easeOff, explain, generatePlan, logFor, strengthChecklist } from '@openrun/engine';
import type { IsoDate, Plan, RunSession, Session, SessionLog } from '@openrun/engine';
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { raceSession } from '../lib/dates';
import { FIXTURES } from '../lib/planSource';
import { formatRaceTime } from '../lib/format';
import { toHash } from '../lib/route';
import type { WatchState } from '../lib/watch/sync';
import { strengthItemText } from '../lib/session';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans, withTreadmillLogs, withTuneUp } from '../test/plans';
import { Workout } from './Workout';

const { benchmark } = fixturePlans;
const sessions: Session[] = benchmark.weeks.flatMap((w) => [...w.sessions]);

function intervals(): RunSession {
  const s = sessions.find((x) => x.kind === 'run' && x.templateId === 'intervals-1000');
  if (!s || s.kind !== 'run') throw new Error('expected an intervals-1000 session');
  return s;
}

const TODAY = '2026-12-11';

const props = {
  today: TODAY,
  propose: vi.fn(),
  go: vi.fn(),
  update: vi.fn(),
  indoor: [],
  setTreadmill: vi.fn(),
  pendingTreadmill: [],
  runIds: [],
  watch: { kind: 'idle' } as WatchState,
  onTurnOn: vi.fn(),
};

// Keeps the treadmill choice the way App does
function WithIndoor(p: Omit<ComponentProps<typeof Workout>, 'indoor' | 'setTreadmill'>) {
  const [indoor, setIndoor] = useState<readonly string[]>([]);
  const setTreadmill = (id: string, on: boolean) =>
    setIndoor((ids) => [...ids.filter((x) => x !== id), ...(on ? [id] : [])]);
  return <Workout {...p} indoor={indoor} setTreadmill={setTreadmill} />;
}

const show = (id: string, date: IsoDate = '2026-12-01') =>
  render(<WithIndoor plan={benchmark} date={date} id={id} {...props} />);

const moveButton = () => screen.queryByRole('button', { name: 'Move to…' });

const whyItems = () =>
  within(screen.getByRole('region', { name: 'Why this session' }))
    .getAllByRole('listitem')
    .map((li) => li.textContent);

describe('Workout', () => {
  it('lists the warm-up, a repeated main set and the cool-down with paces', () => {
    const s = intervals();
    show(s.id);
    for (const title of ['Warm-up', 'Main', 'Cool-down']) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeTruthy();
    }
    const repeated = s.blocks.find((b) => b.repeat > 1);
    if (!repeated) throw new Error('expected a repeated block');
    expect(screen.getByText(`${repeated.repeat}×`)).toBeTruthy();
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByText(/\/km$/).length).toBeGreaterThan(0);
    expect(within(steps).queryByText(/km\/h$/)).toBeNull();
  });

  it('sets step goal numbers in mono and their units in text', () => {
    const { container } = show(intervals().id);
    const goal = container.querySelector('.step-goal');
    expect(goal?.querySelector('.measure-num')?.textContent).toMatch(/^[\d.:]+$/);
    expect(goal?.querySelector('.measure-unit')?.textContent).toMatch(/^(m|km|s|min)$/);
  });

  it('switches paces to speeds on a treadmill', () => {
    show(intervals().id);
    const outdoor = screen.getByRole('button', { name: 'Outdoor' });
    const treadmill = screen.getByRole('button', { name: 'Treadmill' });
    expect(outdoor.getAttribute('aria-pressed')).toBe('true');
    expect(treadmill.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(treadmill);
    expect(treadmill.getAttribute('aria-pressed')).toBe('true');
    expect(outdoor.getAttribute('aria-pressed')).toBe('false');
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByText(/km\/h$/).length).toBeGreaterThan(0);
    expect(within(steps).queryByText(/\/km$/)).toBeNull();
  });

  it('shows the pace stat as a speed on a treadmill', () => {
    show(intervals().id);
    const pace = () => screen.getByText('Pace').nextElementSibling?.textContent;
    expect(pace()).toMatch(/\/km$/);
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    expect(pace()).toMatch(/km\/h$/);
  });

  it('remembers the treadmill switch per session', () => {
    const runs = sessions.filter((s) => s.kind === 'run');
    const [a, b] = runs;
    if (!a || !b) throw new Error('expected two runs');
    const pressed = (name: string) =>
      screen.getByRole('button', { name }).getAttribute('aria-pressed');
    const at = (id: string) => <WithIndoor plan={benchmark} date={a.date} id={id} {...props} />;
    const { rerender } = render(at(a.id));
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    rerender(at(b.id));
    expect(pressed('Outdoor')).toBe('true');
    rerender(at(a.id));
    expect(pressed('Treadmill')).toBe('true');
    cleanup();

    const setTreadmill = vi.fn();
    render(
      <Workout
        plan={benchmark}
        date={a.date}
        id={a.id}
        {...props}
        indoor={[b.id, a.id]}
        setTreadmill={setTreadmill}
      />,
    );
    expect(pressed('Treadmill')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Outdoor' }));
    expect(setTreadmill).toHaveBeenCalledWith(a.id, false);
  });

  it('calls recoveries walks on a treadmill', () => {
    const s = sessions.find(
      (x) => x.kind === 'run' && x.blocks.some((b) => b.steps.some((st) => st.kind === 'recover')),
    );
    if (!s) throw new Error('expected a run with a recover step');
    show(s.id);
    const recovers = screen.getAllByText('Recover').length;
    expect(recovers).toBeGreaterThan(0);
    const walks = screen.queryAllByText('Walk').length;
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    expect(screen.queryByText('Recover')).toBeNull();
    expect(screen.getAllByText('Walk')).toHaveLength(walks + recovers);
  });

  it('names each step’s effort for screen readers', () => {
    show(intervals().id);
    expect(screen.getAllByText('Hard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Easy').length).toBeGreaterThan(0);
  });

  it('reads an eased run without pace targets as effort words with no empty target', () => {
    const { proposed: plan } = easeOff(benchmark, { start: '2026-12-14', days: 7 }, TODAY);
    const eased = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RunSession => s.kind === 'run' && s.date === '2026-12-15');
    if (!eased) throw new Error('expected an eased run');
    const { container } = render(
      <Workout plan={plan} date="2026-12-15" id={eased.id} {...props} />,
    );
    const targets = [...container.querySelectorAll('.step-target')].map((el) => el.textContent);
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.every((t) => t !== '' && !/\/km|km\/h/.test(t ?? ''))).toBe(true);
  });

  it('explains the session with every reason exactly once, purpose first', () => {
    const s = intervals();
    show(s.id);
    const purpose = s.why.filter((r) => r.code === 'SESSION_PURPOSE').map((r) => explain(r, 'km'));
    const rest = s.why.filter((r) => r.code !== 'SESSION_PURPOSE').map((r) => explain(r, 'km'));
    expect(purpose).toHaveLength(1);
    expect(whyItems()).toEqual([...purpose, ...rest]);
  });

  it('links back to Today on the session’s date', () => {
    const s = intervals();
    show(s.id, '2026-11-23');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe(
      toHash({ name: 'today' }, s.date),
    );
  });

  it('fails loudly on a session kind it does not know', () => {
    const odd = { ...benchmark, weeks: benchmark.weeks.map((w) => ({ ...w })) };
    const [first] = odd.weeks;
    const session = first?.sessions[0];
    if (!first || !session) throw new Error('expected a session in week 1');
    first.sessions = [{ ...session, kind: 'yoga' } as unknown as Session];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(<Workout plan={odd} date={session.date} id={session.id} {...props} />),
    ).toThrow('Unknown session kind: yoga');
    vi.restoreAllMocks();
  });

  it('says an unknown session is not in the plan and links to Today', () => {
    show('does-not-exist', '2026-12-03');
    expect(screen.getByText('This session is not in the current plan.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      toHash({ name: 'today' }, '2026-12-03'),
    );
  });

  it('shows a strength session’s derived list, warm-up, length and each reason once', () => {
    const s = sessions.find((x) => x.kind === 'strength');
    if (!s || s.kind !== 'strength') throw new Error('expected a strength session');
    show(s.id);
    for (const item of strengthChecklist(benchmark, s.id)) {
      expect(screen.getByText(strengthItemText(item))).toBeTruthy();
    }
    expect(screen.getByText('Warm up: 5 min easy cardio and leg swings.')).toBeTruthy();
    expect(screen.getByText(new RegExp(`${s.minutes} min$`))).toBeTruthy();
    for (const text of s.why.map((r) => explain(r, 'km')))
      expect(screen.getAllByText(text)).toHaveLength(1);
  });

  it('shows the race name, date, distance, target time and why', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(race.id);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(race.name);
    expect(screen.getByText('Sun 24 Jan 2027')).toBeTruthy();
    expect(screen.getByText('Distance').nextElementSibling?.textContent).toBe('10 km');
    expect(screen.getByText(formatRaceTime(race.targetTimeS))).toBeTruthy();
    expect(whyItems()).toEqual(race.why.map((r) => explain(r, 'km')));
  });

  it('shows a race name that looks like HTML as literal text', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, name: '<b>Fut</b>' } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    const { container } = render(<Workout plan={plan} date={race.date} id={race.id} {...props} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('<b>Fut</b>');
    expect(container.querySelector('b')).toBeNull();
  });

  it('shows Move to… for a future run and strength session, not for the race or a past session', () => {
    show('2026-12-12-run-1');
    expect(moveButton()).toBeTruthy();
    cleanup();
    show('2026-12-16-strength-1');
    expect(moveButton()).toBeTruthy();
    cleanup();
    show('2026-12-10-run-1');
    expect(moveButton()).toBeNull();
    cleanup();
    show('2027-01-24-race-1');
    expect(moveButton()).toBeNull();
  });

  it('opens the move sheet from Move to…', () => {
    show('2026-12-12-run-1');
    fireEvent.click(screen.getByRole('button', { name: 'Move to…' }));
    expect(screen.getByRole('dialog', { name: 'Move to another day' })).toBeTruthy();
  });
});

describe('Workout logging', () => {
  const CRUISE = '2026-11-26-run-1';
  const logged = (entry: Omit<SessionLog, 'sessionId' | 'date'>): Plan => ({
    ...benchmark,
    log: [{ sessionId: CRUISE, date: '2026-11-26', ...entry }],
  });
  const logButton = () => screen.queryByRole('button', { name: 'Log run' });

  it('a past or today run shows Log run, and a future one does not', () => {
    show(CRUISE);
    expect(logButton()).toBeTruthy();
    cleanup();
    render(
      <Workout
        plan={benchmark}
        date="2026-12-10"
        id="2026-12-10-run-1"
        {...props}
        today="2026-12-10"
      />,
    );
    expect(logButton()).toBeTruthy();
    cleanup();
    show('2026-12-12-run-1');
    expect(logButton()).toBeNull();
  });

  it('offers no Log run on strength or race pages', () => {
    render(<Workout plan={benchmark} date="2026-12-01" id="2026-12-03-strength-1" {...props} />);
    expect(logButton()).toBeNull();
    cleanup();
    render(
      <Workout
        plan={benchmark}
        date="2027-01-24"
        id="2027-01-24-race-1"
        {...props}
        today="2027-01-25"
      />,
    );
    expect(logButton()).toBeNull();
  });

  it('opens the log sheet on the page’s Outdoor or Treadmill choice', () => {
    show(CRUISE);
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    expect(
      within(dialog).getByRole('button', { name: 'Treadmill' }).getAttribute('aria-pressed'),
    ).toBe('true');
  });

  it('starts the log of a pending treadmill run on the treadmill with the watch effort', () => {
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        pendingTreadmill={[{ plannedId: CRUISE, sessionId: CRUISE, date: '2026-11-26', effort: 8 }]}
      />,
    );
    expect(screen.queryByRole('dialog', { name: 'Log run' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    const pressed = (group: string, name: string) =>
      within(within(dialog).getByRole('group', { name: group }))
        .getByRole('button', { name })
        .getAttribute('aria-pressed');
    expect(pressed('Where you ran', 'Treadmill')).toBe('true');
    expect(pressed('Effort', '8')).toBe('true');
  });

  it('saves the log through update', () => {
    const update = vi.fn();
    render(<Workout plan={benchmark} date="2026-12-01" id={CRUISE} {...props} update={update} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: '6' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    const [plan] = update.mock.calls[0] as [Plan];
    expect(logFor(plan, CRUISE)?.effort).toBe(6);
    expect(screen.queryByRole('dialog', { name: 'Log run' })).toBeNull();
  });

  it('a logged run shows its outcome and Edit', () => {
    const repKph = [11.4, 11.4, 11.4];
    render(
      <Workout
        plan={logged({ status: 'done', where: 'treadmill', effort: 6, repKph })}
        date="2026-12-01"
        id={CRUISE}
        {...props}
      />,
    );
    expect(screen.getByText('Done · treadmill · effort 6')).toBeTruthy();
    expect(logButton()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('dialog', { name: 'Log run' })).toBeTruthy();
    cleanup();
    render(
      <Workout
        plan={logged({ status: 'skipped', skipReason: 'ill' })}
        date="2026-12-01"
        id={CRUISE}
        {...props}
      />,
    );
    expect(screen.getByText('Skipped · ill')).toBeTruthy();
  });

  it('a done session with a run offers "View run"', () => {
    render(
      <Workout
        plan={logged({ status: 'done', where: 'outdoors', effort: 6, runId: 'w1' })}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        runIds={['w0', 'w1']}
      />,
    );
    expect(screen.getByRole('link', { name: 'View run' }).getAttribute('href')).toBe(
      toHash({ name: 'run', id: 'w1' }, '2026-12-01'),
    );
  });

  it('no link when the run was deleted', () => {
    render(
      <Workout
        plan={logged({ status: 'done', where: 'outdoors', effort: 6, runId: 'w1' })}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        runIds={['w0']}
      />,
    );
    expect(screen.queryByRole('link', { name: 'View run' })).toBeNull();
  });

  it('logs a pending treadmill run with the watch run’s id', () => {
    const update = vi.fn();
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        update={update}
        pendingTreadmill={[
          { plannedId: CRUISE, sessionId: CRUISE, date: '2026-11-26', workoutId: 'w1', effort: 8 },
        ]}
        runIds={['w1']}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const [plan] = update.mock.calls[0] as [Plan];
    expect(logFor(plan, CRUISE)?.runId).toBe('w1');
  });

  it('logs a pending treadmill run without a run id when its record was not kept', () => {
    const update = vi.fn();
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        update={update}
        pendingTreadmill={[
          { plannedId: CRUISE, sessionId: CRUISE, date: '2026-11-26', workoutId: 'w1', effort: 8 },
        ]}
        runIds={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const [plan] = update.mock.calls[0] as [Plan];
    expect(logFor(plan, CRUISE)).not.toHaveProperty('runId');
  });

  it('a logged run offers no Move', () => {
    const today = '2026-11-26';
    render(<Workout plan={benchmark} date={today} id={CRUISE} {...props} today={today} />);
    expect(moveButton()).toBeTruthy();
    cleanup();
    render(
      <Workout
        plan={logged({ status: 'skipped', skipReason: 'noTime' })}
        date={today}
        id={CRUISE}
        {...props}
        today={today}
      />,
    );
    expect(moveButton()).toBeNull();
  });
});

describe('Workout for a tune-up', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-06-01T12:00:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tuned = (distanceM: number, goalTimeS?: number) =>
    withTuneUp(benchmark, {
      date: '2026-12-19',
      distanceM,
      name: 'Parkrun',
      ...(goalTimeS !== undefined && { goalTimeS }),
    });
  const showTuneUp = (plan: Plan, today: IsoDate) =>
    render(
      <Workout plan={plan} date="2026-12-19" id="2026-12-19-tuneUp-1" {...props} today={today} />,
    );

  it('shows its name, distance and predicted time under a Tune-up label', () => {
    showTuneUp(tuned(5000), '2026-12-11');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parkrun');
    expect(screen.getByText('Tune-up')).toBeTruthy();
    expect(screen.getByText('Distance').parentElement?.textContent).toBe('Distance5 km');
    expect(screen.getByText('Predicted').parentElement?.textContent).toMatch(
      /^Predicted \d+:\d{2}$/,
    );
  });

  it('shows a goal time as Goal', () => {
    showTuneUp(tuned(5000, 1350), '2026-12-11');
    expect(screen.getByText('Goal').parentElement?.textContent).toBe('Goal 22:30');
  });

  it('offers Add your result from its date on, opening Update race time with distance and date', () => {
    showTuneUp(tuned(5000), '2026-12-19');
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    expect(screen.getByRole('dialog', { name: 'Update race time' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5K' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-19');
  });

  it('offers no Add your result before its date', () => {
    showTuneUp(tuned(5000), '2026-12-18');
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });

  it('records a tune-up result as a tune-up', () => {
    const propose = vi.fn();
    render(
      <Workout
        plan={tuned(5000)}
        date="2026-12-19"
        id="2026-12-19-tuneUp-1"
        {...props}
        today="2026-12-19"
        propose={propose}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '23:40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const [proposal] = propose.mock.calls[0] as [{ proposed: Plan }];
    const req = proposal.proposed.request;
    expect(req.kind === 'race' && req.fitness.results[0]?.source).toBe('tuneUp');
  });

  it('offers no Add your result for a 1 mile tune-up', () => {
    showTuneUp(tuned(1609.344), '2026-12-20');
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });
});

describe('Workout for the goal race', () => {
  const race = raceSession(benchmark);
  if (!race) throw new Error('expected a race');
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${race.date}T20:00:00`));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const showRace = (today: IsoDate, onRaceResult = vi.fn()) => {
    render(
      <Workout
        plan={benchmark}
        date={race.date}
        id={race.id}
        {...props}
        today={today}
        onRaceResult={onRaceResult}
      />,
    );
    return onRaceResult;
  };

  it('saves a result at the race distance from race day on', () => {
    const onRaceResult = showRace(race.date);
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    expect(within(sheet).getByRole('button', { name: '10 km' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    const distances = within(sheet).getByRole('group', { name: 'Result distance' });
    expect(within(distances).getAllByRole('button')).toHaveLength(1);
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(onRaceResult).toHaveBeenCalledWith({
      distanceM: race.distanceM,
      timeS: 2970,
      date: race.date,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the saved result instead of offering one, and edits it', () => {
    const onRaceResult = vi.fn();
    render(
      <Workout
        plan={benchmark}
        date={race.date}
        id={race.id}
        {...props}
        today={race.date}
        onRaceResult={onRaceResult}
        raceResult={{ distanceM: race.distanceM, timeS: 2970, date: race.date }}
      />,
    );
    expect(screen.getByText(`Your result: ${formatRaceTime(2970)}`)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit result' }));
    const sheet = screen.getByRole('dialog', { name: 'Your race result' });
    expect((within(sheet).getByLabelText('Time') as HTMLInputElement).value).toBe('49:30');
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '49:20' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(onRaceResult).toHaveBeenCalledWith({
      distanceM: race.distanceM,
      timeS: 2960,
      date: race.date,
    });
  });

  it('offers no result before race day or without a way to save it', () => {
    showRace('2027-01-23');
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
    cleanup();
    render(<Workout plan={benchmark} date={race.date} id={race.id} {...props} today={race.date} />);
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });

  it('a read-only race offers no result', () => {
    render(
      <Workout
        plan={benchmark}
        date={race.date}
        id={race.id}
        {...props}
        today={race.date}
        onRaceResult={vi.fn()}
        readOnly={{ back: '#/past/a1' }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });
});

describe('Workout for a time trial', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-06-01T12:00:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
  if (request?.kind !== 'race') throw new Error('benchmark is a race');
  const plan = generatePlan({ ...request, fitness: { ...request.fitness, results: [] } });
  const trial = plan.weeks
    .flatMap((w) => w.sessions)
    .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'time-trial-5k');
  if (!trial) throw new Error('expected a time trial');
  const showTrial = (today: IsoDate, propose = vi.fn()) =>
    render(
      <Workout
        plan={plan}
        date={trial.date}
        id={trial.id}
        {...props}
        today={today}
        propose={propose}
      />,
    );

  it('offers Add your result on and after its day, with 5 km and the session date', () => {
    showTrial(trial.date);
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    expect(screen.getByRole('dialog', { name: 'Update race time' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '5K' }).getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe(trial.date);
  });

  it('offers no Add your result before its day', () => {
    const before = new Date(`${trial.date}T00:00:00Z`);
    before.setUTCDate(before.getUTCDate() - 1);
    showTrial(before.toISOString().slice(0, 10));
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });

  it('offers no Add your result on other runs', () => {
    render(<Workout plan={benchmark} date="2026-12-12" id="2026-12-12-run-1" {...props} />);
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });

  it('records the result as a time trial', () => {
    const propose = vi.fn();
    showTrial(trial.date, propose);
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '23:40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const [proposal] = propose.mock.calls[0] as [{ proposed: Plan }];
    const req = proposal.proposed.request;
    expect(req.kind === 'race' && req.fitness.results[0]?.source).toBe('timeTrial');
  });
});

describe('Workout watch status', () => {
  it('shows the watch line under the steps of a run', () => {
    const s = intervals();
    render(
      <Workout
        plan={benchmark}
        date={s.date}
        id={s.id}
        {...props}
        today={s.date}
        watch={{ kind: 'denied' }}
      />,
    );
    expect(
      screen.getByText('Allow openRun in the Watch app: Apps › Workout › Connected Apps'),
    ).toBeTruthy();
  });

  it('shows no watch line for a logged run', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [5]);
    const run = plan.weeks.flatMap((w) => w.sessions).find((x) => logFor(plan, x.id));
    if (!run) throw new Error('expected a logged run');
    render(
      <Workout
        plan={plan}
        date={run.date}
        id={run.id}
        {...props}
        today={today}
        watch={{ kind: 'denied' }}
      />,
    );
    expect(
      screen.queryByText('Allow openRun in the Watch app: Apps › Workout › Connected Apps'),
    ).toBeNull();
  });

  it('shows no watch line on the web', () => {
    const s = intervals();
    render(<Workout plan={benchmark} date={s.date} id={s.id} {...props} today={s.date} />);
    expect(screen.queryByText(/Apple Watch|Settings/)).toBeNull();
  });
});

describe('Workout read-only', () => {
  const back = toHash({ name: 'past', id: 'a1' }, '2027-03-01');
  const strength = sessions.find((s) => s.kind === 'strength');
  if (!strength) throw new Error('expected a strength session');

  it('a past workout has no log or skip', () => {
    const request = FIXTURES.find((f) => f.id === 'benchmark')?.request;
    if (request?.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, fitness: { ...request.fitness, results: [] } });
    const trial = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s): s is RunSession => s.kind === 'run' && s.templateId === 'time-trial-5k');
    if (!trial) throw new Error('expected a time trial');
    const { plan: logged } = withTreadmillLogs(plan, [5]);
    const run = logged.weeks.flatMap((w) => w.sessions).find((x) => logFor(logged, x.id));
    if (!run) throw new Error('expected a logged run');
    const { unmount } = render(
      <Workout
        plan={logged}
        date="2027-03-01"
        id={run.id}
        {...props}
        today="2027-03-01"
        readOnly={{ back }}
      />,
    );
    expect(screen.getByText(/^Done/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Edit|Log run|Move to…)$/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Where you run' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe(back);
    unmount();
    render(
      <Workout
        plan={plan}
        date="2027-03-01"
        id={trial.id}
        {...props}
        today="2027-03-01"
        readOnly={{ back }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
  });

  it('a workout of the next plan shows no watch line or Move', () => {
    const s = intervals();
    render(
      <Workout
        plan={benchmark}
        date={s.date}
        id={s.id}
        {...props}
        today={s.date}
        watch={{ kind: 'denied' }}
        readOnly={{ back }}
      />,
    );
    expect(
      screen.queryByText('Allow openRun in the Watch app: Apps › Workout › Connected Apps'),
    ).toBeNull();
    expect(moveButton()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
  });

  it('a read-only strength day has no Move', () => {
    render(
      <Workout
        plan={benchmark}
        date={strength.date}
        id={strength.id}
        {...props}
        today="2026-11-01"
        readOnly={{ back }}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(moveButton()).toBeNull();
  });

  it('a session missing from a read-only plan links back to that plan', () => {
    render(
      <Workout
        plan={benchmark}
        date="2027-03-01"
        id="nope"
        {...props}
        today="2027-03-01"
        readOnly={{ back }}
      />,
    );
    expect(screen.getByText('This session is not in this plan.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe(back);
  });

  it('a read-only tune-up offers no result', () => {
    const plan = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
    render(
      <Workout
        plan={plan}
        date="2026-12-19"
        id="2026-12-19-tuneUp-1"
        {...props}
        today="2026-12-19"
        readOnly={{ back }}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe(back);
  });
});

describe('Workout in miles', () => {
  it('shows a run and the race in miles', () => {
    const { rerender } = renderInMiles(
      <WithIndoor plan={benchmark} date="2026-12-01" id={intervals().id} {...props} />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/, \d+(\.\d)? mi\.$/);
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByText(/\/mi$/).length).toBeGreaterThan(0);
    expectNoKm();
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    expect(within(steps).getAllByText(/mph$/).length).toBeGreaterThan(0);
    expectNoKm();
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    rerender(<WithIndoor plan={benchmark} date={race.date} id={race.id} {...props} />);
    expect(screen.getByText('Distance').parentElement?.textContent).toBe('Distance6.2 mi');
    expectNoKm();
  });
});
