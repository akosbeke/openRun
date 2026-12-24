import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PlanRequest } from '@plansays/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RestoreSummary } from '../lib/restore/merge';
import { UnitContext } from '../lib/unit';
import { fixturePlans } from '../test/plans';
import { RestoreSheet } from './RestoreSheet';

const base = fixturePlans.benchmark.request;
if (base.kind !== 'race') throw new Error('the benchmark is a race plan');
const named = (name: string, date: string): PlanRequest => ({
  ...base,
  race: { ...base.race, name, date },
});
const half = named('Half marathon', '2027-05-02');
const tenK = named('10K', '2027-03-14');

const summary = (over: Partial<RestoreSummary> = {}): RestoreSummary => ({
  plan: { kind: 'restored', request: half, end: '2027-05-02' },
  pastPlansAdded: 0,
  runsAdded: 0,
  activitiesAdded: 0,
  activitiesUnreadableHere: false,
  runsHere: 0,
  startTimesChanged: 0,
  unlogged: 0,
  unreadable: [],
  incomplete: false,
  ...over,
});

const actions = () => ({
  onExport: vi.fn(),
  onRestore: vi.fn(),
  onCancel: vi.fn(),
});

function show(
  s: RestoreSummary,
  over: Partial<Parameters<typeof RestoreSheet>[0]> = {},
  unit: 'km' | 'mi' = 'km',
) {
  const fns = actions();
  render(
    <UnitContext.Provider value={unit}>
      <RestoreSheet
        summary={s}
        restoring={false}
        exporting={false}
        exportNote={undefined}
        canExport={true}
        {...fns}
        {...over}
      />
    </UnitContext.Provider>,
  );
  return fns;
}

// The text beside a label
const line = (label: string) => {
  const term = screen.getByText(label);
  return term.nextElementSibling?.textContent;
};

afterEach(cleanup);

