import { fireEvent, render, screen, within } from '@testing-library/react';
import { hrSummary, logSession, summarize, timeInZones, unitSplits } from '@openrun/engine';
import type { Plan, ResolvedZones, RunRecord, RunSession } from '@openrun/engine';
import { vi } from 'vitest';
import { toHash } from '../lib/route';
import runFixture from '../test/fixtures/run.json';
import { expectNoKm, renderInMiles } from '../test/miles';
import { fixturePlans } from '../test/plans';
import { RunRoute, RunScreen } from './RunScreen';
import type { TrackState } from '../lib/useRunTrack';

const tempo = runFixture as RunRecord;
const DATE = '2026-12-13';
const ZONES: ResolvedZones = {
  maxHr: 190,
  maxHrFrom: 'set',
  limits: [124, 154, 169, 184],
  limitsFrom: 'max',
};

const ACTIVITY = { label: 'Activity', href: toHash({ name: 'activity' }, DATE) };
const RECORDS = { label: 'Records', href: '#/records?date=2026-12-15' };

const show = (
  run: RunRecord = tempo,
  {
    zones = ZONES,
    plan,
    onDelete = vi.fn(async () => true),
    track = { kind: 'ready', track: run.track },
    back = ACTIVITY,
  }: {
    zones?: ResolvedZones | null;
    plan?: Plan;
    onDelete?: () => Promise<boolean>;
    track?: TrackState;
    back?: { label: string; href: string };
  } = {},
) =>
  render(
    <RunScreen
      run={summarize(run)}
      track={track}
      zones={zones ?? undefined}
      date={DATE}
      back={back}
      onDelete={onDelete}
      {...(plan !== undefined && { plan })}
    />,
  );

const stat = (label: string) => {
  const block = screen.getByText(label, { selector: '.label' }).closest('.stat');
  if (!block) throw new Error(`no stat ${label}`);
  return block.textContent;
};

const withoutHr = (run: RunRecord): RunRecord => ({
  ...run,
  track: run.track.map(({ t, d }) => ({ t, d })),
});

const region = (name: string) => screen.getByRole('region', { name });

