import type { PlanRequest } from '@plansays/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import type { LostData } from '../../codes.js';
import { textFor } from '../../text.js';

const { exports, restore, remove } = textFor('en').data;
const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
const named = { ...race, race: { ...race.race, name: 'Park run' } };

it('says what is wrong with an export', () => {
  expect(exports.problem).toEqual({
    gaps: "Some data couldn't be read and isn't in the file.",
    failed: "Couldn't make the file. Try again, and free up some space if it keeps failing.",
  });
});

describe('restore', () => {
  it('says why it failed', () => {
    expect(restore.problem).toEqual({
      notExport: "This isn't a Plan Says Run export.",
      older: "This file is from an earlier test version of Plan Says Run and can't be restored.",
      newer: 'This file is from a newer Plan Says Run. Update the app first.',
      failed: "Couldn't restore. Nothing was changed.",
      tooBig: "This file is too big for this browser's storage. Restore it on an iPhone.",
      unreadableHere:
        "Some stored files can't be read right now. Reopen Plan Says Run and try again.",
    });
  });

  it('says when the file was saved', () => {
    expect(restore.saved('2026-12-09')).toBe('Saved Wed 9 Dec 2026');
  });

  it('names the plan of the file, and the plan here that it replaces', () => {
    const dated = { request: named, end: '2027-05-02' } as const;
    expect(restore.plan(dated, 'km')).toBe('Park run · Sun 2 May 2027');
    expect(restore.plan({ request: named }, 'km')).toBe('Park run');
    expect(restore.toPastPlans(dated, 'km')).toBe('Park run · Sun 2 May 2027 moves to Past plans');
    expect(restore.toPastPlans({ request: named }, 'km')).toBe('Park run moves to Past plans');
  });

  it.each([
    ['none', true, 'This file has no plan. Your plan here stays.'],
    ['none', false, 'This file has no plan.'],
    ['unreadable', true, "The plan in this file can't be read. Your plan here stays."],
    ['unreadable', false, "The plan in this file can't be read."],
  ] as const)('restores no plan: %s, one here: %s', (why, planHere, said) => {
    expect(restore.noPlan(why, planHere)).toBe(said);
  });

  it.each([
    [0, 0, '0 added'],
    [1, 0, '1 added'],
    [2, 1, '2 added · 1 already here'],
    [12, 214, '12 added · 214 already here'],
  ])('counts runs: %s added, %s here', (added, here, said) => {
    expect(restore.runs(added, here)).toBe(said);
  });

  it('counts past plans', () => {
    expect([1, 2].map(restore.pastPlans)).toEqual(['1 added', '2 added']);
  });

  it.each([
    [3, false, '3 added'],
    [3, true, "The list here can't be read and is replaced · 3 added"],
    [0, true, "The list here can't be read"],
  ])('counts activities: %s added, list here unreadable: %s', (added, unreadable, said) => {
    expect(restore.activities(added, unreadable)).toBe(said);
  });

  it('counts the start times that go or change', () => {
    expect([1, 2].map(restore.startTimes)).toEqual([
      '1 start time here is removed or changed',
      '2 start times here are removed or changed',
    ]);
  });

  it.each([
    [1, "1 run stays in Activity, but isn't logged in the plan"],
    [2, "2 runs stay in Activity, but aren't logged in the plan"],
  ])('counts runs without a log: %s', (n, said) => {
    expect(restore.unlogged(n)).toBe(said);
  });

  it.each<[Partial<Record<LostData, number>>, string]>([
    [{ run: 1 }, '1 run'],
    [{ run: 2 }, '2 runs'],
    [{ activity: 1 }, '1 activity'],
    [{ activity: 2 }, '2 activities'],
    [{ track: 1 }, '1 track'],
    [{ track: 2 }, '2 tracks'],
    [{ pastPlan: 1 }, '1 past plan'],
    [{ pastPlan: 2 }, '2 past plans'],
    [{ history: 1 }, '1 change'],
    [{ history: 2 }, '2 changes'],
    [{ log: 1 }, '1 log entry'],
    [{ log: 2 }, '2 log entries'],
    [{ raceResult: 2 }, 'a race result'],
    [{ racePlanId: 1 }, 'a race result'],
    [
      {
        pastPlans: 1,
        activities: 1,
        runs: 1,
        startTimes: 1,
        heartRate: 1,
        theme: 1,
        language: 1,
        unit: 1,
        fitness: 1,
        racePlanId: 1,
        raceResult: 1,
        linedUp: 1,
        nextPlan: 1,
        log: 1,
        history: 2,
        pastPlan: 1,
        track: 3,
        activity: 1,
        run: 2,
      },
      '2 runs, 1 activity, 3 tracks, 1 past plan, 2 changes, 1 log entry, the next plan, the lined-up plan, a race result, the fitness history, the start times, the unit, the theme, the language, the heart-rate settings, the runs, the activities, the past plans',
    ],
  ])('names what cannot be read: %j', (counts, said) => {
    expect(restore.lost(counts)).toBe(said);
  });
});

describe('delete', () => {
  it('says what goes and what stays', () => {
    expect(remove.from).toEqual({
      iPhone: 'Deleted from this iPhone',
      browser: 'Deleted from this browser',
    });
    expect(remove.what).toBe('Your plans, runs, fitness history and settings');
    expect(remove.fromWatch).toBe('Removed from your Watch');
    expect(remove.watchWhat).toBe('The workouts Plan Says Run scheduled');
    expect(remove.calendarWhat).toBe('The sessions Plan Says Run added to its calendar');
    expect(remove.kept).toBe('Not deleted');
    expect(remove.keptWhat).toEqual({
      iPhone: 'Runs in Apple Health, files you exported and iPhone backups',
      browser: 'Files you exported',
    });
    expect(remove.final).toBe("This can't be undone.");
    expect(remove.failed).toBe("Couldn't delete your data. Nothing was changed.");
    expect(remove.unreadable).toBe(
      "Some of your data couldn't be read, but it is still here. Before you delete it, close Plan Says Run and open it again.",
    );
    expect(remove.disconnects('run.example.com')).toBe(
      'This also disconnects from run.example.com. The server keeps its copy.',
    );
  });
});
