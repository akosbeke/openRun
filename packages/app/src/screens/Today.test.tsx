import { fireEvent, render, screen, within } from '@testing-library/react';
import { generatePlan, logSession, strengthChecklist } from '@openrun/engine';
import type { IsoDate, Plan, TuneUpSession } from '@openrun/engine';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import {
  addDays,
  localToday,
  nextRunAfter,
  planRange,
  raceSession,
  sessionsOn,
} from '../lib/dates';
import { formatRaceTime } from '../lib/format';
import { headline, strengthItemText } from '../lib/session';
import { toHash } from '../lib/route';
import type { WatchState } from '../lib/watch/sync';
import { expectNoKm, renderInMiles } from '../test/miles';
import { customRacePlan, fixturePlans, withTreadmillLogs, withTuneUp } from '../test/plans';
import { Today } from './Today';

const benchmark = fixturePlans.benchmark;

const show = (date: IsoDate, plan: Plan = benchmark, importFailedAt?: string) => {
  const go = vi.fn();
  render(
    <Today
      plan={plan}
      date={date}
      today={date}
      pendingIds={[]}
      go={go}
      propose={vi.fn()}
      update={vi.fn()}
      watch={{ kind: 'idle' }}
      onTurnOn={vi.fn()}
      importSettled
      {...(importFailedAt !== undefined && { importFailedAt })}
    />,
  );
  return go;
};

describe('Today on a tune-up day', () => {
  const tuned = withTuneUp(
    benchmark,
    { date: '2026-11-28', distanceM: 5000, name: 'Parkrun' },
    '2026-11-23',
  );
  const tuneUp = sessionsOn(tuned, '2026-11-28').find(
    (s): s is TuneUpSession => s.kind === 'tuneUp',
  );
  if (!tuneUp) throw new Error('expected a tune-up on 2026-11-28');

  it('shows the tune-up like a race, with a link to its details', () => {
    show('2026-11-28', tuned);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parkrun');
    expect(screen.getByText('Tune-up')).toBeTruthy();
    expect(screen.getByText('Distance').parentElement?.textContent).toBe('Distance5 km');
    expect(screen.getByText('Predicted').parentElement?.textContent).toBe(
      `Predicted ${formatRaceTime(tuneUp.targetTimeS)}`,
    );
    const link = screen.getByRole('link', { name: 'Full details' });
    expect(link.getAttribute('href')).toBe(
      toHash({ name: 'workout', id: tuneUp.id }, '2026-11-28'),
    );
  });

  it('names the tune-up as the next session on the rest day before it', () => {
    show('2026-11-27', tuned);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Rest. Tomorrow: Parkrun, 5 km.',
    );
  });
});