describe('RestoreSheet', () => {
  it('names the sheet and says when the file was saved, in local time', () => {
    show(summary({ savedAt: '2026-12-09T12:00:00.000Z' }));
    screen.getByRole('dialog', { name: 'Restore from a file' });
    screen.getByRole('heading', { name: 'Restore from a file' });
    screen.getByText('Saved Wed 9 Dec 2026');
  });

  it('shows the plan with its race date, or only the name when it is open-ended', () => {
    show(summary());
    expect(line('Your plan')).toContain('Half marathon · Sun 2 May 2027');
    cleanup();
    show(summary({ plan: { kind: 'restored', request: half } }));
    expect(line('Your plan')).toBe('Half marathon');
  });

  it('names a plan in the unit of the app', () => {
    const unnamed = { ...base, race: { ...base.race, name: '', distance: { customM: 8047 } } };
    show(summary({ plan: { kind: 'restored', request: unnamed, end: '2027-05-02' } }), {}, 'mi');
    expect(line('Your plan')).toContain('5\u00a0mi race');
    cleanup();
    show(summary({ plan: { kind: 'restored', request: unnamed, end: '2027-05-02' } }));
    expect(line('Your plan')).toContain('8\u00a0km race');
  });

  it('says where the plan here goes', () => {
    show(summary({ toPastPlans: { request: tenK, end: '2027-03-14' } }));
    expect(line('Your plan')).toContain('10K · Sun 14 Mar 2027 moves to Past plans');
    cleanup();
    show(summary({ toPastPlans: { request: tenK } }));
    expect(line('Your plan')).toContain('10K moves to Past plans');
  });

  it('says a plan in the file that cannot be read, and whether the plan here stays', () => {
    show(summary({ plan: { kind: 'unreadable', planHere: true } }));
    expect(line('Your plan')).toBe("The plan in this file can't be read. Your plan here stays.");
    cleanup();
    show(summary({ plan: { kind: 'unreadable', planHere: false } }));
    expect(line('Your plan')).toBe("The plan in this file can't be read.");
  });

  it('says a file has no plan, and whether the plan here stays', () => {
    show(summary({ plan: { kind: 'none', planHere: true } }));
    expect(line('Your plan')).toBe('This file has no plan. Your plan here stays.');
    cleanup();
    show(summary({ plan: { kind: 'none', planHere: false } }));
    expect(line('Your plan')).toBe('This file has no plan.');
  });

  it('counts the past plans that are added, and leaves the line out for none', () => {
    show(summary({ pastPlansAdded: 2 }));
    expect(line('Past plans')).toBe('2 added');
    cleanup();
    show(summary());
    expect(screen.queryByText('Past plans')).toBeNull();
  });

  it('counts runs added and already here, and always shows the runs line', () => {
    show(summary({ runsAdded: 12, runsHere: 214 }));
    expect(line('Runs')).toBe('12 added · 214 already here');
    cleanup();
    show(summary({ runsAdded: 12 }));
    expect(line('Runs')).toBe('12 added');
    cleanup();
    show(summary());
    expect(line('Runs')).toBe('0 added');
  });

  it('counts the activities that are added, and leaves the line out for none', () => {
    show(summary({ activitiesAdded: 3 }));
    expect(line('Activities')).toBe('3 added');
    cleanup();
    show(summary());
    expect(screen.queryByText('Activities')).toBeNull();
  });

  it('says the activity list here is replaced, or can not be read when none come', () => {
    show(summary({ activitiesAdded: 3, activitiesUnreadableHere: true }));
    expect(line('Activities')).toBe("The list here can't be read and is replaced · 3 added");
    cleanup();
    show(summary({ activitiesUnreadableHere: true }));
    expect(line('Activities')).toBe("The list here can't be read");
  });

  it('names activities that cannot be read', () => {
    show(summary({ unreadable: [{ kind: 'activity', count: 2 }, { kind: 'activities' }] }));
    expect(line("Can't be read")).toBe('2 activities, the activities');
  });

  it('counts the start times here that go or change, and leaves the line out for none', () => {
    show(summary({ startTimesChanged: 2 }));
    expect(line('Start times')).toBe('2 start times here are removed or changed');
    cleanup();
    show(summary({ startTimesChanged: 1 }));
    expect(line('Start times')).toBe('1 start time here is removed or changed');
    cleanup();
    show(summary());
    expect(screen.queryByText('Start times')).toBeNull();
  });

  it('counts the runs that stay in Activity without a log', () => {
    show(summary({ unlogged: 3 }));
    expect(line('After this file was saved')).toBe(
      "3 runs stay in Activity, but aren't logged in the plan",
    );
    cleanup();
    show(summary({ unlogged: 1 }));
    expect(line('After this file was saved')).toBe(
      "1 run stays in Activity, but isn't logged in the plan",
    );
    cleanup();
    show(summary());
    expect(screen.queryByText('After this file was saved')).toBeNull();
  });

  it('counts what cannot be read by kind, in singular and plural', () => {
    show(
      summary({
        unreadable: [
          { kind: 'run', count: 1 },
          { kind: 'track' },
          { kind: 'track' },
          { kind: 'pastPlan', id: 'a' },
          { kind: 'history', count: 2 },
          { kind: 'history', count: 1, id: 'b' },
          { kind: 'log', count: 2 },
          { kind: 'nextPlan' },
          { kind: 'linedUp' },
          { kind: 'raceResult' },
          { kind: 'racePlanId' },
          { kind: 'fitness' },
          { kind: 'unit' },
          { kind: 'theme' },
          { kind: 'heartRate' },
          { kind: 'plan' },
        ],
      }),
    );
    expect(line("Can't be read")).toBe(
      '1 run, 2 tracks, 1 past plan, 3 changes, 2 log entries, the next plan, the lined-up plan, ' +
        'a race result, the fitness history, the unit, the theme, the heart-rate settings',
    );
  });

  it('says singular counts', () => {
    show(
      summary({
        unreadable: [
          { kind: 'run', count: 2 },
          { kind: 'pastPlan' },
          { kind: 'pastPlan' },
          { kind: 'history', count: 1 },
          { kind: 'log', count: 1 },
        ],
      }),
    );
    expect(line("Can't be read")).toBe('2 runs, 2 past plans, 1 change, 1 log entry');
  });

  it('names unreadable lists as a whole', () => {
    show(summary({ unreadable: [{ kind: 'runs' }, { kind: 'pastPlans' }] }));
    expect(line("Can't be read")).toBe('the runs, the past plans');
  });

  it('leaves the line out when nothing is listed for it', () => {
    show(summary({ unreadable: [{ kind: 'plan' }] }));
    expect(screen.queryByText("Can't be read")).toBeNull();
  });

  it('says when data was already missing from the file', () => {
    show(summary({ incomplete: true }));
    screen.getByText('Some data was already missing when this file was saved.');
    cleanup();
    show(summary());
    expect(screen.queryByText(/already missing/)).toBeNull();
  });

  it('on first launch shows only what is added, with no export', () => {
    show(summary({ runsAdded: 5 }), { canExport: false });
    expect(screen.queryByText(/moves to Past plans/)).toBeNull();
    expect(screen.queryByText(/already here/)).toBeNull();
    expect(screen.queryByRole('button', { name: "Export what's here now" })).toBeNull();
  });

  it('exports, restores and cancels from its buttons', () => {
    const { onExport, onRestore, onCancel } = show(summary());
    fireEvent.click(screen.getByRole('button', { name: "Export what's here now" }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onExport).toHaveBeenCalledOnce();
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('cancels on Escape and on the backdrop', () => {
    const { onCancel } = show(summary());
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.sheet-backdrop') as HTMLElement);
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('while restoring says so, disables every button and ignores Escape and the backdrop', () => {
    const { onCancel } = show(summary(), { restoring: true });
    const buttons = screen.getAllByRole('button') as HTMLButtonElement[];
    expect(buttons.map((b) => b.disabled)).toEqual([true, true, true, true]);
    screen.getByRole('button', { name: 'Restoring…' });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.sheet-backdrop') as HTMLElement);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('while exporting disables Restore and Cancel and shows the note', () => {
    show(summary(), { exporting: true, exportNote: "Couldn't make the file." });
    expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole('status').textContent).toBe("Couldn't make the file.");
  });

  it('while exporting ignores Escape and the backdrop', () => {
    const { onCancel } = show(summary(), { exporting: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(document.querySelector('.sheet-backdrop') as HTMLElement);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('keeps an empty status container ready for the export note', () => {
    show(summary());
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('wraps a very long race name instead of widening the sheet', () => {
    const long = named('x'.repeat(300), '2027-05-02');
    show(summary({ plan: { kind: 'restored', request: long, end: '2027-05-02' } }));
    expect(screen.getByText(/xxxx/).className).toContain('restore-value');
  });
});
