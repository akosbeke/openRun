import type { DistanceUnit, IsoDate, PlanRequest } from '@openrun/engine';
import type { Device, ExportNote, LostData, RestoreProblem } from '../../codes.js';
import type { Format } from '../../format.js';
import type { Plural } from '../../plural.js';
import type { Shared } from './shared.js';

// end: none for a plan with an open end
type PlanLine = { readonly request: PlanRequest; readonly end?: IsoDate };

const EXPORT_NOTES: Record<ExportNote, string> = {
  gaps: "Some data couldn't be read and isn't in the file.",
  failed: "Couldn't make the file. Try again, and free up some space if it keeps failing.",
};

export const exportText = {
  // Under the rows for export, restore and delete
  note: 'The files include your heart rate and training history. They go only where you save them.',
  json: { title: 'Export everything', format: 'JSON' },
  csv: { title: 'Export runs', format: 'CSV' },
  // Before a restore
  current: "Export what's here now",
  preparing: 'Preparing…',
  problem: EXPORT_NOTES,
};

const RESTORE_PROBLEMS: Record<Exclude<RestoreProblem, 'unreadableHere'>, string> = {
  notExport: "This isn't an openRun export.",
  older: "This file is from an earlier test version of openRun and can't be restored.",
  newer: 'This file is from a newer openRun. Update the app first.',
  failed: "Couldn't restore. Nothing was changed.",
  tooBig: "This file is too big for this browser's storage. Restore it on an iPhone.",
};

export function restoreText(
  f: Format,
  plural: Plural,
  { planName }: Shared,
  unreadableHere: string,
) {
  const plan = ({ request, end }: PlanLine, unit: DistanceUnit): string => {
    const name = planName(request, unit);
    return end === undefined ? name : `${name} · ${f.date(end, 'long')}`;
  };

  const aRaceResult = () => 'a race result';
  // In the order they are listed
  const lost: Record<LostData, (n: number) => string> = {
    run: (n) => plural(n, { one: `${n} run`, other: `${n} runs` }),
    activity: (n) => plural(n, { one: `${n} activity`, other: `${n} activities` }),
    track: (n) => plural(n, { one: `${n} track`, other: `${n} tracks` }),
    pastPlan: (n) => plural(n, { one: `${n} past plan`, other: `${n} past plans` }),
    history: (n) => plural(n, { one: `${n} change`, other: `${n} changes` }),
    log: (n) => plural(n, { one: `${n} log entry`, other: `${n} log entries` }),
    nextPlan: () => 'the next plan',
    linedUp: () => 'the lined-up plan',
    raceResult: aRaceResult,
    racePlanId: aRaceResult,
    fitness: () => 'the fitness history',
    unit: () => 'the unit',
    theme: () => 'the theme',
    heartRate: () => 'the heart-rate settings',
    runs: () => 'the runs',
    activities: () => 'the activities',
    pastPlans: () => 'the past plans',
  };

  return {
    // Also of the row that opens it
    title: 'Restore from a file',
    disconnectFirst: 'Disconnect from your server to restore from a file.',
    reading: 'Reading…',
    restoring: 'Restoring…',
    confirm: 'Restore',
    problem: { ...RESTORE_PROBLEMS, unreadableHere },

    saved: (date: IsoDate) => `Saved ${f.date(date, 'long')}`,
    // What the restore does, by kind of data
    label: {
      plan: 'Your plan',
      pastPlans: 'Past plans',
      runs: 'Runs',
      activities: 'Activities',
      unlogged: 'After this file was saved',
      lost: "Can't be read",
    },
    plan,
    // The plan here, which the file's plan replaces
    toPastPlans: (line: PlanLine, unit: DistanceUnit) => `${plan(line, unit)} moves to Past plans`,
    noPlan: (why: 'none' | 'unreadable', planHere: boolean): string => {
      const what =
        why === 'none' ? 'This file has no plan.' : "The plan in this file can't be read.";
      return planHere ? `${what} Your plan here stays.` : what;
    },
    pastPlans: (added: number) => `${added} added`,
    // here: those of the file that are here already
    runs: (added: number, here: number): string =>
      here > 0 ? `${added} added · ${here} already here` : `${added} added`,
    activities: (added: number, listUnreadable: boolean): string => {
      if (!listUnreadable) return `${added} added`;
      return added > 0
        ? `the list here can't be read and is replaced · ${added} added`
        : "the list here can't be read";
    },
    // n: the runs
    unlogged: (n: number) =>
      plural(n, {
        one: `${n} run stays in Activity, but isn't logged in the plan`,
        other: `${n} runs stay in Activity, but aren't logged in the plan`,
      }),
    // How many of each kind can't be read
    lost: (counts: Readonly<Partial<Record<LostData, number>>>): string => {
      const kinds = Object.keys(lost) as LostData[];
      const names = kinds.flatMap((kind) => {
        const n = counts[kind];
        return n === undefined ? [] : lost[kind](n);
      });
      return [...new Set(names)].join(', ');
    },
    incomplete: 'Some data was already missing when this file was saved.',
  };
}

export const removeText = {
  // Also of the row that opens it
  title: 'Delete my data',
  confirm: 'Delete everything',
  deleting: 'Deleting…',
  unreadable:
    "Some of your data couldn't be read, but it is still here. Before you delete it, close openRun and open it again.",
  from: {
    iPhone: 'Deleted from this iPhone',
    browser: 'Deleted from this browser',
  } satisfies Record<Device, string>,
  what: 'Your plans, runs, fitness history and settings',
  fromWatch: 'Removed from your Watch',
  watchWhat: 'The workouts openRun scheduled',
  kept: 'Not deleted',
  keptWhat: {
    iPhone: 'Runs in Apple Health, files you exported and iPhone backups',
    browser: 'Files you exported',
  } satisfies Record<Device, string>,
  disconnects: (host: string) => `This also disconnects from ${host}. The server keeps its copy.`,
  final: "This can't be undone.",
  failed: "Couldn't delete your data. Nothing was changed.",
};
