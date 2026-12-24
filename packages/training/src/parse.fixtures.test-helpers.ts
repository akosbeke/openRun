import {
  addActivity,
  countsForPaceCheck,
  hotDay,
  logSession,
  pacedReps,
  shortenLimits,
  watchWorkout,
} from '@plansays/engine';
import type {
  ActivityRecord,
  ActivitySuggestion,
  IsoDate,
  Plan,
  PlanRequest,
  RunDays,
  RunRecord,
  RunSession,
  Session,
} from '@plansays/engine';
import { applyOperation } from './apply.js';
import { rebuildNext } from './chain.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { fitnessAfter } from './fitness.js';
import { makeOperation } from './operation.js';
import type { Operation, OperationBody } from './operation.js';
import { newChainState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';
import type { ImportInput } from './runImport.js';

// Week 3 of the benchmark plan runs Mon 7 Dec to Sun 13 Dec 2026
export const TODAY: IsoDate = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const plan = fixturePlans.benchmark;

const docOf = (p: Plan): TrainingDocument => ({
  ...emptyDocument,
  chain: rebuildNext(newChainState(p, 'c1'), 'km'),
  unit: 'km',
  fitness: fitnessAfter([], p, { kind: 'plan', planKind: p.request.kind }, TODAY),
});
const doc = docOf(plan);

const make = (body: OperationBody): Operation => makeOperation(body, { today: TODAY, at: AT }, []);
const entry = { id: 'e1', note: { kind: 'easeBackIn' } as const };

const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const runs = sessions(plan).filter((s): s is RunSession => s.kind === 'run');
const run = runs.find((s) => s.date > '2026-12-14') as RunSession;
const done = runs.filter((s) => s.date < TODAY);
const [first, second] = done as [RunSession, RunSession];
const paced = done.find(countsForPaceCheck) as RunSession;

const week = plan.weeks.find((w) => w.sessions.includes(run));
const taken = new Set(week?.sessions.map((s) => s.date));
const toDate = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']
  .concat(['2026-12-20'])
  .find((d) => !taken.has(d) && d > TODAY) as IsoDate;

const limits = shortenLimits(plan, run.id, TODAY);
if (!limits) throw new Error('run cannot be shortened');
const seconds = Math.round((limits.minS + limits.currentS) / 2);
const activity = { date: '2026-12-12', type: 'hike' as const, minutes: 90 };
const withActivity = addActivity(plan, activity, TODAY).proposed;
const activityId = sessions(withActivity).find((s) => s.kind === 'activity')?.id as string;
const hot = hotDay(plan, { date: run.date, celsius: 30 }, TODAY).proposed;
const raceResult = {
  distanceM: 5000,
  timeS: 1500,
  date: '2026-12-05',
  source: 'timeTrial',
} as const;
const suggestion: ActivitySuggestion = {
  activityId: 'activity-1',
  sessionId: run.id,
  run: 'long',
  ratio: 1.2,
  comparison: 'harder',
  when: 'yesterday',
  runDay: 'today',
  canShorten: true,
  canEase: true,
};
const days: RunDays = {
  availableDays: ['mon', 'wed', 'fri', 'sat'],
  longRunDay: 'sat',
  runsPerWeek: 4,
};

const raceRequest = plan.request as Extract<PlanRequest, { kind: 'race' }>;
const linedRequest: PlanRequest = {
  ...raceRequest,
  startDate: '2026-12-28',
  race: { ...raceRequest.race, date: '2027-05-02' },
};

const record: RunRecord = {
  id: 'r1',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-08T07:00:00.000Z',
  end: '2026-12-08T07:30:00.000Z',
  date: '2026-12-08',
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track: [
    { t: 0, d: 0, hr: 120 },
    { t: 5, d: 15, hr: 125 },
  ],
};
const hike: ActivityRecord = {
  id: 'a1',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-08T09:00:00.000Z',
  end: '2026-12-08T10:00:00.000Z',
  date: '2026-12-08',
  type: 'hike',
  durationS: 3600,
};

const sentWorkout = watchWorkout(second, 'outdoor', 'km');
const importInput: ImportInput = {
  runs: [
    {
      workoutId: 'w1',
      planId: 'plan-w1',
      source: { bundleId: 'com.apple.health', name: 'Health' },
      start: `${second.date}T07:00:00.000Z`,
      end: `${second.date}T07:40:00.000Z`,
      indoor: false,
      distanceM: 6000,
      movingS: 2300,
      elapsedS: 2400,
      steps: [{ durationS: 2300, distanceM: 6000 }],
      effort: 5,
      track: [
        { t: 0, d: 0, hr: 120 },
        { t: 5, d: 14 },
      ],
      ascentM: 10,
      descentM: 12,
      date: second.date,
    },
  ],
  unreadable: [
    {
      workoutId: 'w2',
      source: { bundleId: 'com.apple.health', name: 'Health' },
      start: `${TODAY}T06:00:00.000Z`,
      end: `${TODAY}T06:30:00.000Z`,
      indoor: true,
      distanceM: 5000,
      movingS: 1800,
      elapsedS: 1800,
      track: [],
      date: TODAY,
    },
  ],
  sent: { 'plan-w1': { plannedId: second.id, workout: sentWorkout } },
  recordOnly: false,
  fromWatch: [
    {
      plannedId: first.id,
      workoutId: 'w0',
      date: first.date,
      entry: { sessionId: first.id, date: first.date, status: 'done', runId: 'w0', effort: 4 },
    },
  ],
  treadmill: [{ planId: 'c1', plannedId: 'gone', date: first.date, workoutId: 'w9', effort: 3 }],
  efforts: [{ workoutId: 'w0', effort: 6 }],
  moveEntryId: 'm1',
};
const withFirstLogged = docOf(
  logSession(
    plan,
    { sessionId: first.id, date: first.date, status: 'done', runId: 'w0', effort: 4 },
    TODAY,
  ),
);

const withRecords: TrainingDocument = applyOperation(
  doc,
  make({ op: 'recordActivities', args: { records: [hike] } }),
).doc;
const withRuns = applyOperation(
  withRecords,
  make({ op: 'recordRuns', args: { records: [record] } }),
).doc;

const indoorRun: RunRecord = {
  ...record,
  id: 'r2',
  start: `${paced.date}T07:00:00.000Z`,
  end: `${paced.date}T07:30:00.000Z`,
  date: paced.date,
  location: 'indoor',
};
const withIndoorRun = applyOperation(
  doc,
  make({ op: 'recordRuns', args: { records: [indoorRun] } }),
).doc;
const linkRun = make({
  op: 'linkRun',
  args: {
    runId: 'r2',
    sessionId: paced.id,
    moveEntryId: 'm1',
    treadmill: {
      effort: 5,
      repKph: pacedReps(paced, 'mi').map((r) => r.plannedKph),
      repUnit: 'mi',
    },
  },
});

// One valid operation per kind, and a document it applies to
export const parseFixtures: readonly { op: Operation; doc: TrainingDocument }[] = [
  { op: make({ op: 'moveSession', args: { sessionId: run.id, toDate }, entry }), doc },
  {
    op: make({ op: 'shortenSession', args: { sessionId: run.id, target: { seconds } }, entry }),
    doc,
  },
  { op: make({ op: 'easeOff', args: { window: { start: TODAY, days: 3 } }, entry }), doc },
  {
    op: make({
      op: 'goAway',
      args: { trip: { start: '2026-12-21', end: '2026-12-23', running: 'easy' } },
      entry,
    }),
    doc,
  },
  { op: make({ op: 'changeDays', args: { change: { from: '2026-12-14', days } }, entry }), doc },
  {
    op: make({
      op: 'changeStyle',
      args: { change: { from: '2026-12-14', style: { volume: 'steady', difficulty: 'balanced' } } },
      entry,
    }),
    doc,
  },
  {
    op: make({
      op: 'addTuneUp',
      args: { race: { date: '2027-01-02', distanceM: 5000, name: 'Parkrun', goalTimeS: 1500 } },
      entry,
    }),
    doc,
  },
  { op: make({ op: 'setGoalTime', args: { goalTimeS: 3000 }, entry }), doc },
  { op: make({ op: 'easeBackIn', args: {}, entry }), doc },
  { op: make({ op: 'addActivity', args: { activity: { ...activity, effort: 3 } }, entry }), doc },
  {
    op: make({ op: 'removeActivity', args: { sessionId: activityId }, entry }),
    doc: docOf(withActivity),
  },
  { op: make({ op: 'hotDay', args: { day: { date: run.date, celsius: 30 } }, entry }), doc },
  { op: make({ op: 'clearHotDay', args: { date: run.date }, entry }), doc: docOf(hot) },
  {
    op: make({
      op: 'atAltitude',
      args: { stay: { window: { start: '2026-12-21', days: 5 }, metres: 2000 } },
      entry,
    }),
    doc,
  },
  { op: make({ op: 'recalibrate', args: { result: raceResult }, entry }), doc },
  { op: make({ op: 'shortenForActivity', args: { suggestion }, entry }), doc },
  { op: make({ op: 'easeForActivity', args: { suggestion }, entry }), doc },
  {
    op: make({ op: 'changeUnit', args: { from: '2026-12-14', unit: 'mi' }, entry }),
    doc: applyOperation(doc, make({ op: 'setUnit', args: { unit: 'mi' } })).doc,
  },
  {
    op: make({ op: 'undo', args: { entryId: 'e1' } }),
    doc: applyOperation(doc, make({ op: 'recalibrate', args: { result: raceResult }, entry })).doc,
  },
  { op: make({ op: 'dismissSuggestion', args: { kind: 'activity', sessionId: run.id } }), doc },
  {
    op: make({
      op: 'logSession',
      args: {
        entry: {
          sessionId: paced.id,
          date: paced.date,
          status: 'done',
          where: 'treadmill',
          effort: 5,
          repKph: pacedReps(paced, 'mi').map((r) => r.plannedKph),
          repUnit: 'mi',
          runId: 'r1',
        },
      },
    }),
    doc: withRuns,
  },
  {
    op: make({
      op: 'startPlan',
      args: { request: fixturePlans.half205Hilly.request, id: 'p2', unit: 'km' },
    }),
    doc,
  },
  { op: make({ op: 'lineUp', args: { request: linedRequest } }), doc },
  {
    op: make({ op: 'removeLined', args: {} }),
    doc: applyOperation(doc, make({ op: 'lineUp', args: { request: linedRequest } })).doc,
  },
  { op: make({ op: 'dismissGoal', args: {} }), doc },
  { op: make({ op: 'setRaceResult', args: { result: raceResult } }), doc },
  { op: make({ op: 'advance', args: {} }), doc },
  { op: make({ op: 'setUnit', args: { unit: 'mi' } }), doc },
  {
    op: make({ op: 'setStartTime', args: { planId: 'c1', plannedId: run.id, time: '18:00' } }),
    doc,
  },
  {
    op: make({
      op: 'setHr',
      args: {
        setting: {
          birthDate: '1990-05-01',
          maxHr: 190,
          restHr: 50,
          limits: [140, 155, 165, 175],
        },
      },
    }),
    doc,
  },
  { op: make({ op: 'recordRuns', args: { records: [record] } }), doc },
  { op: make({ op: 'deleteRuns', args: { ids: ['r1'] } }), doc: withRuns },
  { op: make({ op: 'recordActivities', args: { records: [hike] } }), doc },
  { op: make({ op: 'deleteActivities', args: { ids: ['a1'] } }), doc: withRecords },
  { op: linkRun, doc: withIndoorRun },
  {
    op: make({ op: 'unlinkRun', args: { runId: 'r2' } }),
    doc: applyOperation(withIndoorRun, linkRun).doc,
  },
  { op: make({ op: 'importRuns', args: importInput }), doc: withFirstLogged },
];
