import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { unbroken } from '@plansays/text';
import {
  easeOff,
  removeActivity,
  generatePlan,
  logFor,
  logSession,
  strengthChecklist,
  summarize,
} from '@plansays/engine';
import { textFor } from '@plansays/text';
import type {
  IsoDate,
  Plan,
  Proposal,
  RunRecord,
  RunSession,
  RunSummary,
  Session,
  SessionLog,
} from '@plansays/engine';
import { useState } from 'react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { RunLinkRequest } from '../components/LinkSheet';
import { addDays, raceSession, sessionsOn } from '../lib/dates';
import { FIXTURES } from '../lib/planSource';
import { toHash } from '../lib/route';
import type { WatchState } from '../lib/watch/sync';
import type { Propose } from '../lib/planStore';
import { purposeOf } from '../lib/session';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { proposing } from '../test/propose';
import {
  customRacePlan,
  fixturePlans,
  withActivity,
  withTreadmillLogs,
  withTuneUp,
} from '../test/plans';
import { Workout } from './Workout';

const text = textFor('en');
const explain = text.reason;
const purposeText = (s: Session) => {
  const purpose = purposeOf(s);
  if (!purpose) throw new Error('expected a purpose');
  return explain(purpose, 'km');
};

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
  onStartTime: vi.fn(),
  go: vi.fn(),
  onLog: vi.fn(),
  indoor: [],
  setTreadmill: vi.fn(),
  pendingTreadmill: [],
  runs: [],
  counted: [],
  takenRunIds: new Set<string>(),
  onLink: vi.fn<(link: RunLinkRequest) => string>((link) => link.sessionId),
  activities: [],
  watch: { kind: 'idle' } as WatchState,
  onTurnOn: vi.fn(),
};

const recorded = (id: string): RunSummary => ({
  ...summarize(runFixture as RunRecord),
  id,
  hasTrack: false,
});

// Keeps the treadmill choice the way App does
function WithIndoor(p: Omit<ComponentProps<typeof Workout>, 'indoor' | 'setTreadmill'>) {
  const [indoor, setIndoor] = useState<readonly string[]>([]);
  const setTreadmill = (id: string, on: boolean) =>
    setIndoor((ids) => [...ids.filter((x) => x !== id), ...(on ? [id] : [])]);
  return <Workout {...p} indoor={indoor} setTreadmill={setTreadmill} />;
}

const show = (id: string, date: IsoDate = '2026-12-01') =>
  render(<WithIndoor plan={benchmark} date={date} id={id} {...props} />);

const moveButton = () => screen.queryByRole('button', { name: 'More' });

const openMove = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: /^Move to another day/ }));
};

