import { textFor, unbroken } from '@plansays/text';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
  InvalidRequestError,
  hrSummary,
  logSession,
  personalRecords,
  summarize,
  timeInZones,
  unitSplits,
} from '@plansays/engine';
import type {
  IsoDate,
  PersonalRecords,
  Plan,
  ResolvedZones,
  RunRecord,
  RunSession,
  RunSummary,
  SessionLog,
} from '@plansays/engine';
import { vi } from 'vitest';
import type { OnLink } from '../components/LinkSheet';
import { toHash } from '../lib/route';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { expectTableRoles } from '../test/table';
import { RunRoute, RunScreen } from './RunScreen';
import type { PendingTreadmill } from '../lib/import/importState';
import type { TrackState } from '../lib/useRunTrack';

const text = textFor('en');

const tempo = runFixture as RunRecord;
const DATE = '2026-12-13';
const ZONES: ResolvedZones = {
  maxHr: 190,
  maxHrFrom: 'set',
  limits: [124, 154, 169, 184],
  limitsFrom: 'max',
};

const RECORDS = '#/records?date=2026-12-15';

// What a page needs to link its run, for tests that don't
const linking = {
  pendingTreadmill: [],
  takenRunIds: new Set<string>(),
  copies: new Set<string>(),
  onLink: vi.fn(),
  onUnlink: vi.fn(),
};

const show = (
  run: RunRecord = tempo,
  {
    zones = ZONES,
    plan,
    records,
    onDelete = vi.fn(async () => undefined),
    track = { kind: 'ready', track: run.track },
    ...links
  }: {
    zones?: ResolvedZones | null;
    plan?: Plan;
    records?: PersonalRecords<RunSummary>;
    onDelete?: () => Promise<void>;
    track?: TrackState;
    pendingTreadmill?: PendingTreadmill[];
    takenRunIds?: ReadonlySet<string>;
    copies?: ReadonlySet<string>;
    onLink?: OnLink;
    onUnlink?: (runId: string) => void;
    until?: IsoDate;
  } = {},
) =>
  render(
    <RunScreen
      run={summarize(run)}
      track={track}
      zones={zones ?? undefined}
      date={DATE}
      onDelete={onDelete}
      {...linking}
      {...links}
      {...(plan !== undefined && { plan })}
      {...(records !== undefined && { records })}
    />,
  );

const stat = (label: string) => {
  const [figure] = screen.getAllByText(label, { selector: '.figure-label' });
  return figure?.closest('.figure')?.textContent;
};

const withoutHr = (run: RunRecord): RunRecord => ({
  ...run,
  track: run.track.map(({ t, d }) => ({ t, d })),
});

const region = (name: string) => screen.getByRole('region', { name });

// A plan whose first run has a done log linked to the fixture run
const linkedPlan = (): Plan => {
  const { benchmark } = fixturePlans;
  const session = benchmark.weeks
    .flatMap((w) => w.sessions)
    .find((s): s is RunSession => s.kind === 'run');
  if (!session) throw new Error('expected a run');
  return logSession(
    benchmark,
    {
      sessionId: session.id,
      date: session.date,
      status: 'done',
      where: 'outdoors',
      effort: 8,
      runId: tempo.id,
    },
    DATE,
  );
};