describe('RunScreen', () => {
  it('shows name, date, "Planned: Tempo 2-1-1" and the hero stats', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Tempo 2-1-1' })).toBeTruthy();
    expect(screen.getByText(/Thu 10 Dec/)).toBeTruthy();
    expect(screen.getByText('Planned: Tempo 2-1-1')).toBeTruthy();
    expect(stat('Distance')).toBe('Distance5.00 km');
    expect(stat('Time')).toBe('Time27:30');
    expect(stat('Avg pace')).toBe('Avg pace5:30 /km');
    expect(stat('Avg HR')).toBe(`Avg HR${hrSummary(tempo.track)?.avg} bpm`);
    expect(screen.getByText('Workout')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Activity' }).getAttribute('href')).toBe(
      toHash({ name: 'activity' }, DATE),
    );
  });

  it('links back to the given screen', () => {
    show(tempo, { back: RECORDS });
    expect(screen.getByRole('link', { name: 'Records' }).getAttribute('href')).toBe(RECORDS.href);
    expect(screen.queryByRole('link', { name: 'Activity' })).toBeNull();
  });

  it('links back to the given screen when the run is no longer here', () => {
    render(
      <RunRoute run={undefined} zones={ZONES} date={DATE} back={RECORDS} onDelete={vi.fn()} />,
    );
    expect(screen.getByText('This run is no longer here.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Records' }).getAttribute('href')).toBe(RECORDS.href);
  });

  it('calls a run without a snapshot Run and shows no planned line or reps', () => {
    const free = structuredClone(tempo);
    delete (free as { planned?: unknown }).planned;
    show(free);
    expect(screen.getByRole('heading', { level: 1, name: 'Run' })).toBeTruthy();
    expect(screen.queryByText(/^Planned:/)).toBeNull();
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
    const rows = within(region('Plan vs actual')).getAllByRole('row').slice(1);
    expect(rows.map((r) => [...r.querySelectorAll('td, th')].map((c) => c.textContent))).toEqual([
      ['Rep 1', '5:08', '5:00–5:16', '✓ in range'],
      ['Rep 2', '4:48', '5:00–5:16', 'fast'],
      ['Rep 3', '5:30', '5:00–5:16', 'slow'],
      ['Rep 4', '–', '5:00–5:16', ''],
    ]);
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

  it('draws the heart rate chart with average and max', () => {
    show();
    const hr = region('Heart rate');
    const summary = hrSummary(tempo.track);
    expect(within(hr).getByRole('img', { name: /heart rate over distance/i })).toBeTruthy();
    expect(within(hr).getByText(`${summary?.avg}`)).toBeTruthy();
    expect(within(hr).getByText(`${summary?.max}`)).toBeTruthy();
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
      expect(items[i]).toBe(`Z${i + 1}${mm}${Math.round((s / total) * 100)}%`);
    });
    expect(within(zones).getByRole('img', { name: /^Zone 1 \d+ percent/ })).toBeTruthy();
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

  it('shows the effort when the run has one', () => {
    show();
    expect(stat('Effort')).toBe('Effort6 /10');
  });

  it('shows no effort when neither the run nor a linked log has one', () => {
    const noEffort = structuredClone(tempo);
    delete (noEffort as { effort?: unknown }).effort;
    show(noEffort);
    expect(screen.queryByText('Effort')).toBeNull();
  });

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

  it('shows the effort of the log linked to the run over the run’s own', () => {
    show(tempo, { plan: linkedPlan() });
    expect(stat('Effort')).toBe('Effort8 /10');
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
    const onDelete = vi.fn(async () => true);
    show(tempo, { onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    expect(onDelete).not.toHaveBeenCalled();
    const sheet = screen.getByRole('dialog', { name: 'Delete run' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('keeps the run when the sheet is cancelled', () => {
    const onDelete = vi.fn(async () => true);
    show(tempo, { onDelete });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('says so when the run could not be deleted', async () => {
    show(tempo, { onDelete: async () => false });
    fireEvent.click(screen.getByRole('button', { name: 'Delete run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      "Couldn't delete the run on this device.",
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Tempo 2-1-1' })).toBeTruthy();
  });

  it('shows the stats while the track loads, then the splits', () => {
    const { rerender } = show(tempo, { track: { kind: 'loading' } });
    expect(stat('Distance')).toBe('Distance5.00 km');
    expect(stat('Time')).toBe('Time27:30');
    expect(screen.queryByRole('heading', { name: 'Splits' })).toBeNull();
    rerender(
      <RunScreen
        run={summarize(tempo)}
        track={{ kind: 'ready', track: tempo.track }}
        zones={ZONES}
        date={DATE}
        back={ACTIVITY}
        onDelete={async () => true}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Splits' })).toBeTruthy();
  });

  it("says the details couldn't be read when the track is unreadable", () => {
    show(tempo, { track: { kind: 'unreadable' } });
    expect(screen.getByText("This run's details couldn't be read.")).toBeTruthy();
    expect(stat('Distance')).toBe('Distance5.00 km');
    expect(screen.queryByRole('region', { name: 'Splits' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete run' })).toBeTruthy();
  });

  it('names the source app', () => {
    show({ ...tempo, source: { bundleId: 'com.runna.app', app: 'Runna' } });
    const source = screen.getByText('Source').closest('dl');
    expect(source?.querySelector('dd')?.textContent).toBe('Runna');
  });

  it('shows distance, pace and splits in miles', () => {
    renderInMiles(
      <RunScreen
        run={summarize(tempo)}
        track={{ kind: 'ready', track: tempo.track }}
        zones={ZONES}
        date={DATE}
        back={ACTIVITY}
        onDelete={vi.fn()}
      />,
    );
    expect(stat('Distance')).toBe('Distance3.11 mi');
    expect(stat('Avg pace')).toBe('Avg pace8:51 /mi');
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
        back={ACTIVITY}
        onDelete={vi.fn()}
      />,
    );
    expect(stat('Avg pace')).toBe('Avg pace7:30 /mi');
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
        back={ACTIVITY}
        onDelete={vi.fn()}
      />,
    );
    expect(within(region('Plan vs actual')).getAllByRole('row')[1]?.textContent).toBe(
      'Rep 18:038:03–8:28✓ in range',
    );
  });
});