// The coloured header and its parts as a runner reads them
const hero = () => {
  const el = screen.getByRole('heading', { level: 1 }).closest<HTMLElement>('.effort-hero');
  if (!el) throw new Error('expected the page title in the hero');
  return el;
};
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const kicker = () => hero().querySelector('.hero-kicker')?.textContent;
const figures = () => [...hero().querySelectorAll('.figure')].map((f) => f.textContent);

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
    const steps = screen.getByRole('region', { name: 'Steps' });
    const group = within(steps).getByRole('group', { name: `${repeated.repeat} times` });
    expect(within(group).getAllByRole('listitem')).toHaveLength(repeated.steps.length);
    expect(within(group).getAllByText('Hard')).toHaveLength(1);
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

  it('gives every reason exactly once, the purpose in the hero and the rest under Why', () => {
    const s = intervals();
    show(s.id);
    const purpose = s.why.filter((r) => r.code === 'SESSION_PURPOSE').map((r) => explain(r, 'km'));
    const rest = s.why.filter((r) => r.code !== 'SESSION_PURPOSE').map((r) => explain(r, 'km'));
    expect(purpose).toHaveLength(1);
    expect(within(hero()).getByText(purpose[0] ?? '')).toBeTruthy();
    expect(whyItems()).toEqual(rest);
    for (const text of [...purpose, ...rest]) expect(screen.getAllByText(text)).toHaveLength(1);
  });

  it('marks its hero with its session, as the panel on Today that grows into it', () => {
    const { container } = show('2026-12-01-run-1');
    expect(container.querySelector('.effort-hero')?.getAttribute('data-session')).toBe(
      '2026-12-01-run-1',
    );
  });

  it('links back to Today on the session’s date', () => {
    const s = intervals();
    show(s.id, '2026-11-23');
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe(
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
    expect(
      screen.getByRole('heading', { level: 1, name: "This session isn't in the current plan." }),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      toHash({ name: 'today' }, '2026-12-03'),
    );
  });

  it('shows a strength session’s derived list, warm-up, length and each reason once', () => {
    const s = sessions.find((x) => x.kind === 'strength');
    if (!s || s.kind !== 'strength') throw new Error('expected a strength session');
    show(s.id);
    for (const item of strengthChecklist(benchmark, s.id)) {
      expect(screen.getByText(text.plan.session.strengthItem(item))).toBeTruthy();
    }
    expect(screen.getByText('Warm up: 5 min easy cardio and leg swings.')).toBeTruthy();
    expect(within(hero()).getByText(`${s.minutes} min, ${s.intensity}`)).toBeTruthy();
    for (const text of s.why.map((r) => explain(r, 'km')))
      expect(screen.getAllByText(text)).toHaveLength(1);
  });

  it('shows the race name, date, distance, target time and why', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(race.id);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10K race');
    expect(kicker()).toBe('Race');
    expect(screen.getByText('Sun 24 Jan 2027')).toBeTruthy();
    expect(figures()).toContain('Distance 10 km');
    expect(screen.getByText(text.format.raceTime(race.targetTimeS))).toBeTruthy();
    expect(whyItems()).toEqual(race.why.map((r) => explain(r, 'km')));
  });

  it('shows a race name that looks like HTML as literal text', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, name: '<b>Fut</b>' } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    const { container } = render(<Workout plan={plan} date={race.date} id={race.id} {...props} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('<b>Fut</b>\n10\u00a0km');
    expect(container.querySelector('b')).toBeNull();
  });

  it('leaves out a reason this version does not know', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const id = '2026-12-03-strength-1';
    const damaged = structuredClone(benchmark) as unknown as {
      weeks: { sessions: { id: string; why: unknown[] }[] }[];
    };
    const session = damaged.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);
    session?.why.push(
      { code: 'STRENGTH_PLACEMENT', params: { type: 'legs', reason: 'restDay' } },
      { code: 'NOT_A_CODE' },
    );
    show(id);
    const known = screen.getByRole('region', { name: text.plan.session.page.why }).textContent;
    cleanup();
    render(<Workout plan={damaged as unknown as Plan} date="2026-12-01" id={id} {...props} />);
    expect(screen.getByRole('region', { name: text.plan.session.page.why }).textContent).toBe(
      known,
    );
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('shows More for every session from today on, not for a past one', () => {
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
    expect(moveButton()).toBeTruthy();
  });

  it('does not offer to move a treadmill run waiting for its speeds', () => {
    const id = '2026-12-12-run-1';
    const waits = { planId: 'p1', plannedId: id, sessionId: id, date: TODAY };
    render(<Workout plan={benchmark} date={TODAY} id={id} {...props} pendingTreadmill={[waits]} />);
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const move = screen.getByRole<HTMLButtonElement>('button', { name: /^Move to another day/ });
    expect(move.disabled).toBe(true);
  });

  it('opens the move sheet from More', () => {
    show('2026-12-12-run-1');
    openMove();
    expect(screen.getByRole('dialog', { name: 'Move to another day' })).toBeTruthy();
  });

  it('opens the shorten sheet from More', () => {
    show('2026-12-12-run-1');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const sheet = screen.getByRole('dialog', { name: 'Change this session' });
    fireEvent.click(within(sheet).getByRole('button', { name: /^Shorten/ }));
    expect(screen.getByRole('dialog', { name: 'Shorten' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Change this session' })).toBeNull();
  });

  it('opens the hot day sheet from More', () => {
    show('2026-12-12-run-1');
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const sheet = screen.getByRole('dialog', { name: 'Change this session' });
    fireEvent.click(within(sheet).getByRole('button', { name: /^Hot day/ }));
    expect(screen.getByRole('dialog', { name: 'Hot on 12 Dec' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Change this session' })).toBeNull();
  });

  it('shows More with Hot day for an upcoming run that cannot be moved or shortened', () => {
    const today = '2026-12-17';
    render(
      <Workout
        plan={benchmark}
        date={today}
        id="2026-12-17-run-1"
        {...props}
        today={today}
        until={today}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const hot = screen.getByRole('button', { name: /^Hot day/ }) as HTMLButtonElement;
    expect(hot.disabled).toBe(false);
    expect(
      (screen.getByRole('button', { name: /^Move to another day/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: /^Shorten/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('shows More for a run that can be shortened but has no free day to move to', () => {
    const today = '2026-12-12';
    render(
      <Workout
        plan={benchmark}
        date={today}
        id="2026-12-12-run-1"
        {...props}
        today={today}
        until={today}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    const move = screen.getByRole('button', { name: /^Move to another day/ }) as HTMLButtonElement;
    expect(move.disabled).toBe(true);
    expect((screen.getByRole('button', { name: /^Shorten/ }) as HTMLButtonElement).disabled).toBe(
      false,
    );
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
        pendingTreadmill={[
          { planId: 'p1', plannedId: CRUISE, sessionId: CRUISE, date: '2026-11-26', effort: 8 },
        ]}
      />,
    );
    expect(screen.queryByRole('dialog', { name: 'Log run' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    const pressed = (group: string, name: string) =>
      within(within(dialog).getByRole('group', { name: group }))
        .getByRole('button', { name })
        .getAttribute('aria-pressed');
    expect(pressed('Where you ran', 'Treadmill')).toBe('true');
    expect(pressed('Effort', '8')).toBe('true');
  });

  it('takes the speeds of a treadmill run done before its planned day', () => {
    render(
      <Workout
        plan={benchmark}
        date="2026-11-25"
        id={CRUISE}
        {...props}
        today="2026-11-25"
        pendingTreadmill={[
          { planId: 'p1', plannedId: CRUISE, sessionId: CRUISE, date: '2026-11-25', effort: 8 },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    expect(screen.getByRole('dialog', { name: 'Log run' })).toBeTruthy();
  });

  it('saves the log through onLog', () => {
    const onLog = vi.fn<(entry: SessionLog) => void>();
    render(<Workout plan={benchmark} date="2026-12-01" id={CRUISE} {...props} onLog={onLog} />);
    fireEvent.click(screen.getByRole('button', { name: 'Log run' }));
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: '6' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(onLog.mock.calls[0]?.[0]).toMatchObject({ sessionId: CRUISE, effort: 6 });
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
        runs={[recorded('w0'), recorded('w1')]}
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
        runs={[recorded('w0')]}
      />,
    );
    expect(screen.queryByRole('link', { name: 'View run' })).toBeNull();
  });

  it('logs a pending treadmill run with the watch run’s id', () => {
    const onLog = vi.fn<(entry: SessionLog) => void>();
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        onLog={onLog}
        pendingTreadmill={[
          {
            planId: 'p1',
            plannedId: CRUISE,
            sessionId: CRUISE,
            date: '2026-11-26',
            workoutId: 'w1',
            effort: 8,
          },
        ]}
        runs={[recorded('w1')]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onLog.mock.calls[0]?.[0]).toMatchObject({ sessionId: CRUISE, runId: 'w1' });
  });

  it('logs a pending treadmill run without a run id when its record was not kept', () => {
    const onLog = vi.fn<(entry: SessionLog) => void>();
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        onLog={onLog}
        pendingTreadmill={[
          {
            planId: 'p1',
            plannedId: CRUISE,
            sessionId: CRUISE,
            date: '2026-11-26',
            workoutId: 'w1',
            effort: 8,
          },
        ]}
        runs={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add your treadmill speeds' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onLog.mock.calls[0]?.[0]).toMatchObject({ sessionId: CRUISE });
    expect(onLog.mock.calls[0]?.[0]).not.toHaveProperty('runId');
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

describe('Workout linking a run', () => {
  const CRUISE = '2026-11-26-run-1';
  const AHEAD = '2026-12-12-run-1';
  const LINK = 'Link a run';
  const runOn = (id: string, date: IsoDate, more: Partial<RunSummary> = {}): RunSummary => ({
    ...recorded(id),
    date,
    ...more,
  });
  const cruiseDay = runOn('w1', '2026-11-26');
  const logged = (entry: Omit<SessionLog, 'sessionId' | 'date'>): Plan => ({
    ...benchmark,
    log: [{ sessionId: CRUISE, date: '2026-11-26', ...entry }],
  });
  const open = (more: Partial<ComponentProps<typeof Workout>> = {}) =>
    render(
      <Workout
        plan={benchmark}
        date="2026-12-01"
        id={CRUISE}
        {...props}
        runs={[cruiseDay]}
        counted={more.runs ?? [cruiseDay]}
        {...more}
      />,
    );
  const linkButton = () => screen.queryByRole('button', { name: LINK });
  const openSheet = () => {
    fireEvent.click(screen.getByRole('button', { name: LINK }));
    return screen.getByRole('dialog', { name: LINK });
  };
  const rows = (sheet: HTMLElement) =>
    within(within(sheet).getByRole('list'))
      .getAllByRole('button')
      .map((b) => b.textContent);

  it('offers the runs beside Log run by day, time and distance: same day, its week, then the next', () => {
    open({
      runs: [
        runOn('w2', '2026-11-24', { distanceM: 6200, movingS: 2400 }),
        cruiseDay,
        runOn('w3', '2026-11-26', {
          distanceM: 5100,
          source: { bundleId: 'com.strava.run', app: 'Strava' },
        }),
        runOn('w4', '2026-12-01'),
        runOn('w5', '2026-12-07'),
      ],
    });
    expect(screen.getByRole('button', { name: 'Log run' })).toBeTruthy();
    expect(rows(openSheet())).toEqual([
      'Thu 26 Nov 27:30 5.00\u00a0km',
      'Thu 26 Nov 27:30 · Strava 5.10\u00a0km',
      'Tue 24 Nov 40:00 6.20\u00a0km',
      'Tue 1 Dec 27:30 5.00\u00a0km',
    ]);
  });

  it('links the tapped run and stays on the page when the session keeps its day', () => {
    const onLink = vi.fn((link: RunLinkRequest) => link.sessionId);
    const go = vi.fn();
    open({ onLink, go });
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Thu 26 Nov/ }));
    expect(onLink).toHaveBeenCalledExactlyOnceWith({ runId: 'w1', sessionId: CRUISE });
    expect(go).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('follows a session the link moved, in place of this page', () => {
    const go = vi.fn();
    open({ onLink: () => '2026-11-27-run-1', go, runs: [runOn('w1', '2026-11-27')] });
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Fri 27 Nov/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith(
      { name: 'workout', id: '2026-11-27-run-1' },
      '2026-12-01',
      { replace: true },
    );
  });

  it('asks for the speeds of an indoor run before it links', () => {
    const onLink = vi.fn((link: RunLinkRequest) => link.sessionId);
    open({ onLink, runs: [{ ...cruiseDay, location: 'indoor' }] });
    fireEvent.click(within(openSheet()).getByRole('button', { name: /^Thu 26 Nov/ }));
    expect(onLink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onLink.mock.calls[0]?.[0]).toMatchObject({ runId: 'w1', treadmill: { effort: 6 } });
  });

  it('offers a run beside a log made by hand', () => {
    open({ plan: logged({ status: 'done', where: 'outdoors' }) });
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(linkButton()).toBeTruthy();
  });

  it('offers a run on an open session still ahead, without Log run', () => {
    open({ id: AHEAD, runs: [runOn('w1', '2026-12-11')] });
    expect(screen.queryByRole('button', { name: 'Log run' })).toBeNull();
    expect(rows(openSheet())).toEqual(['Fri 11 Dec 27:30 5.00\u00a0km']);
  });

  it('shows the log of a session still ahead with its run, without Edit', () => {
    const entry = { status: 'done', where: 'outdoors', effort: 6, runId: 'w1' } as const;
    open({
      id: AHEAD,
      plan: { ...benchmark, log: [{ sessionId: AHEAD, date: '2026-12-12', ...entry }] },
      runs: [runOn('w1', '2026-12-10')],
    });
    expect(screen.getByText('Done · outdoors · effort 6')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View run' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  const waits = { planId: 'p1', date: '2026-11-26' };
  it.each<[string, Partial<ComponentProps<typeof Workout>>]>([
    ['no run in the weeks around it', { runs: [runOn('w1', '2026-12-07')] }],
    ['a run that is taken', { takenRunIds: new Set(['w1']) }],
    ['a copy that is not counted', { counted: [] }],
    [
      'a session that waits for its treadmill speeds',
      {
        pendingTreadmill: [{ ...waits, plannedId: CRUISE, sessionId: CRUISE, workoutId: 'w9' }],
      },
    ],
    ['a skipped session', { plan: logged({ status: 'skipped', skipReason: 'ill' }) }],
    ['a log with a run', { plan: logged({ status: 'done', where: 'outdoors', runId: 'w0' }) }],
    ['a read-only plan', { readOnly: { back: '#/plan' } }],
  ])('offers nothing for %s', (_, more) => {
    open(more);
    expect(screen.getByRole('region', { name: 'Steps' })).toBeTruthy();
    expect(linkButton()).toBeNull();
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
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parkrun\n5\u00a0km');
    expect(kicker()).toBe('Tune-up');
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
    const { propose, proposed } = proposing(tuned(5000), '2026-12-19');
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
    const [proposal] = proposed.mock.calls[0] as [Proposal, string];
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
    expect(
      within(sheet).getByRole('button', { name: '10\u00a0km' }).getAttribute('aria-pressed'),
    ).toBe('true');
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
    expect(screen.getByText(`Your result: ${text.format.raceTime(2970)}`)).toBeTruthy();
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

  it('says Race day above the race of today, as only Today speaks as the plan', () => {
    showRace(race.date);
    expect(kicker()).toBe('Race day');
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
  const showTrial = (today: IsoDate, propose: Propose = vi.fn()) =>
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
    const { propose, proposed } = proposing(plan, trial.date);
    showTrial(trial.date, propose);
    fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '23:40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    const [proposal] = proposed.mock.calls[0] as [Proposal, string];
    const req = proposal.proposed.request;
    expect(req.kind === 'race' && req.fitness.results[0]?.source).toBe('timeTrial');
  });

  describe('with a linked run', () => {
    const linked: Plan = {
      ...plan,
      log: [
        {
          sessionId: trial.id,
          date: trial.date,
          status: 'done',
          where: 'outdoors',
          runId: 'w1',
        },
      ],
    };
    const withBest: RunSummary = {
      ...recorded('w1'),
      date: trial.date,
      hasTrack: true,
      distanceM: 7000,
      movingS: 2300,
      bests: [
        { distanceM: 1000, timeS: 270 },
        { distanceM: 5000, timeS: 1439.7 },
      ],
    };
    const showLinked = (run: RunSummary, today: IsoDate, propose: Propose = vi.fn()) =>
      render(
        <Workout
          plan={linked}
          date={trial.date}
          id={trial.id}
          {...props}
          today={today}
          runs={[run]}
          propose={propose}
        />,
      );
    const openResult = (run: RunSummary, propose?: Propose) => {
      showLinked(run, trial.date, propose);
      fireEvent.click(screen.getByRole('button', { name: 'Add your result' }));
    };
    const time = () => screen.getByLabelText('Time') as HTMLInputElement;
    const preview = () =>
      screen.getByRole('button', { name: 'Preview change' }) as HTMLButtonElement;

    it('offers no Add your result while its day is still ahead', () => {
      showLinked(withBest, addDays(trial.date, -1));
      expect(screen.getByRole('link', { name: 'View run' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Add your result' })).toBeNull();
    });

    it('opens with the best 5K of the run, ready to preview as a time trial', () => {
      const { propose, proposed } = proposing(linked, trial.date);
      openResult(withBest, propose);
      expect(time().value).toBe('24:00');
      expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe(trial.date);
      expect(preview().disabled).toBe(false);
      fireEvent.click(preview());
      const [proposal] = proposed.mock.calls[0] as [Proposal, string];
      const req = proposal.proposed.request;
      expect(req.kind === 'race' && req.fitness.results[0]).toMatchObject({
        distanceM: 5000,
        timeS: 1440,
        date: trial.date,
        source: 'timeTrial',
      });
    });

    it.each<[string, Partial<RunSummary>]>([
      ['is shorter than 5 km', { bests: [{ distanceM: 1000, timeS: 270 }] }],
      ['was indoors', { location: 'indoor' }],
      ['is faster than a person can run', { movingS: 600 }],
    ])('opens without a time when the run %s', (_, more) => {
      openResult({ ...withBest, ...more });
      expect(time().value).toBe('');
      expect(preview().disabled).toBe(true);
    });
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
      screen.getByText('Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.'),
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
      screen.queryByText('Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.'),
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
    expect(screen.getByText(/^Done ·/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Edit|Log run|More)$/ })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Where you run' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to Past plan' }).getAttribute('href')).toBe(back);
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

  it('a past workout that was never logged has no empty panel', () => {
    const run = intervals();
    const { container } = render(
      <Workout
        plan={benchmark}
        date="2027-03-01"
        id={run.id}
        {...props}
        today="2027-03-01"
        readOnly={{ back }}
      />,
    );
    const panels = [...container.querySelectorAll('.panel')];
    expect(panels.length).toBeGreaterThan(0);
    expect(panels.filter((panel) => panel.childElementCount === 0)).toEqual([]);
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
      screen.queryByText('Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.'),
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
    expect(
      screen.getByRole('heading', { level: 1, name: "This session isn't in this plan." }),
    ).toBeTruthy();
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
    expect(screen.getByRole('link', { name: 'Back to Past plan' }).getAttribute('href')).toBe(back);
  });
});

describe('Workout in miles', () => {
  it('shows a run and the race in miles', () => {
    const { rerender } = renderInMiles(
      <WithIndoor plan={benchmark} date="2026-12-01" id={intervals().id} {...props} />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/\n\d+(\.\d)?\smi$/);
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByText(/\/mi$/).length).toBeGreaterThan(0);
    expectNoKm();
    fireEvent.click(screen.getByRole('button', { name: 'Treadmill' }));
    expect(within(steps).getAllByText(/mph$/).length).toBeGreaterThan(0);
    expectNoKm();
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    rerender(<WithIndoor plan={benchmark} date={race.date} id={race.id} {...props} />);
    expect(figures()).toContain('Distance 6.2 mi');
    expectNoKm();
  });

  it('gives the length of an unnamed race once when its name holds it', () => {
    const plan = customRacePlan();
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    renderInMiles(<Workout plan={plan} date={race.date} id={race.id} {...props} />);
    expect(title()).toBe('9.3\u00a0mi race');
    expect(figures().some((f) => f?.startsWith('Distance'))).toBe(false);
    expectNoKm();
  });
});

describe('Workout hero', () => {
  const CRUISE = '2026-11-26-run-1';
  const cruise = sessions.find((s): s is RunSession => s.id === CRUISE);
  if (!cruise) throw new Error('expected the cruise session');
  const name = `${text.runName(cruise.nameId)}\n${unbroken(text.plan.session.size(cruise, 'km'))}`;
  const open = (over: Partial<ComponentProps<typeof Workout>> = {}) =>
    render(
      <Workout
        plan={benchmark}
        date={cruise.date}
        id={CRUISE}
        {...props}
        today={cruise.date}
        {...over}
      />,
    );
  const logged = (entry: Partial<SessionLog>): Plan =>
    logSession(
      benchmark,
      { sessionId: CRUISE, date: cruise.date, status: 'done', ...entry },
      cruise.date,
    );

  it('holds Back, the date, More, the name with its size, the purpose, the shape and figures', () => {
    open();
    const inHero = within(hero());
    expect(inHero.getByRole('link', { name: 'Back to Today' })).toBeTruthy();
    expect(inHero.getByText('Thu 26 Nov 2026')).toBeTruthy();
    expect(inHero.getByRole('button', { name: 'More' })).toBeTruthy();
    expect(kicker()).toBe('Threshold');
    expect(title()).toBe(name);
    expect(inHero.getByText(purposeText(cruise))).toBeTruthy();
    expect(inHero.getByRole('img', { name: /^Effort shape/ })).toBeTruthy();
    expect(figures()[0]).toMatch(/^Time about \d+ min$/);
    expect(figures()[1]).toMatch(/^Pace .*\/km$/);
    expect(hero().style.background).toBe('var(--fill-4)');
  });

  it('shows what was recorded for a done run, in its colour', () => {
    open({ plan: logged({ where: 'outdoors', runId: 'w1' }), runs: [recorded('w1')] });
    expect(kicker()).toBe('Done');
    expect(title()).toBe(`${text.runName(cruise.nameId)}\n5.00\u00a0km`);
    expect(figures()).toEqual(['Time 27:30', 'Pace 5:30 /km']);
    expect(hero().style.background).toBe('var(--fill-4)');
  });

  it('shows a skipped run without colour, with its reason, and the purpose under Why', () => {
    open({ plan: logged({ status: 'skipped', skipReason: 'tiredOrSore' }) });
    expect(kicker()).toBe('Skipped');
    expect(title()).toBe(name);
    expect(within(hero()).getByText('Tired or sore')).toBeTruthy();
    expect(within(hero()).queryByRole('img')).toBeNull();
    expect(figures()).toEqual([]);
    expect(hero().style.background).toBe('');
    expect(whyItems()[0]).toBe(purposeText(cruise));
  });

  it('says a run that waits for its treadmill speeds is recorded, without a watch line', () => {
    open({
      pendingTreadmill: [
        { planId: 'p1', plannedId: CRUISE, sessionId: CRUISE, date: cruise.date, effort: 8 },
      ],
      watch: { kind: 'denied' },
    });
    expect(kicker()).toBe('Recorded');
    expect(hero().querySelector('.hero-kicker svg')).toBeNull();
    expect(screen.queryByText(/Connected Apps/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add your treadmill speeds' })).toBeTruthy();
  });

  it('shows the race without a shape, with where its fitness comes from under it', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(race.id);
    expect(within(hero()).queryByRole('img')).toBeNull();
    expect(hero().style.background).toBe('var(--fill-5)');
    const fitness = screen.getByRole('region', { name: 'Fitness today' });
    expect(within(fitness).getByText(/^From /)).toBeTruthy();
  });

  it('colours and names an easy run with strides as Easy, but keeps its hard steps', () => {
    const plan = fixturePlans.baseOpenEnded;
    const run = sessionsOn(plan, '2026-12-14')[0];
    if (run?.kind !== 'run') throw new Error('expected a run');
    expect(run.templateId).toBe('easy-strides');
    render(<Workout plan={plan} date={run.date} id={run.id} {...props} today={run.date} />);
    expect(kicker()).toBe('Easy');
    expect(hero().style.background).toBe('var(--fill-2)');
    expect(figures()).toContain('Pace no faster than 6:17 /km');
    const steps = screen.getByRole('region', { name: 'Steps' });
    expect(within(steps).getAllByText('Hard').length).toBeGreaterThan(0);
  });

  it('judges the coming time trial against the real today, not the race’s date', () => {
    const trial = sessions.find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k');
    const race = raceSession(benchmark);
    if (!trial || !race) throw new Error('expected a time trial and a race');
    const at = (today: IsoDate) => (
      <Workout plan={benchmark} date={race.date} id={race.id} {...props} today={today} />
    );
    const { rerender } = render(at(trial.date));
    expect(screen.getByText(/^Time trial on .+ will check it$/)).toBeTruthy();
    rerender(at(addDays(trial.date, 1)));
    expect(screen.queryByText(/will check it$/)).toBeNull();
  });

  it('gives the length of a marathon beside its name', () => {
    const plan = fixturePlans.marathon315;
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    render(<Workout plan={plan} date={race.date} id={race.id} {...props} />);
    expect(title()).toBe('Marathon');
    expect(figures()).toContain('Distance 42.2 km');
  });

  it('shows the checklist of a strength session in a panel under a hero without colour', () => {
    const strength = sessionsOn(benchmark, '2026-12-16').find((s) => s.kind === 'strength');
    if (strength?.kind !== 'strength') throw new Error('expected strength');
    show(strength.id);
    expect(kicker()).toBe('Strength');
    expect(title()).toMatch(/^(Upper|Lower|Full) body$|^Core$/);
    expect(hero().style.background).toBe('');
    const items = strengthChecklist(benchmark, strength.id);
    const list = screen.getByText(/^Warm up: 5 min/).closest('ul');
    expect(list?.querySelectorAll('li')).toHaveLength(items.length + 1);
    expect(list?.closest('.panel')).toBeTruthy();
    expect(hero().contains(list)).toBe(false);
  });

  it('keeps More for a time trial with no day left to move to, for Hot day', () => {
    const trial = '2026-12-17';
    const at = { date: trial, id: `${trial}-run-1`, today: trial };
    open(at);
    expect(moveButton()).toBeTruthy();
    cleanup();
    open({ ...at, until: trial });
    expect(moveButton()).toBeTruthy();
  });

  it('puts the app-wide warnings under the hero', () => {
    const notices = <p role="status">Not saved</p>;
    open({ notices });
    const order = hero().compareDocumentPosition(screen.getByRole('status'));
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hero().contains(screen.getByRole('status'))).toBe(false);
    cleanup();
    open({ id: 'nope', notices });
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('names a walked warm-up as a walk', () => {
    const plan = fixturePlans.runWalkFirstTimer;
    const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('expected a run');
    expect(run.warmup?.kind).toBe('walk');
    render(<Workout plan={plan} date={run.date} id={run.id} {...props} today={run.date} />);
    const row = screen.getByRole('heading', { level: 2, name: 'Warm-up' }).closest('.step');
    expect(row?.textContent).toContain('Walk 5 min');
  });
});

describe('Workout for a planned activity', () => {
  const DAY = '2026-12-18';
  const plan = withActivity(benchmark, { date: DAY, type: 'hike', minutes: 180, effort: 5 }, TODAY);
  const hike = sessionsOn(plan, DAY).find((s) => s.kind === 'activity');
  if (!hike) throw new Error('expected a planned hike');
  const page = (over: Partial<ComponentProps<typeof Workout>> = {}) => {
    const { propose, proposed } = proposing(plan, over.today ?? TODAY);
    const go = vi.fn();
    render(
      <Workout
        {...props}
        plan={plan}
        date={DAY}
        id={hike.id}
        propose={propose}
        go={go}
        {...over}
      />,
    );
    return { propose: proposed, go };
  };
  const remove = () => screen.queryByRole('button', { name: /^Remove hike/ });

  it('shows the hike as on Today, with its reason once and no way to move or shorten it', () => {
    page();
    expect(title()).toBe('Hike');
    expect(kicker()).toBe('Planned activity');
    expect(figures()).toEqual(['Time 3 h', 'Effort Hard']);
    expect(hero().style.background).toBe('');
    expect(
      within(hero()).getByText(
        explain({ code: 'PLANNED_ACTIVITY', params: { type: 'hike' } }, 'km'),
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Why this session' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.queryByRole('button', { name: /^(Move|Shorten)/ })).toBeNull();
    expect(screen.queryByText(/Watch/)).toBeNull();
  });

  it('Remove proposes removing it, and goes to its day once applied', () => {
    const { propose, go } = page();
    expect(remove()?.textContent).toContain('Runs moved for it stay where they are');
    fireEvent.click(remove() as HTMLElement);
    expect(propose).toHaveBeenCalledWith(
      removeActivity(plan, hike.id, TODAY),
      'Remove hike',
      expect.any(Function),
    );
    const afterApply = propose.mock.calls[0]?.[2] as (p: Plan) => void;
    afterApply(plan);
    expect(go).toHaveBeenCalledWith({ name: 'today' }, DAY, { replace: true });
  });

  it('offers no Remove for a past activity or in a read-only plan', () => {
    page({ today: addDays(DAY, 1) });
    expect(remove()).toBeNull();
    cleanup();
    page({ readOnly: { back: '#/past/x' } });
    expect(remove()).toBeNull();
  });

  it('says done once a hike is logged that day', () => {
    const logged = {
      id: 'h',
      source: { bundleId: 'com.apple.health.test' },
      start: `${DAY}T08:00:00.000Z`,
      end: `${DAY}T11:00:00.000Z`,
      date: DAY,
      type: 'hike',
      durationS: 10800,
    } as const;
    page({ today: DAY, activities: [logged] });
    expect(kicker()).toBe('Planned activity · done');
  });
});

describe('Workout with a start time', () => {
  const RUN = '2026-12-12-run-1';
  const RACE = '2027-01-24-race-1';
  const open = (over: Partial<ComponentProps<typeof Workout>> = {}) => {
    const onStartTime = vi.fn();
    render(
      <Workout
        {...props}
        plan={benchmark}
        date={TODAY}
        id={RUN}
        onStartTime={onStartTime}
        {...over}
      />,
    );
    return { onStartTime };
  };
  const openSheet = () => {
    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    fireEvent.click(screen.getByRole('button', { name: /^Start time/ }));
    return within(screen.getByRole('dialog', { name: 'Start time' }));
  };

  it('has the time in the date line, and only the date without one', () => {
    open();
    expect(within(hero()).getByText('Sat 12 Dec 2026')).toBeTruthy();
    cleanup();
    open({ startTimes: { [RUN]: '18:00' } });
    expect(within(hero()).getByText('Sat 12 Dec 2026 · 18:00')).toBeTruthy();
    expect(kicker()).not.toContain('18:00');
  });

  it('sets a time from More, without a preview', () => {
    const { onStartTime } = open();
    const sheet = openSheet();
    fireEvent.change(sheet.getByLabelText('Time'), { target: { value: '18:00' } });
    fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
    expect(onStartTime.mock.calls).toEqual([[RUN, '18:00']]);
    expect(props.propose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('removes the time of a race', () => {
    const { onStartTime } = open({ id: RACE, startTimes: { [RACE]: '09:30' } });
    const sheet = openSheet();
    expect((sheet.getByLabelText('Time') as HTMLInputElement).value).toBe('09:30');
    fireEvent.click(sheet.getByRole('button', { name: 'Remove the time' }));
    expect(onStartTime.mock.calls).toEqual([[RACE, undefined]]);
  });

  it('keeps the time of a logged run off the page', () => {
    const plan = logSession(
      benchmark,
      { sessionId: RUN, date: '2026-12-12', status: 'done' },
      '2026-12-12',
    );
    open({ plan, today: '2026-12-12', startTimes: { [RUN]: '18:00' } });
    expect(screen.queryByText(/18:00/)).toBeNull();
    expect(moveButton()).toBeNull();
  });

  it('keeps the time of a run that waits for its treadmill speeds off the page', () => {
    open({
      today: '2026-12-12',
      startTimes: { [RUN]: '18:00' },
      pendingTreadmill: [
        { planId: 'p1', plannedId: RUN, sessionId: RUN, date: '2026-12-12', effort: 8 },
      ],
    });
    expect(kicker()).toBe('Recorded');
    expect(within(hero()).getByText('Sat 12 Dec 2026')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();
  });

  it('keeps the time of an activity that is done off the page, and lets it be set', () => {
    const day = '2026-12-19';
    const plan = withActivity(benchmark, { date: day, type: 'yoga', minutes: 30 }, TODAY);
    const yoga = sessionsOn(plan, day).find((s) => s.kind === 'activity');
    const done = {
      id: 'a1',
      source: { bundleId: 'com.apple.health.test' },
      start: '2026-12-19T07:00:00.000Z',
      end: '2026-12-19T08:00:00.000Z',
      date: '2026-12-19',
      type: 'yoga' as const,
      durationS: 3600,
    };
    open({
      plan,
      id: yoga?.id ?? '',
      today: day,
      activities: [done],
      startTimes: { [yoga?.id ?? '']: '20:00' },
    });
    expect(kicker()).toBe('Planned activity · done');
    expect(within(hero()).getByText('Sat 19 Dec 2026')).toBeTruthy();
    expect(openSheet().getByRole('button', { name: 'Remove the time' })).toBeTruthy();
  });

  it('keeps the time of a race with a result off the page', () => {
    const date = '2027-01-24';
    const raceResult = { distanceM: 10_000, timeS: 3000, date };
    open({ id: RACE, today: date, raceResult, startTimes: { [RACE]: '09:30' } });
    expect(screen.queryByText(/09:30/)).toBeNull();
  });

  it('keeps the time of a missed run on the page', () => {
    open({ today: '2026-12-13', startTimes: { [RUN]: '18:00' } });
    expect(within(hero()).getByText('Sat 12 Dec 2026 · 18:00')).toBeTruthy();
  });
});
