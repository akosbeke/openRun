import { textFor } from '@plansays/text';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlanInvariantError, logFor, logSession, pacedReps } from '@plansays/engine';
import type { DistanceUnit, Plan, RunSession, SessionLog } from '@plansays/engine';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import { TextContext } from '../lib/text';
import { renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { renderInRegion } from '../test/region';
import { LogSheet } from './LogSheet';

const text = textFor('en');

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';

function run(id: string): RunSession {
  const s = findSession(benchmark, id);
  if (s?.kind !== 'run') throw new Error(`expected run ${id}`);
  return s;
}

// 3 × 1 km at 11.4 km/h; 5 × 2 min at 12.3 km/h; an easy run with no paced reps
const CRUISE = '2026-11-26-run-1';
const FARTLEK = '2026-11-28-run-1';
const EASY = '2026-12-01-run-1';

const open = (
  id: string,
  initialWhere: 'treadmill' | 'outdoors' = 'treadmill',
  today: string = TODAY,
  region = 'IE',
) => {
  const onSave = vi.fn<(plan: Plan) => void>();
  const onClose = vi.fn();
  renderInRegion(
    region,
    <LogSheet
      plan={benchmark}
      run={run(id)}
      initialWhere={initialWhere}
      onLog={(entry) => onSave(logSession(benchmark, entry, today))}
      onClose={onClose}
    />,
  );
  return { onSave, onClose, dialog: screen.getByRole('dialog', { name: 'Log run' }) };
};

const rows = (dialog: HTMLElement) =>
  within(dialog)
    .queryAllByRole('group')
    .filter((g) => g.getAttribute('aria-label')?.startsWith('Rep '));

const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

const pickEffort = (dialog: HTMLElement, n: number) =>
  fireEvent.click(
    within(within(dialog).getByRole('group', { name: 'Effort' })).getByRole('button', {
      name: String(n),
    }),
  );

describe('LogSheet', () => {
  it('says which day the run was planned on', () => {
    const { dialog } = open(EASY);
    within(dialog).getByRole('heading', { level: 2, name: 'Log run' });
    within(dialog).getByText('Tue 1 Dec');
  });

  it('shows speeds and their change in the numbers of the region', () => {
    const { dialog } = open(CRUISE, 'treadmill', TODAY, 'DE');
    const [first] = rows(dialog);
    if (!first) throw new Error('expected a rep row');
    fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
    expect(first.textContent).toContain('11,5\u00a0km/h');
    expect(first.textContent).toContain('+0,1');
  });

  it('treadmill rows start at the planned speed and step by 0.1', () => {
    const { dialog, onSave, onClose } = open(CRUISE);
    const reps = rows(dialog);
    expect(reps).toHaveLength(3);
    expect(reps.every((r) => r.textContent?.includes('1\u00a0km'))).toBe(true);
    expect(reps.every((r) => r.textContent?.includes('11.4\u00a0km/h'))).toBe(true);
    const first = reps[0];
    if (!first) throw new Error('expected a rep row');
    fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
    expect(first.textContent).toContain('11.5\u00a0km/h');
    expect(first.textContent).toContain('+0.1');
    pickEffort(dialog, 6);
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    if (!plan) throw new Error('expected a saved plan');
    expect(logFor(plan, CRUISE)).toEqual({
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'done',
      where: 'treadmill',
      effort: 6,
      repKph: [11.5, 11.4, 11.4],
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('labels time reps by their duration and steps down by 0.1', () => {
    const { dialog } = open(FARTLEK);
    const reps = rows(dialog);
    expect(reps).toHaveLength(5);
    expect(reps[0]?.textContent).toContain('2\u00a0min');
    const first = reps[0];
    if (!first) throw new Error('expected a rep row');
    fireEvent.click(within(first).getByRole('button', { name: 'Slower' }));
    expect(first.textContent).toContain('12.2\u00a0km/h');
    expect(first.textContent).toContain('−0.1');
  });

  it('outdoors shows no rep rows', () => {
    const { dialog, onSave } = open(CRUISE, 'outdoors');
    const outdoors = within(dialog).getByRole('button', { name: 'Outdoors' });
    expect(outdoors.getAttribute('aria-pressed')).toBe('true');
    expect(rows(dialog)).toHaveLength(0);
    pickEffort(dialog, 7);
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toEqual({
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'done',
      where: 'outdoors',
      effort: 7,
    });
  });

  const addPaces = (dialog: HTMLElement) =>
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Add your rep paces' }));

  it('outdoors takes a pace per rep once asked for, from the planned one', () => {
    const { dialog, onSave } = open(CRUISE, 'outdoors');
    addPaces(dialog);
    const reps = rows(dialog);
    expect(reps).toHaveLength(3);
    const first = reps[0];
    if (!first) throw new Error('expected a rep row');
    expect(first.textContent).toContain('5:16\u00a0/km');
    fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
    expect(first.textContent).toContain('5:13\u00a0/km');
    expect(first.textContent).toContain('−0:03');
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toEqual({
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'done',
      where: 'outdoors',
      repKph: [11.5, 11.4, 11.4],
    });
  });

  it('every press outdoors changes the pace shown, also at very fast paces', () => {
    const { dialog } = open(CRUISE, 'outdoors');
    addPaces(dialog);
    const first = rows(dialog)[0];
    if (!first) throw new Error('expected a rep row');
    const pace = () => within(first).getByRole('status').textContent;
    const seen = [pace()];
    while (pace() !== '2:24\u00a0/km') {
      fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
      expect(pace()).not.toBe(seen.at(-1));
      seen.push(pace());
    }
    fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
    expect(pace()).toBe('2:24\u00a0/km');
  });

  it('leaves the rep paces out again when the switch is turned off', () => {
    const { dialog, onSave } = open(CRUISE, 'outdoors');
    addPaces(dialog);
    addPaces(dialog);
    expect(rows(dialog)).toHaveLength(0);
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)?.repKph).toBeUndefined();
  });

  it('saves outdoor rep paces given per mile', () => {
    const onSave = vi.fn<(plan: Plan) => void>();
    renderInMiles(
      <LogSheet
        plan={benchmark}
        run={run(CRUISE)}
        initialWhere="outdoors"
        onLog={(entry) => onSave(logSession(benchmark, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    addPaces(dialog);
    const first = rows(dialog)[0];
    if (!first) throw new Error('expected a rep row');
    expect(first.textContent).toContain('/mi');
    fireEvent.click(within(first).getByRole('button', { name: 'Slower' }));
    save(dialog);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    const [plan] = onSave.mock.calls[0] ?? [];
    const log = plan && logFor(plan, CRUISE);
    expect(log?.repKph).toEqual([11.3, 11.4, 11.4]);
    expect(log?.repUnit).toBeUndefined();
  });

  it('asks for no rep paces outdoors on a run without paced reps', () => {
    const { dialog } = open(EASY, 'outdoors');
    expect(within(dialog).queryByRole('switch')).toBeNull();
  });

  it('shows no rep rows on a run without paced reps, and saves it without an effort', () => {
    const { dialog, onSave } = open(EASY);
    expect(rows(dialog)).toHaveLength(0);
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, EASY)).toEqual({
      sessionId: EASY,
      date: '2026-12-01',
      status: 'done',
      where: 'treadmill',
    });
  });

  it('effort is required for a counted session', () => {
    const { dialog, onSave } = open(CRUISE);
    save(dialog);
    expect(onSave).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert').textContent).toBe('Add your effort for this run.');
  });

  it('asks how hard the run felt, not how hard it was planned', () => {
    render(
      <TextContext.Provider value={textFor('de')}>
        <LogSheet
          plan={benchmark}
          run={run(CRUISE)}
          initialWhere="treadmill"
          onLog={vi.fn()}
          onClose={vi.fn()}
        />
      </TextContext.Provider>,
    );
    screen.getByRole('group', { name: 'Anstrengung' });
  });

  it('marks the chosen effort as pressed', () => {
    const { dialog } = open(CRUISE);
    const effort = within(dialog).getByRole('group', { name: 'Effort' });
    expect(within(effort).getAllByRole('button')).toHaveLength(10);
    pickEffort(dialog, 4);
    expect(within(effort).getByRole('button', { name: '4' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(within(effort).getByRole('button', { name: '5' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('skipping asks for a reason', () => {
    const { dialog, onSave } = open(CRUISE);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skipped' }));
    expect(rows(dialog)).toHaveLength(0);
    expect(within(dialog).queryByRole('button', { name: 'Outdoors' })).toBeNull();
    const reason = within(dialog).getByRole('group', { name: 'Reason' });
    expect(
      within(reason)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['No time', 'Ill', 'Injured', 'Tired or sore', 'Other']);
    save(dialog);
    expect(onSave).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert').textContent).toBe('Pick a reason for skipping.');
    fireEvent.click(within(reason).getByRole('button', { name: 'No time' }));
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toEqual({
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'skipped',
      skipReason: 'noTime',
    });
  });

  it('skipping as tired or sore saves that reason', () => {
    const { dialog, onSave } = open(CRUISE);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skipped' }));
    const reason = within(dialog).getByRole('group', { name: 'Reason' });
    fireEvent.click(within(reason).getByRole('button', { name: 'Tired or sore' }));
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)?.skipReason).toBe('tiredOrSore');
  });

  it('engine errors show as a message, not a crash', () => {
    const { dialog, onSave } = open(EASY, 'outdoors', '2026-11-30');
    save(dialog);
    expect(onSave).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'This run is still to come. You can log it from its day on.',
    );
  });

  it('keeps rep speeds within 3.0 to 25.0 km/h', () => {
    const { dialog } = open(CRUISE);
    const first = rows(dialog)[0];
    if (!first) throw new Error('expected a rep row');
    const faster = within(first).getByRole('button', { name: 'Faster' });
    for (let i = 0; i < 200; i++) fireEvent.click(faster);
    expect(first.textContent).toContain('25.0\u00a0km/h');
    const slower = within(first).getByRole('button', { name: 'Slower' });
    for (let i = 0; i < 300; i++) fireEvent.click(slower);
    expect(first.textContent).toContain('3.0\u00a0km/h');
  });

  it('starts from the saved log when editing', () => {
    const onSave = vi.fn();
    const plan: Plan = {
      ...benchmark,
      log: [
        {
          sessionId: CRUISE,
          date: '2026-11-26',
          status: 'done',
          where: 'treadmill',
          effort: 8,
          repKph: [11.0, 11.2, 11.4],
        },
      ],
    };
    render(
      <LogSheet
        plan={plan}
        run={run(CRUISE)}
        initialWhere="outdoors"
        onLog={(entry) => onSave(logSession(plan, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    expect(
      within(dialog).getByRole('button', { name: 'Treadmill' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(rows(dialog)[0]?.textContent).toContain('11.0\u00a0km/h');
    expect(
      within(within(dialog).getByRole('group', { name: 'Effort' }))
        .getByRole('button', { name: '8' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
  });

  describe('with recorded speeds on an outdoor log', () => {
    const recorded = pacedReps(run(CRUISE), 'km').map((r) => r.plannedKph + 0.5);
    const seeded: Plan = logSession(
      benchmark,
      {
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'outdoors',
        repKph: recorded,
      },
      TODAY,
    );
    const openSeeded = () => {
      const onSave = vi.fn<(plan: Plan) => void>();
      render(
        <LogSheet
          plan={seeded}
          run={run(CRUISE)}
          initialWhere="outdoors"
          onLog={(entry) => onSave(logSession(seeded, entry, TODAY))}
          onClose={vi.fn()}
        />,
      );
      return { onSave, dialog: screen.getByRole('dialog', { name: 'Log run' }) };
    };

    it('editing an outdoor log with recorded speeds shows and keeps them', () => {
      const { dialog, onSave } = openSeeded();
      expect(rows(dialog)).toHaveLength(3);
      pickEffort(dialog, 7);
      save(dialog);
      const [plan] = onSave.mock.calls[0] ?? [];
      expect(plan && logFor(plan, CRUISE)).toEqual({
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'outdoors',
        effort: 7,
        repKph: recorded,
      });
    });

    it('saves an outdoor log with recorded speeds without an effort', () => {
      const { dialog, onSave } = openSeeded();
      save(dialog);
      expect(within(dialog).queryByRole('alert')).toBeNull();
      const [plan] = onSave.mock.calls[0] ?? [];
      expect(plan && logFor(plan, CRUISE)?.repKph).toEqual(recorded);
    });

    it('switching a recorded log to treadmill starts the rows at the recorded speeds', () => {
      const { dialog } = openSeeded();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Treadmill' }));
      expect(rows(dialog).map((r) => r.textContent)).toEqual(
        recorded.map((kph) => expect.stringContaining(`${kph.toFixed(1)}\u00a0km/h`)),
      );
    });

    it('switching a recorded log to skipped drops the speeds', () => {
      const { dialog, onSave } = openSeeded();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Skipped' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Ill' }));
      save(dialog);
      const [plan] = onSave.mock.calls[0] ?? [];
      expect(plan && logFor(plan, CRUISE)).toEqual({
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'skipped',
        skipReason: 'ill',
      });
    });
  });

  it('a treadmill log switched to outdoors drops its typed speeds', () => {
    const typed: Plan = logSession(
      benchmark,
      {
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'treadmill',
        effort: 6,
        repKph: [11.0, 11.2, 11.4],
      },
      TODAY,
    );
    const onSave = vi.fn<(plan: Plan) => void>();
    render(
      <LogSheet
        plan={typed}
        run={run(CRUISE)}
        initialWhere="treadmill"
        onLog={(entry) => onSave(logSession(typed, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Outdoors' }));
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toEqual({
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'done',
      where: 'outdoors',
      effort: 6,
    });
  });

  it('starts from the watch effort for a pending treadmill run', () => {
    const onSave = vi.fn<(plan: Plan) => void>();
    render(
      <LogSheet
        plan={benchmark}
        run={run(CRUISE)}
        initialWhere="treadmill"
        initialEffort={7}
        onLog={(entry) => onSave(logSession(benchmark, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    const effort = within(dialog).getByRole('group', { name: 'Effort' });
    expect(within(effort).getByRole('button', { name: '7' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toMatchObject({ where: 'treadmill', effort: 7 });
  });

  it('saving a pending treadmill run writes its run id into the log', () => {
    const onSave = vi.fn<(plan: Plan) => void>();
    render(
      <LogSheet
        plan={benchmark}
        run={run(CRUISE)}
        initialWhere="treadmill"
        initialEffort={7}
        runId="w1"
        onLog={(entry) => onSave(logSession(benchmark, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    save(screen.getByRole('dialog', { name: 'Log run' }));
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toMatchObject({ where: 'treadmill', runId: 'w1' });
  });

  it('re-saving keeps the run id', () => {
    const onSave = vi.fn<(plan: Plan) => void>();
    const linked = logSession(
      benchmark,
      { sessionId: CRUISE, date: '2026-11-26', status: 'done', where: 'outdoors', runId: 'w1' },
      TODAY,
    );
    render(
      <LogSheet
        plan={linked}
        run={run(CRUISE)}
        initialWhere="outdoors"
        onLog={(entry) => onSave(logSession(linked, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    pickEffort(dialog, 5);
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).toMatchObject({ effort: 5, runId: 'w1' });
  });

  describe('with a run attached to a log made by hand', () => {
    const openAttached = () => {
      const onSave = vi.fn<(plan: Plan) => void>();
      const attached = logSession(
        benchmark,
        {
          sessionId: CRUISE,
          date: '2026-11-26',
          status: 'done',
          where: 'outdoors',
          runId: 'w1',
          runAttached: true,
        },
        TODAY,
      );
      render(
        <LogSheet
          plan={attached}
          run={run(CRUISE)}
          initialWhere="outdoors"
          onLog={(entry) => onSave(logSession(attached, entry, TODAY))}
          onClose={vi.fn()}
        />,
      );
      const dialog = screen.getByRole('dialog', { name: 'Log run' });
      const savedLog = () => {
        save(dialog);
        const [plan] = onSave.mock.calls[0] ?? [];
        return plan && logFor(plan, CRUISE);
      };
      return { dialog, savedLog };
    };

    it('re-saving keeps the run marked as attached', () => {
      const { dialog, savedLog } = openAttached();
      pickEffort(dialog, 5);
      expect(savedLog()).toMatchObject({ effort: 5, runId: 'w1', runAttached: true });
    });

    it('changing it to skipped drops the run and its mark', () => {
      const { dialog, savedLog } = openAttached();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Skipped' }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Ill' }));
      expect(savedLog()).toEqual({
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'skipped',
        skipReason: 'ill',
      });
    });
  });

  describe('when linking a run', () => {
    const openLinking = (initialEffort?: number) => {
      const onLink = vi.fn();
      const onClose = vi.fn();
      render(
        <LogSheet
          plan={benchmark}
          run={run(CRUISE)}
          initialWhere="treadmill"
          {...(initialEffort !== undefined && { initialEffort })}
          onLink={onLink}
          runDate="2026-11-24"
          onClose={onClose}
        />,
      );
      return {
        onLink,
        onClose,
        dialog: screen.getByRole('dialog', { name: text.runName(run(CRUISE).nameId) }),
      };
    };

    it('asks only for the speeds and the effort, and gives both', () => {
      const { dialog, onLink, onClose } = openLinking(7);
      expect(within(dialog).queryByRole('group', { name: 'Outcome' })).toBeNull();
      expect(within(dialog).queryByRole('group', { name: 'Where you ran' })).toBeNull();
      const [first] = rows(dialog);
      if (!first) throw new Error('expected a rep row');
      fireEvent.click(within(first).getByRole('button', { name: 'Faster' }));
      save(dialog);
      expect(onLink).toHaveBeenCalledExactlyOnceWith({ effort: 7, repKph: [11.5, 11.4, 11.4] });
      expect(onClose).toHaveBeenCalledOnce();
    });

    it('says the link cannot be made when the plan would break', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { dialog, onLink, onClose } = openLinking(7);
      onLink.mockImplementation(() => {
        throw new PlanInvariantError('week numbering', 1, 'broken');
      });
      save(dialog);
      expect(within(dialog).getByRole('alert').textContent).toBe(
        "This change can't be applied. Your plan is unchanged.",
      );
      expect(onClose).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledOnce();
      error.mockRestore();
    });

    it('asks for the effort when the run has none', () => {
      const { dialog, onLink, onClose } = openLinking();
      save(dialog);
      expect(within(dialog).getByRole('alert').textContent).toBe('Add your effort for this run.');
      expect(onLink).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  it('a skipped log carries no run id', () => {
    const onSave = vi.fn<(plan: Plan) => void>();
    render(
      <LogSheet
        plan={benchmark}
        run={run(CRUISE)}
        initialWhere="treadmill"
        runId="w1"
        onLog={(entry) => onSave(logSession(benchmark, entry, TODAY))}
        onClose={vi.fn()}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: 'Log run' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skipped' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ill' }));
    save(dialog);
    const [plan] = onSave.mock.calls[0] ?? [];
    expect(plan && logFor(plan, CRUISE)).not.toHaveProperty('runId');
  });

  describe('in miles', () => {
    const MPH = 1.609344;
    const planned = pacedReps(run(CRUISE), 'mi').map((r) => r.plannedKph);
    const inKm = [11.0, 11.2, 11.4];
    const inMph = [6.8, 7.0, 7.1].map((mph) => mph * MPH);
    const treadmill: SessionLog = {
      sessionId: CRUISE,
      date: '2026-11-26',
      status: 'done',
      where: 'treadmill',
      effort: 6,
    };

    const openIn = (unit: DistanceUnit, entry?: SessionLog) => {
      const onSave = vi.fn<(plan: Plan) => void>();
      const plan = entry ? logSession(benchmark, entry, TODAY) : benchmark;
      (unit === 'mi' ? renderInMiles : render)(
        <LogSheet
          plan={plan}
          run={run(CRUISE)}
          initialWhere="treadmill"
          onLog={(logged) => onSave(logSession(plan, logged, TODAY))}
          onClose={vi.fn()}
        />,
      );
      const dialog = screen.getByRole('dialog', { name: 'Log run' });
      const press = (rep: number, name: 'Faster' | 'Slower') => {
        const row = rows(dialog)[rep];
        if (!row) throw new Error('expected a rep row');
        fireEvent.click(within(row).getByRole('button', { name }));
      };
      const savedLog = () => {
        save(dialog);
        const [plan] = onSave.mock.calls[0] ?? [];
        if (!plan) throw new Error('expected a saved plan');
        return logFor(plan, CRUISE);
      };
      const speeds = () =>
        rows(dialog).map((r) => r.querySelector('.log-rep-speed')?.textContent ?? '');
      const deltas = () =>
        rows(dialog).map((r) => r.querySelector('.log-rep-delta')?.textContent ?? '');
      return { dialog, press, savedLog, speeds, deltas };
    };

    it('lists the reps, and reads a speed out when it changes', () => {
      const { dialog, press } = openIn('km');
      const [list] = within(dialog).getAllByRole('list');
      if (!list) throw new Error('expected a list of reps');
      expect(within(list).getAllByRole('listitem')).toHaveLength(3);
      const speed = within(list).getAllByRole('status')[0];
      const before = speed?.textContent;
      press(0, 'Faster');
      expect(speed?.textContent).not.toBe(before);
    });

    it('names the reps in metres', () => {
      openIn('mi');
      expect(screen.getAllByText('1000 m')).toHaveLength(3);
    });

    it('starts at the planned speed in mph, steps by 0.1 mph and saves the unit', () => {
      const { dialog, press, savedLog, speeds, deltas } = openIn('mi');
      expect(speeds()).toEqual(['7.1\u00a0mph', '7.1\u00a0mph', '7.1\u00a0mph']);
      expect(deltas()).toEqual(['', '', '']);
      press(0, 'Faster');
      expect(speeds()).toEqual(['7.2\u00a0mph', '7.1\u00a0mph', '7.1\u00a0mph']);
      expect(deltas()).toEqual(['+0.1', '', '']);
      pickEffort(dialog, 6);
      const log = savedLog();
      expect(log).toEqual({ ...treadmill, repKph: log?.repKph, repUnit: 'mi' });
      expect(log?.repKph?.[0]).toBeCloseTo((planned[0] ?? 0) + 0.1 * MPH, 9);
      expect(log?.repKph?.slice(1)).toEqual(planned.slice(1));
    });

    it('saves speeds left at the plan with their unit', () => {
      const { dialog, savedLog } = openIn('mi');
      pickEffort(dialog, 6);
      expect(savedLog()).toEqual({ ...treadmill, repKph: planned, repUnit: 'mi' });
    });

    it('shows a log typed in mph in km/h and keeps it as stored when no speed changes', () => {
      const entry: SessionLog = { ...treadmill, repKph: inMph, repUnit: 'mi' };
      const { dialog, savedLog, speeds, deltas } = openIn('km', entry);
      expect(speeds()).toEqual(['10.9\u00a0km/h', '11.3\u00a0km/h', '11.4\u00a0km/h']);
      expect(deltas()).toEqual(['−0.5', '−0.1', '']);
      pickEffort(dialog, 7);
      expect(savedLog()).toEqual({ ...entry, effort: 7 });
    });

    it('moves every rep of a log typed in mph to km/h on the first press', () => {
      const { press, savedLog, speeds } = openIn('km', {
        ...treadmill,
        repKph: inMph,
        repUnit: 'mi',
      });
      press(0, 'Faster');
      expect(speeds()).toEqual(['11.0\u00a0km/h', '11.3\u00a0km/h', '11.4\u00a0km/h']);
      expect(savedLog()).toEqual({ ...treadmill, repKph: [11.0, 11.3, 11.4] });
    });

    it('shows a log typed in km/h in mph and keeps it as stored when no speed changes', () => {
      const entry: SessionLog = { ...treadmill, repKph: inKm };
      const { savedLog, speeds, deltas } = openIn('mi', entry);
      expect(speeds()).toEqual(['6.8\u00a0mph', '7.0\u00a0mph', '7.1\u00a0mph']);
      expect(deltas()).toEqual(['−0.3', '−0.1', '']);
      expect(savedLog()).toEqual(entry);
    });

    it('moves every rep of a log typed in km/h to mph on the first press', () => {
      const { press, savedLog } = openIn('mi', { ...treadmill, repKph: inKm });
      press(2, 'Slower');
      const log = savedLog();
      expect(log?.repUnit).toBe('mi');
      expect(log?.repKph?.map((kph) => Number((kph / MPH).toFixed(6)))).toEqual([6.8, 7.0, 7.0]);
    });

    it('drops the speeds and their unit when the place changes to outdoors', () => {
      const { dialog, press, savedLog } = openIn('mi', {
        ...treadmill,
        repKph: inMph,
        repUnit: 'mi',
      });
      press(0, 'Faster');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Outdoors' }));
      expect(savedLog()).toEqual({ ...treadmill, where: 'outdoors' });
    });
  });
});