describe('Today', () => {
  it('shows a pace suggestion above the day content', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [4, 4, 6]);
    render(
      <Today
        plan={plan}
        date={today}
        today={today}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />,
    );
    const card = screen.getByText(/^Your last sessions look easier than planned\./);
    const title = screen.getByRole('heading', { level: 1 });
    expect(card.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no pace suggestion without logged sessions', () => {
    show('2026-11-26');
    expect(screen.queryByText(/^Your last sessions/)).toBeNull();
  });

  it('shows a run day with its pace, a link to the workout and the strength below', () => {
    show('2026-11-26');
    const run = sessionsOn(benchmark, '2026-11-26').find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run on 2026-11-26');
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.textContent).toMatch(/^Cruise kilometres/);
    expect(screen.getByText(/\/km$/)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Full workout' });
    expect(link.getAttribute('href')).toBe(toHash({ name: 'workout', id: run.id }, '2026-11-26'));
    const strength = screen.getByText(/^Strength · lower/);
    expect(link.compareDocumentPosition(strength) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('makes the strength block the main content on a strength-only day', () => {
    show('2026-11-25');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Strength, upper body.');
    expect(screen.getByText(/^Strength · upper/)).toBeTruthy();
    expect(screen.queryByText(/^Rest\./)).toBeNull();
  });

  it('lists the derived strength items and the session length', () => {
    show('2026-11-25');
    const s = sessionsOn(benchmark, '2026-11-25').find((x) => x.kind === 'strength');
    if (!s || s.kind !== 'strength') throw new Error('expected strength on 2026-11-25');
    for (const item of strengthChecklist(benchmark, s.id)) {
      expect(screen.getByText(strengthItemText(item))).toBeTruthy();
    }
    expect(screen.getByText(new RegExp(`${s.minutes} min$`))).toBeTruthy();
  });

  it('links each strength session to its detail page', () => {
    show('2026-11-26');
    const strength = sessionsOn(benchmark, '2026-11-26').find((s) => s.kind === 'strength');
    if (!strength) throw new Error('expected strength on 2026-11-26');
    expect(screen.getByRole('link', { name: 'Details' }).getAttribute('href')).toBe(
      toHash({ name: 'workout', id: strength.id }, '2026-11-26'),
    );
  });

  it('names tomorrow’s run on a rest day before it', () => {
    show('2026-11-27');
    const next = nextRunAfter(benchmark, '2026-11-27');
    if (!next) throw new Error('expected a next run');
    const text = `Rest. Tomorrow: ${headline(next, benchmark.request, 'km').slice(0, -1)}.`;
    expect(text).toBe('Rest. Tomorrow: Structured fartlek, 6.1 km.');
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('names the weekday of the next run when it is not tomorrow', () => {
    const { start, end } = planRange(benchmark);
    let rest: IsoDate | undefined;
    for (let d = start; d <= end && !rest; d = addDays(d, 1)) {
      const next = nextRunAfter(benchmark, d);
      if (sessionsOn(benchmark, d).length === 0 && next && next.date > addDays(d, 1)) rest = d;
    }
    if (!rest) throw new Error('expected a rest day two or more days before a run');
    show(rest);
    expect(screen.getByText('Rest.')).toBeTruthy();
    expect(screen.getByText(/^Next: (Mon|Tue|Wed|Thu|Fri|Sat|Sun) .+\.$/)).toBeTruthy();
  });

  it('shows the race name, distance and target time on race day', () => {
    const race = raceSession(benchmark);
    if (!race) throw new Error('expected a race');
    show(race.date);
    expect(screen.getByText(formatRaceTime(race.targetTimeS))).toBeTruthy();
    expect(screen.getByText('Distance').nextElementSibling?.textContent).toBe('10 km');
    expect(screen.getByRole('link', { name: 'Full details' }).getAttribute('href')).toBe(
      toHash({ name: 'workout', id: race.id }, race.date),
    );
  });

  it('judges the time-trial line against the real today, not the viewed date', () => {
    const trial = benchmark.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k');
    const race = raceSession(benchmark);
    if (!trial || !race) throw new Error('expected a time trial and a race');
    render(
      <Today
        plan={benchmark}
        date={race.date}
        today={trial.date}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />,
    );
    expect(screen.getByText(/^Time trial on .+ will check it$/)).toBeTruthy();
  });

  it('shows a race name that looks like HTML as literal text', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, name: '<b>Fut</b>' } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    const { container } = render(
      <Today
        plan={plan}
        date={race.date}
        today={race.date}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('<b>Fut</b>');
    expect(container.querySelector('b')).toBeNull();
  });

  it('falls back to the distance on race day when the race name is empty', () => {
    const request = benchmark.request;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, name: '' } });
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    show(race.date, plan);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('10 km race');
  });

  it('offers a race-day jump only when the plan has a race', () => {
    const go = show('2026-11-26');
    fireEvent.click(screen.getByRole('button', { name: 'Race day' }));
    expect(go).toHaveBeenCalledWith({ name: 'today' }, '2027-01-24');
    render(
      <Today
        plan={fixturePlans.baseOpenEnded}
        date="2026-12-15"
        today="2026-12-15"
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Race day' })).toHaveLength(1);
  });

  it('says when the date is outside the plan and jumps to its start', () => {
    const go = show('2026-11-01');
    expect(screen.getByText(/^Outside this plan \(.+ – .+\)\.$/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Go to plan start' }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-23');
  });

  it('moves one day with the previous and next buttons', () => {
    const go = show('2026-11-01');
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-02');
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-10-31');
    fireEvent.click(screen.getByRole('button', { name: 'Plan start' }));
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-23');
  });

  it('goes to a picked date and ignores an empty one', () => {
    const go = show('2026-11-26');
    const input = screen.getByLabelText('Date');
    fireEvent.change(input, { target: { value: '2026-12-03' } });
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-12-03');
    go.mockClear();
    fireEvent.change(input, { target: { value: '' } });
    expect(go).not.toHaveBeenCalled();
  });

  it('links the Plans button to the picker with the current date', () => {
    show('2026-11-26');
    expect(screen.getByRole('link', { name: 'Plans' }).getAttribute('href')).toBe(
      toHash({ name: 'plans' }, '2026-11-26'),
    );
  });

  it('links the profile button to Settings with the current date', () => {
    show('2026-11-26');
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
      toHash({ name: 'settings' }, '2026-11-26'),
    );
  });

  it('shows the viewed week Monday to Sunday and jumps to a tapped day', () => {
    const go = show('2026-11-26');
    const strip = screen.getByRole('group', { name: 'Week' });
    const days = within(strip).getAllByRole('button');
    expect(days.map((d) => d.getAttribute('aria-label'))).toEqual([
      'Mon 23 Nov 2026',
      'Tue 24 Nov 2026',
      'Wed 25 Nov 2026',
      'Thu 26 Nov 2026',
      'Fri 27 Nov 2026',
      'Sat 28 Nov 2026',
      'Sun 29 Nov 2026',
    ]);
    expect(days[3]?.getAttribute('aria-pressed')).toBe('true');
    expect(days[0]?.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(days[5] as HTMLElement);
    expect(go).toHaveBeenLastCalledWith({ name: 'today' }, '2026-11-28');
  });

  it('draws run shapes above strength shapes in the week strip', () => {
    show('2026-11-26');
    const thursday = screen.getByRole('button', { name: 'Thu 26 Nov 2026' });
    const labels = within(thursday)
      .getAllByRole('img')
      .map((i) => i.getAttribute('aria-label'));
    expect(labels).toHaveLength(2);
    expect(labels[0]).toMatch(/^Effort shape/);
    expect(labels[1]).toBe('Strength session');
  });

  it('marks the real today in the week strip', () => {
    const today = localToday(new Date());
    show(today);
    const marked = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-current') === 'date');
    expect(marked).toHaveLength(1);
  });
});

describe('Today watch status', () => {
  const RUN_DAY = '2026-12-01';
  const DENIED = 'Allow openRun in the Watch app: Apps › Workout › Connected Apps';
  const showWatch = (watch: WatchState, plan: Plan = benchmark, date: IsoDate = RUN_DAY) => {
    const onTurnOn = vi.fn();
    render(
      <Today
        plan={plan}
        date={date}
        today={date}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={watch}
        onTurnOn={onTurnOn}
        importSettled
      />,
    );
    return onTurnOn;
  };

  it('shows the watch line under the run', () => {
    showWatch({ kind: 'denied' });
    expect(screen.getByText(DENIED)).toBeTruthy();
  });

  it('turns sync on from the status line', () => {
    const onTurnOn = showWatch({ kind: 'off' });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(onTurnOn).toHaveBeenCalledOnce();
  });

  it('shows no watch line on the web', () => {
    showWatch({ kind: 'idle' });
    expect(screen.queryByText(DENIED)).toBeNull();
    expect(screen.queryByText(/Apple Watch/)).toBeNull();
  });

  it('shows no watch line for a logged run', () => {
    const { plan, today } = withTreadmillLogs(benchmark, [5]);
    showWatch({ kind: 'denied' }, plan, today);
    expect(screen.queryByText(DENIED)).toBeNull();
  });
});

describe('Today import failure line', () => {
  const at = '2026-12-13T13:02:00Z';
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const line = `Runs couldn't be imported (last tried ${time})`;
  const restDay = planRange(benchmark).start;

  it('shows the import failure line at the top', () => {
    const { start } = planRange(benchmark);
    const day = sessionsOn(benchmark, start).some((s) => s.kind === 'run')
      ? start
      : addDays(start, 1);
    show(day, benchmark, at);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(line);
    expect(status.parentElement?.firstElementChild).toBe(status);
  });

  it('shows it on a rest day too', () => {
    const rest = Array.from({ length: 14 }, (_, i) => addDays(restDay, i)).find(
      (d) => sessionsOn(benchmark, d).length === 0,
    );
    if (!rest) throw new Error('expected a rest day');
    show(rest, benchmark, at);
    expect(screen.getByRole('status').textContent).toBe(line);
  });

  it('is not shown without importFailedAt', () => {
    show(restDay);
    expect(screen.queryByRole('status')).toBeNull();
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
    show('2026-12-10', plan);
    expect(screen.getByText('Ease off for a few days?')).toBeTruthy();
  });

  it('shows only the skip card when runs were missed too', () => {
    const run = sessionsOn(benchmark, '2026-12-12').find((s) => s.kind === 'run');
    if (!run) throw new Error('expected a run on 2026-12-12');
    const plan = logSession(
      benchmark,
      { sessionId: run.id, date: '2026-12-12', status: 'skipped', skipReason: 'ill' },
      '2026-12-13',
    );
    show('2026-12-13', plan);
    expect(screen.getByText('Take a few days off?')).toBeTruthy();
    expect(screen.queryByText('Ease back in?')).toBeNull();
  });
});

describe('Today after missed runs', () => {
  it('I ran them opens the day of the first missed run', () => {
    const go = show('2026-12-02');
    expect(screen.getByText('You’ve missed 6 runs since Mon 23 Nov.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I ran them' }));
    expect(go).toHaveBeenCalledWith({ name: 'today' }, '2026-11-23');
  });

  it('waits for the launch Health import before offering to ease back in', () => {
    const props = {
      plan: benchmark,
      date: '2026-12-02',
      today: '2026-12-02',
      go: vi.fn(),
      pendingIds: [],
      propose: vi.fn(),
      update: vi.fn(),
      watch: { kind: 'idle' },
      onTurnOn: vi.fn(),
    } as const;
    const { rerender } = render(<Today {...props} importSettled={false} />);
    expect(screen.queryByText('Ease back in?')).toBeNull();
    rerender(<Today {...props} importSettled />);
    expect(screen.getByText('Ease back in?')).toBeTruthy();
  });
});

describe('Today cards for the next goal and the race result', () => {
  const render2 = (extra: Partial<ComponentProps<typeof Today>>) =>
    render(
      <Today
        plan={benchmark}
        date="2026-12-11"
        today="2026-12-11"
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
        {...extra}
      />,
    );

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
    render(
      <Today
        plan={base}
        next={next}
        date="2027-01-07"
        today="2027-01-05"
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />,
    );
    expect(screen.getByText(/^Outside this plan \(.+ – Tue 5 Jan 2027\)\.$/)).toBeTruthy();
  });
});