describe('RunScreen', () => {
  it('shows name, date, place and the figures', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Split tempo' })).toBeTruthy();
    expect(screen.getByText('Thu 10 Dec · Outdoor')).toBeTruthy();
    expect(stat('Distance')).toBe('Distance 5.00 km');
    expect(stat('Time')).toBe('Time 27:30');
    expect(stat('Avg pace')).toBe('Avg pace 5:30 /km');
    expect(stat('Avg HR')).toBe(`Avg HR ${hrSummary(tempo.track)?.avg} bpm`);
    expect(screen.getByText('Workout')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Activity' }).getAttribute('href')).toBe(
      toHash({ name: 'activity' }, DATE),
    );
  });

  it('says when a run was indoors', () => {
    show({ ...tempo, location: 'indoor' });
    expect(screen.getByText('Thu 10 Dec · Indoor')).toBeTruthy();
  });

  it('shows the planned shape under the figures', () => {
    const { planned } = tempo;
    if (!planned) throw new Error('fixture has a snapshot');
    show({
      ...tempo,
      planned: {
        ...planned,
        shape: [
          { weight: 600, effort: 2, rest: false },
          { weight: 600, effort: 4, rest: false },
        ],
      },
    });
    const shape = screen.getByRole('img', { name: 'Effort shape: easy, threshold' });
    expect(shape.previousElementSibling?.textContent).toBe('Planned');
  });

  it('shows no planned shape for a planned run saved without one', () => {
    show();
    expect(screen.queryByText('Planned')).toBeNull();
    expect(screen.queryByRole('img', { name: /effort shape/i })).toBeNull();
  });

  it('links back to the screen it was opened from', () => {
    history.replaceState({ index: 1, from: RECORDS }, '');
    show();
    expect(screen.getByRole('link', { name: 'Back to Records' }).getAttribute('href')).toBe(
      RECORDS,
    );
    expect(screen.queryByRole('link', { name: 'Back to Activity' })).toBeNull();
  });

  it('links back to the screen it was opened from when the run is no longer here', () => {
    history.replaceState({ index: 1, from: RECORDS }, '');
    render(<RunRoute run={undefined} zones={ZONES} date={DATE} onDelete={vi.fn()} {...linking} />);
    expect(screen.getByText('This run is no longer here.').closest('.panel')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Records' }).getAttribute('href')).toBe(
      RECORDS,
    );
  });

  it('calls a run without a snapshot Run and shows no planned shape or reps', () => {
    const free = structuredClone(tempo);
    delete (free as { planned?: unknown }).planned;
    show(free);
    expect(screen.getByRole('heading', { level: 1, name: 'Run' })).toBeTruthy();
    expect(screen.queryByText(/^Planned/)).toBeNull();
    expect(screen.queryByRole('img', { name: /effort shape/i })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Plan vs actual' })).toBeNull();
  });

  it('lists each rep with its pace, target range and in range / fast / slow', () => {
    const planned = tempo.planned;
    if (!planned) throw new Error('fixture has a snapshot');
    const band = { minKph: 11.4, maxKph: 12 };
    show({
      ...tempo,
      planned: {
        ...planned,
        reps: [{ band, kph: 11.7 }, { band, kph: 12.5 }, { band, kph: 10.9 }, { band }],
      },
    });
    const table = within(region('Plan vs actual')).getByRole('table');
    expectTableRoles(table);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => [...r.querySelectorAll('td, th')].map((c) => c.textContent))).toEqual([
      ['Rep 1', '5:08', '5:00–5:16', 'in range'],
      ['Rep 2', '4:48', '5:00–5:16', 'fast'],
      ['Rep 3', '5:30', '5:00–5:16', 'slow'],
      ['Rep 4', '–', '5:00–5:16', ''],
    ]);
    expect(rows.map((r) => r.querySelector('.row-check') !== null)).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('hides the reps when none has a speed', () => {
    const { planned } = tempo;
    if (!planned) throw new Error('fixture has a snapshot');
    const band = { minKph: 11.4, maxKph: 12 };
    show({ ...tempo, planned: { ...planned, reps: [{ band }, { band }] } });
    expect(screen.queryByRole('region', { name: 'Plan vs actual' })).toBeNull();
  });

  it('shows km splits with ± and heart rate for an outdoor run', () => {
    show();
    const splits = unitSplits(tempo.track, 'km');
    const rows = within(region('Splits')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(splits.length);
    const [first, second] = splits;
    if (!first || !second) throw new Error('expected two splits');
    const cells = (i: number) =>
      [...(rows[i]?.querySelectorAll('td, th') ?? [])].map((c) => c.textContent);
    const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    expect(cells(0)).toEqual(['1', mmss(first.paceS), '', String(first.avgHr)]);
    const delta = second.paceS - first.paceS;
    const sign = delta < 0 ? '−' : delta > 0 ? '+' : '±';
    expect(cells(1)).toEqual([
      '2',
      mmss(second.paceS),
      `${sign}${mmss(Math.abs(delta))}`,
      String(second.avgHr),
    ]);
  });

  it('labels a last partial km with its distance', () => {
    const track = tempo.track.filter((p) => p.d <= 1450);
    show({ ...tempo, track });
    const rows = within(region('Splits')).getAllByRole('row').slice(1);
    const lastM = (track.at(-1)?.d ?? 0) - 1000;
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual([
      '1',
      (lastM / 1000).toFixed(2),
    ]);
  });

  it('labels a last split that rounds to a whole km with its number', () => {
    const track = [
      { t: 0, d: 0 },
      { t: 300, d: 1000 },
      { t: 600, d: 1999.9999 },
    ];
    show({ ...tempo, track });
    const rows = within(region('Splits')).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('th')?.textContent)).toEqual(['1', '2']);
  });

  it('hides splits for an indoor run', () => {
    show({ ...tempo, location: 'indoor' });
    expect(screen.queryByRole('region', { name: 'Splits' })).toBeNull();
  });

  it('lists the best efforts after the splits, shortest first', () => {
    show();
    const bests = summarize(tempo).bests;
    expect(bests.map((b) => b.distanceM)).toEqual([1000, 1609.344, 5000]);
    const rows = within(region('Best efforts')).getAllByRole('listitem');
    expect(rows.map((r) => r.querySelector('.row-title')?.textContent)).toEqual([
      '1K',
      '1\u00a0mile',
      '5K',
    ]);
    expect(rows.map((r) => r.querySelector('.row-value')?.textContent)).toEqual(
      bests.map((b) => text.format.raceTime(b.timeS)),
    );
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf('Best efforts')).toBe(headings.indexOf('Splits') + 1);
  });

  it('says which best efforts are your records', () => {
    const summary = summarize(tempo);
    const faster1k: RunSummary = {
      ...summary,
      id: 'other',
      date: '2026-11-01',
      bests: [{ distanceM: 1000, timeS: 200 }],
    };
    show(tempo, { records: personalRecords([summary, faster1k]) });
    const subs = within(region('Best efforts'))
      .getAllByRole('listitem')
      .map((r) => r.querySelector('.row-sub')?.textContent ?? null);
    expect(subs).toEqual([null, 'Your record', 'Your record']);
  });

  it('marks no record without records', () => {
    show();
    expect(within(region('Best efforts')).queryByText('Your record')).toBeNull();
  });

  it('has no best efforts for a run too short for any', () => {
    show({ ...tempo, track: tempo.track.filter((p) => p.d < 900) });
    expect(screen.queryByRole('region', { name: 'Best efforts' })).toBeNull();
  });

  it('shows an indoor run’s best efforts from the watch’s distance, never as records', () => {
    const indoor: RunRecord = { ...tempo, location: 'indoor' };
    const summary = summarize(indoor);
    show(indoor, { records: personalRecords([summary]) });
    const bests = region('Best efforts');
    expect(
      within(bests)
        .getAllByRole('listitem')
        .map((r) => r.querySelector('.row-title')?.textContent),
    ).toEqual(['1K', '1\u00a0mile', '5K']);
    expect(within(bests).queryByText('Your record')).toBeNull();
    expect(
      within(bests).getByText(
        "The distance comes from your watch, so these don't count as records.",
      ),
    ).toBeTruthy();
  });

  it('shows no indoor best efforts while the track loads', () => {
    show({ ...tempo, location: 'indoor' }, { track: { kind: 'loading' } });
    expect(screen.queryByRole('region', { name: 'Best efforts' })).toBeNull();
  });

  it('has no note about the watch on an outdoor run', () => {
    show();
    expect(within(region('Best efforts')).queryByText(/watch's distance/)).toBeNull();
  });

  it('draws the heart rate chart with average and max', () => {
    show();
    const hr = region('Heart rate');
    const summary = hrSummary(tempo.track);
    expect(within(hr).getByRole('img', { name: /heart rate over distance/i })).toBeTruthy();
    expect(within(hr).getByText(`${summary?.avg}`)).toBeTruthy();
    expect(within(hr).getByText(`${summary?.max}`)).toBeTruthy();
  });

  it('shows the average and max heart rate as figures', () => {
    show();
    const figures = [...region('Heart rate').querySelectorAll('.figure')];
    const { avg, max } = hrSummary(tempo.track) ?? {};
    expect(figures.map((f) => f.textContent)).toEqual([`Avg ${avg} bpm`, `Max ${max} bpm`]);
  });

  it('draws the heart rate over time for an indoor run', () => {
    show({ ...tempo, location: 'indoor' });
    expect(
      within(region('Heart rate')).getByRole('img', { name: /heart rate over time/i }),
    ).toBeTruthy();
  });

  it('has no heart rate chart or zone bar without heart rate', () => {
    show(withoutHr(tempo));
    expect(screen.queryByRole('region', { name: 'Heart rate' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Heart rate zones' })).toBeNull();
    expect(screen.queryByText('Avg HR')).toBeNull();
  });

  it('shows minutes and percentage per zone', () => {
    show();
    const zones = region('Heart rate zones');
    const seconds = timeInZones(tempo.track, ZONES.limits);
    const total = seconds.reduce((a, b) => a + b, 0);
    const items = within(zones)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toHaveLength(5);
    seconds.forEach((s, i) => {
      const mm = `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
      expect(items[i]).toBe(`Z${i + 1}Zone ${i + 1}${mm}${Math.round((s / total) * 100)}%`);
    });
    // The list says what the bar shows
    expect(zones.querySelector('.zone-bar')).toBeTruthy();
    expect(within(zones).queryByRole('img')).toBeNull();
    expect(within(zones).getByRole('link', { name: 'Edit zones' }).getAttribute('href')).toBe(
      toHash({ name: 'zones' }, DATE),
    );
  });

  it('offers "Set your max heart rate" without zones, linking to #/zones', () => {
    show(tempo, { zones: null });
    const zones = region('Heart rate zones');
    expect(within(zones).queryByRole('img')).toBeNull();
    expect(
      within(zones).getByRole('link', { name: 'Set your max heart rate' }).getAttribute('href'),
    ).toBe(toHash({ name: 'zones' }, DATE));
  });

  it('shows the climb and descent Health recorded', () => {
    show({ ...tempo, ascentM: 120, descentM: 118 });
    expect(stat('Climb')).toBe('Climb 120 m');
    expect(stat('Descent')).toBe('Descent 118 m');
  });

  it('shows climbing in feet in miles', () => {
    renderInMiles(
      <RunScreen
        run={summarize({ ...tempo, ascentM: 120, descentM: 118 })}
        track={{ kind: 'loading' }}
        zones={ZONES}
        date={DATE}
        onDelete={vi.fn()}
        {...linking}
      />,
    );
    expect(stat('Climb')).toBe('Climb 394 ft');
    expect(stat('Descent')).toBe('Descent 387 ft');
  });

  it('shows only the climbing the run has', () => {
    const { unmount } = show({ ...tempo, descentM: 40 });
    expect(stat('Descent')).toBe('Descent 40 m');
    expect(screen.queryByText('Climb')).toBeNull();
    unmount();
    show({ ...tempo, ascentM: 0 });
    expect(stat('Climb')).toBe('Climb 0 m');
    expect(screen.queryByText('Descent')).toBeNull();
  });

  it('shows no climbing for a run without it', () => {
    show();
    expect(screen.queryByText('Climb')).toBeNull();
    expect(screen.queryByText('Descent')).toBeNull();
  });

  it('shows the effort when the run has one', () => {
    show();
    expect(stat('Effort')).toBe('Effort 6 /10');
  });

  it('shows no effort when neither the run nor a linked log has one', () => {
    const noEffort = structuredClone(tempo);
    delete (noEffort as { effort?: unknown }).effort;
    show(noEffort);
    expect(screen.queryByText('Effort')).toBeNull();
  });

  it('shows the effort of the log linked to the run over the run’s own', () => {
    show(tempo, { plan: linkedPlan() });
    expect(stat('Effort')).toBe('Effort 8 /10');
  });

  it('says the session stays done when deleting a run a done log links to', () => {
    show(tempo, { plan: linkedPlan() });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    expect(
      screen.getByText('Its track and heart rate are removed. The session stays done.'),
    ).toBeTruthy();
  });

  it('mentions no session when deleting a run no log links to', () => {
    show(tempo, { plan: fixturePlans.benchmark });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    expect(screen.getByText('Its track and heart rate are removed.')).toBeTruthy();
    expect(screen.queryByText(/session stays done/)).toBeNull();
  });

  it('deletes the run after confirming in a sheet', () => {
    const confirm = vi.fn();
    vi.stubGlobal('confirm', confirm);
    const onDelete = vi.fn(async () => undefined);
    show(tempo, { onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    expect(onDelete).not.toHaveBeenCalled();
    const sheet = screen.getByRole('dialog', { name: 'Delete this run?' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('keeps the run when the sheet is cancelled', () => {
    const onDelete = vi.fn(async () => undefined);
    show(tempo, { onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('shows the figures, the source and Delete while the track loads, then the splits', () => {
    const { rerender } = show(tempo, { track: { kind: 'loading' } });
    expect(stat('Distance')).toBe('Distance 5.00 km');
    expect(stat('Time')).toBe('Time 27:30');
    expect(screen.getByText('Source')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete run' })).toBeTruthy();
    expect(screen.queryByText("This run's details couldn't be read.")).toBeNull();
    for (const name of ['Splits', 'Heart rate', 'Heart rate zones'])
      expect(screen.queryByRole('region', { name })).toBeNull();
    rerender(
      <RunScreen
        run={summarize(tempo)}
        track={{ kind: 'ready', track: tempo.track }}
        zones={ZONES}
        date={DATE}
        onDelete={async () => undefined}
        {...linking}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Splits' })).toBeTruthy();
  });

  it("says the details couldn't be read when the track is unreadable", () => {
    show(tempo, { track: { kind: 'unreadable' } });
    expect(screen.getByText("This run's details couldn't be read.").closest('.panel')).toBeTruthy();
    expect(stat('Distance')).toBe('Distance 5.00 km');
    expect(screen.queryByRole('region', { name: 'Splits' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete run' })).toBeTruthy();
  });

  it('names the source app', () => {
    show({ ...tempo, source: { bundleId: 'com.runna.app', app: 'Runna' } });
    expect(screen.getByText('Source').closest('.row')?.textContent).toBe('Source  Runna');
  });

  it('shows distance, pace and splits in miles', () => {
    renderInMiles(
      <RunScreen
        run={summarize(tempo)}
        track={{ kind: 'ready', track: tempo.track }}
        zones={ZONES}
        date={DATE}
        onDelete={vi.fn()}
        {...linking}
      />,
    );
    expect(stat('Distance')).toBe('Distance 3.11 mi');
    expect(stat('Avg pace')).toBe('Avg pace 8:51 /mi');
    const rows = within(region('Splits')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(unitSplits(tempo.track, 'mi').length);
    expect(within(region('Splits')).getByRole('columnheader', { name: 'Mile' })).toBeTruthy();
    expectNoKm();
  });

  it('shows a run averaging 7:30 a mile as 7:30', () => {
    renderInMiles(
      <RunScreen
        run={{ ...summarize(tempo), distanceM: 3 * 1609.344, movingS: 1350 }}
        track={{ kind: 'loading' }}
        zones={ZONES}
        date={DATE}
        onDelete={vi.fn()}
        {...linking}
      />,
    );
    expect(stat('Avg pace')).toBe('Avg pace 7:30 /mi');
  });

  it('shows rep paces and their range per mile', () => {
    const { planned } = tempo;
    if (!planned) throw new Error('fixture has a snapshot');
    const reps = [{ band: { minKph: 11.4, maxKph: 12 }, kph: 12 }];
    renderInMiles(
      <RunScreen
        run={summarize({ ...tempo, planned: { ...planned, reps } })}
        track={{ kind: 'loading' }}
        zones={ZONES}
        date={DATE}
        onDelete={vi.fn()}
        {...linking}
      />,
    );
    expect(within(region('Plan vs actual')).getAllByRole('row')[1]?.textContent).toBe(
      'Rep 18:038:03–8:28in range',
    );
  });
});

describe('RunScreen linking', () => {
  const { benchmark } = fixturePlans;
  const CRUISE = '2026-11-26-run-1';
  // The Thursday of a week with open runs
  const run: RunRecord = (() => {
    const free = structuredClone(tempo);
    delete (free as { planned?: unknown }).planned;
    return { ...free, id: 'w1', date: '2026-11-26' };
  })();
  const session = (id: string): RunSession => {
    const s = benchmark.weeks.flatMap((w) => w.sessions).find((x) => x.id === id);
    if (s?.kind !== 'run') throw new Error(`expected run ${id}`);
    return s;
  };
  const runsFrom = (first: IsoDate, last: IsoDate) =>
    benchmark.weeks
      .flatMap((w) => w.sessions)
      .filter((s): s is RunSession => s.kind === 'run' && s.date >= first && s.date <= last);
  const weekRuns = runsFrom('2026-11-23', '2026-11-29');
  const nextWeekRuns = runsFrom('2026-11-30', '2026-12-06');
  const linkedTo = (over: Partial<SessionLog> = {}): Plan =>
    logSession(
      benchmark,
      {
        sessionId: CRUISE,
        date: '2026-11-26',
        status: 'done',
        where: 'outdoors',
        runId: 'w1',
        ...over,
      },
      DATE,
    );
  const LINK = 'Link to a planned run';
  const offer = () => screen.queryByRole('button', { name: LINK });
  const offered = () => {
    fireEvent.click(screen.getByRole('button', { name: LINK }));
    const list = within(screen.getByRole('dialog', { name: LINK })).getByRole('list');
    return within(list).getAllByRole('button');
  };

  it('offers the same day first, then its week, then the week after', () => {
    show(run, { plan: benchmark });
    const rows = offered();
    const inOrder = [
      session(CRUISE),
      ...weekRuns.filter((s) => s.id !== CRUISE),
      ...nextWeekRuns,
    ].map((s) => text.format.date(s.date, 'weekdayShort'));
    expect(rows).toHaveLength(inOrder.length);
    for (const [i, day] of inOrder.entries()) expect(rows[i]?.textContent).toContain(day);
    expect(rows[0]?.textContent).toBe(
      `${text.runName(session(CRUISE).nameId)} Thu 26 Nov ${unbroken(text.plan.session.size(session(CRUISE), 'km'))}`,
    );
  });

  it('offers no session after the day the next plan takes over', () => {
    show(run, { plan: benchmark, until: '2026-11-30' });
    const days = offered().map((b) => b.textContent);
    expect(days).toHaveLength(weekRuns.length + 1);
    expect(days.at(-1)).toContain('Mon 30 Nov');
  });

  it('links the run to the tapped session and closes the sheet', () => {
    const onLink = vi.fn();
    show(run, { plan: benchmark, onLink });
    const [first] = offered();
    if (!first) throw new Error('expected a session');
    fireEvent.click(first);
    expect(onLink).toHaveBeenCalledExactlyOnceWith({ runId: 'w1', sessionId: CRUISE });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers nothing without a plan or without a run to link to in the weeks around it', () => {
    const { unmount } = show(run);
    expect(offer()).toBeNull();
    unmount();
    show({ ...run, date: '2026-06-01' }, { plan: benchmark });
    expect(offer()).toBeNull();
  });

  it('offers nothing for a run that is linked already', () => {
    show(run, { plan: linkedTo() });
    expect(offer()).toBeNull();
  });

  it('unlinks the other recording of the run, the one that is linked', () => {
    const onUnlink = vi.fn();
    show(
      { ...run, id: 'w2' },
      {
        plan: linkedTo(),
        onUnlink,
        takenRunIds: new Set(['w1', 'w2']),
        copies: new Set(['w1', 'w2']),
      },
    );
    expect(offer()).toBeNull();
    const sheet = openUnlink();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Unlink' }));
    expect(onUnlink).toHaveBeenCalledExactlyOnceWith('w1');
  });

  it('says a delete keeps the log only of the recording that is linked', () => {
    show({ ...run, id: 'w2' }, { plan: linkedTo(), copies: new Set(['w1', 'w2']) });
    fireEvent.click(screen.getByRole('button', { name: text.progress.run.delete.open }));
    expect(screen.getByText(unbroken(text.progress.run.delete.body(false)))).toBeTruthy();
  });

  it('offers nothing, and nothing to unlink, for a run that is taken', () => {
    show(run, { plan: benchmark, takenRunIds: new Set(['w1']) });
    expect(offer()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
  });

  const pending = (workoutId: string): PendingTreadmill => ({
    planId: 'p1',
    plannedId: CRUISE,
    date: '2026-11-26',
    workoutId,
    sessionId: CRUISE,
  });

  it('leaves out a session whose own run waits for its treadmill speeds', () => {
    show(run, { plan: benchmark, pendingTreadmill: [pending('w2')] });
    const texts = offered().map((b) => b.textContent);
    expect(texts).toHaveLength(weekRuns.length - 1 + nextWeekRuns.length);
    expect(texts.some((t) => t?.includes('Thu 26 Nov'))).toBe(false);
  });

  const unlinkName = `Unlink from ${text.runName(session(CRUISE).nameId)}`;
  const openUnlink = () => {
    fireEvent.click(screen.getByRole('button', { name: unlinkName }));
    return screen.getByRole('dialog', { name: 'Unlink this run?' });
  };

  it('has nothing to unlink for a run no log points at', () => {
    show(run, { plan: benchmark });
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
  });

  it('unlinks after confirming, and says the session opens again', () => {
    const onUnlink = vi.fn();
    show(run, { plan: linkedTo(), onUnlink });
    const sheet = openUnlink();
    expect(
      within(sheet).getByText(
        `${text.runName(session(CRUISE).nameId)} will be open again. The run stays in Activity.`,
      ),
    ).toBeTruthy();
    expect(onUnlink).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Unlink' }));
    expect(onUnlink).toHaveBeenCalledExactlyOnceWith('w1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says the log stays when the run was attached to a log made by hand', () => {
    show(run, { plan: linkedTo({ runAttached: true }) });
    expect(
      within(openUnlink()).getByText(
        `${text.runName(session(CRUISE).nameId)} stays done, with the log you made. The run stays in Activity.`,
      ),
    ).toBeTruthy();
  });

  it('keeps the link when unlinking is cancelled', () => {
    const onUnlink = vi.fn();
    show(run, { plan: linkedTo(), onUnlink });
    fireEvent.click(within(openUnlink()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onUnlink).not.toHaveBeenCalled();
  });

  it('shows why the run could not be unlinked and keeps the sheet open', () => {
    const onUnlink = vi.fn(() => {
      throw new InvalidRequestError('runId', 'is not linked to a session of the plan', {
        code: 'run-not-linked',
      });
    });
    show(run, { plan: linkedTo(), onUnlink });
    const sheet = openUnlink();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Unlink' }));
    expect(within(sheet).getByRole('alert').textContent).toBe(
      "This run isn't linked to a session of your plan.",
    );
  });

  // The page while the plan changes underneath, as with a sync
  const changing = (plan: Plan) => {
    const screenFor = (p: Plan) => (
      <RunScreen
        run={summarize(run)}
        track={{ kind: 'loading' }}
        zones={ZONES}
        date={DATE}
        onDelete={async () => undefined}
        {...linking}
        plan={p}
      />
    );
    const { rerender } = render(screenFor(plan));
    return (p: Plan) => rerender(screenFor(p));
  };

  it('closes the unlink sheet for good when the link goes away', () => {
    const change = changing(linkedTo());
    openUnlink();
    change(benchmark);
    expect(screen.queryByRole('dialog')).toBeNull();
    change(linkedTo());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the unlink sheet when the run gets linked to another session', () => {
    const other = weekRuns.find((s) => s.id !== CRUISE) as RunSession;
    const change = changing(linkedTo());
    openUnlink();
    change(linkedTo({ sessionId: other.id, date: other.date }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the link list for good when the run gets linked', () => {
    const change = changing(benchmark);
    offered();
    change(linkedTo());
    expect(screen.queryByRole('dialog')).toBeNull();
    change(benchmark);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('RunRoute', () => {
  const run = { ...summarize(tempo), hasTrack: false };
  const title = () => screen.getByRole('heading', { level: 1 }).textContent;
  const GONE = 'This run is no longer here.';

  // onDelete ends with finish
  const open = (plan?: Plan, shown: RunSummary = run) => {
    let finish: () => void = () => undefined;
    const props = {
      ...linking,
      zones: ZONES,
      date: DATE,
      onDelete: () => new Promise<void>((resolve) => (finish = resolve)),
    };
    const { rerender, unmount } = render(
      <RunRoute run={shown} {...props} {...(plan && { plan })} />,
    );
    return {
      unmount,
      confirmDelete: () => {
        fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      },
      finish: () => act(async () => finish()),
      runGoes: () => rerender(<RunRoute run={undefined} {...props} />),
    };
  };

  it('keeps showing the run until the page has changed', async () => {
    const { confirmDelete, finish, runGoes } = open(linkedPlan());
    confirmDelete();
    runGoes();
    expect(title()).toBe('Split tempo');
    await finish();
    expect(title()).toBe('Split tempo');
    // The log no longer points at the run, but its effort stays as well
    expect(stat('Effort')).toBe('Effort 8 /10');
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it('offers neither Link nor Unlink while the run is deleted', () => {
    const { benchmark } = fixturePlans;
    const first = benchmark.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    for (const [plan, name] of [
      [linkedPlan(), /^Unlink from/],
      [benchmark, /^Link to/],
    ] as const) {
      const { confirmDelete, unmount } = open(plan, { ...run, date: first?.date ?? run.date });
      expect(screen.getByRole('button', { name })).toBeTruthy();
      confirmDelete();
      expect(screen.queryByRole('button', { name: /^(Unlink from|Link to)/ })).toBeNull();
      unmount();
    }
  });

  it('keeps the run shown when a second delete is confirmed after the run is gone', async () => {
    const { confirmDelete, finish, runGoes } = open(linkedPlan());
    confirmDelete();
    runGoes();
    confirmDelete();
    expect(title()).toBe('Split tempo');
    await finish();
    expect(screen.queryByText(GONE)).toBeNull();
  });

  it('says a run that goes away by itself is no longer here', () => {
    const { runGoes } = open();
    runGoes();
    expect(screen.getByText(GONE).closest('.panel')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Activity' })).toBeTruthy();
  });
});