describe('Today in miles', () => {
  it('shows a run and the next run in miles', () => {
    const today = (date: IsoDate) => (
      <Today
        plan={benchmark}
        date={date}
        today={date}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />
    );
    const { rerender } = renderInMiles(today('2026-11-26'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/, \d+(\.\d)? mi\.$/);
    expect(screen.getByText(/\/mi$/)).toBeTruthy();
    expectNoKm();
    const rest = benchmark.weeks
      .flatMap((w) => w.sessions)
      .map((s) => addDays(s.date, 1))
      .find((d) => sessionsOn(benchmark, d).length === 0 && nextRunAfter(benchmark, d));
    if (rest === undefined) throw new Error('expected a rest day');
    rerender(today(rest));
    expect(screen.getByText(/^(Rest\. Tomorrow|Next): .* mi\.$/)).toBeTruthy();
    expectNoKm();
  });

  it('names an unnamed race of another length the day before it', () => {
    const plan = customRacePlan();
    const race = raceSession(plan);
    if (!race) throw new Error('expected a race');
    const shown = (date: IsoDate) => (
      <Today
        plan={plan}
        date={date}
        today={date}
        pendingIds={[]}
        go={vi.fn()}
        propose={vi.fn()}
        update={vi.fn()}
        watch={{ kind: 'idle' }}
        onTurnOn={vi.fn()}
        importSettled
      />
    );
    renderInMiles(shown(addDays(race.date, -1)));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Rest. Tomorrow: 9.3 mi race, 9.3 mi.',
    );
    expectNoKm();
  });
});
