import { fireEvent, render, screen, within } from '@testing-library/react';
import { logSession, pacedReps, repeatWeek, summarize } from '@openrun/engine';
import type {
  DistanceUnit,
  HrSetting,
  Plan,
  RunRecord,
  RunSession,
  Session,
  SessionLog,
} from '@openrun/engine';
import {
  applyOperation,
  emptyDocument,
  lineUp,
  makeOperation,
  newChainState,
  proposalOf,
  setRaceResult,
} from '@openrun/training';
import type { ChainState, OperationBody, PlanChangeBody } from '@openrun/training';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import type { SetupDraft } from '../lib/setup/draft';
import { UnitContext } from '../lib/unit';
import { RunScreen } from '../screens/RunScreen';
import { Zones } from '../screens/Zones';
import runFixture from '../test/fixtures/run.json';
import { fixturePlans, raceChain, withActivity, withTuneUp } from '../test/plans';
import { proposing } from '../test/propose';
import { renderStep } from '../test/setupFlow';
import { ActivitySheet } from './ActivitySheet';
import { AltitudeSheet } from './AltitudeSheet';
import { AwaySheet } from './AwaySheet';
import { DaysSheet } from './DaysSheet';
import { EaseSheet } from './EaseSheet';
import { GoalTimeSheet } from './GoalTimeSheet';
import { HeatSheet } from './HeatSheet';
import { LinkSheet } from './LinkSheet';
import { LogSheet } from './LogSheet';
import { MoveSheet } from './MoveSheet';
import { YourPlans } from './PlanEnd';
import { RaceResultSheet } from './RaceResultSheet';
import { RaceTimeSheet } from './RaceTimeSheet';
import { ShortenSheet } from './ShortenSheet';
import { StyleSheet } from './StyleSheet';
import { TuneUpSheet } from './TuneUpSheet';
import { UnitSheet } from './UnitSheet';

// The sentence each screen shows for each thing a runner can get wrong. The engine or the training
// package makes every error here; a sheet's plan can change under it, as with a sync, so a cause
// can be one the sheet itself would not offer
const { benchmark, runWalkFirstTimer, firstMarathonInjury, marathon315, half205Hilly } =
  fixturePlans;
const TODAY = '2026-12-11';
const AT = '2026-12-11T09:00:00.000Z';
const RUN = '2026-12-12-run-1';
const CRUISE = '2026-11-26-run-1';
const TIMED_RUN = '2026-12-20-run-1';
const firstOf = (plan: Plan, kind: Session['kind']): Session => {
  const found = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === kind);
  if (!found) throw new Error(`expected a ${kind}`);
  return found;
};
const RUN_WALK = firstOf(runWalkFirstTimer, 'run');
const STRENGTH = firstOf(benchmark, 'strength');
const RACE = firstOf(benchmark, 'race');
const DAYS = { availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon', runsPerWeek: 4 };

const runOf = (plan: Plan, id: string): RunSession => {
  const s = findSession(plan, id);
  if (s?.kind !== 'run') throw new Error(`expected run ${id}`);
  return s;
};
const logged = (plan: Plan, id: string, day = runOf(plan, id).date): Plan =>
  logSession(
    plan,
    { sessionId: id, date: runOf(plan, id).date, status: 'done', where: 'outdoors' },
    day,
  );

const change =
  (body: unknown, plan: Plan = benchmark, today = TODAY, next?: Plan) =>
  () =>
    proposalOf(
      {
        ...emptyDocument,
        unit: 'km',
        chain: {
          ...newChainState(plan, 'p1'),
          ...(next && { next: { plan: next, lined: true, id: 'n1' } }),
        },
      },
      body as PlanChangeBody,
      { today },
      [],
    );

const w1 = { ...summarize(runFixture as RunRecord), id: 'w1', date: '2026-11-26' };
const w2 = { ...w1, id: 'w2' };
const indoor = { ...w1, location: 'indoor' as const };
const operation =
  (body: unknown, plan: Plan = benchmark, runs = [w1], waiting: string[] = []) =>
  () =>
    applyOperation(
      { ...emptyDocument, unit: 'km', chain: newChainState(plan, 'p1'), runs },
      makeOperation(body as OperationBody, { today: TODAY, at: AT }, waiting),
    );
const link = (args: object, plan?: Plan, runs?: (typeof w1)[], waiting?: string[]) =>
  operation(
    { op: 'linkRun', args: { runId: 'w1', sessionId: CRUISE, moveEntryId: 'e1', ...args } },
    plan,
    runs,
    waiting,
  );
const log =
  (entry: Partial<SessionLog>, id = CRUISE, today = TODAY, plan = benchmark) =>
  () =>
    logSession(
      plan,
      { sessionId: id, date: runOf(benchmark, id).date, status: 'done', ...entry } as SessionLog,
      today,
    );

type Cause = () => unknown;

const shown = (ui: ReactElement, unit: DistanceUnit) =>
  render(<UnitContext.Provider value={unit}>{ui}</UnitContext.Provider>);
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const onClose = vi.fn();

// Fills each sheet in, and lets Preview or Save meet the cause
const SHEETS = {
  move: (cause: Cause, unit: DistanceUnit) => {
    const session = runOf(benchmark, RUN);
    shown(
      <MoveSheet
        plan={benchmark}
        session={session}
        today={TODAY}
        propose={cause}
        onMoved={vi.fn()}
        onClose={onClose}
      />,
      unit,
    );
    press(/^Sunday/);
  },
  ease: (cause: Cause, unit: DistanceUnit) => {
    shown(<EaseSheet today={TODAY} propose={cause} onClose={onClose} />, unit);
    press('Preview change');
  },
  days: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <DaysSheet
        plan={benchmark}
        today={TODAY}
        pendingIds={[]}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    press('More runs');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Days you can run' })).getByRole('button', {
        name: 'Wednesday',
      }),
    );
    press('Preview change');
  },
  style: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <StyleSheet
        plan={benchmark}
        today={TODAY}
        pendingIds={[]}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    press(/^Comfortable/);
    press('Preview change');
  },
  unit: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <UnitSheet
        plan={benchmark}
        unit="mi"
        today={TODAY}
        pendingIds={[]}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    press('Preview change');
  },
  goalTime: (cause: Cause, unit: DistanceUnit) => {
    shown(<GoalTimeSheet plan={benchmark} propose={cause} onClose={onClose} />, unit);
    type('Time', '50:00');
    press('Preview change');
  },
  heat: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <HeatSheet
        plan={benchmark}
        session={runOf(benchmark, RUN)}
        today={TODAY}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    type(/^Temperature/, '25');
    press('Preview');
  },
  activity: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <ActivitySheet
        today={TODAY}
        date={TODAY}
        until="2027-01-24"
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    type('Time in minutes', '60');
    press('Preview change');
  },
  tuneUp: (cause: Cause, unit: DistanceUnit) => {
    shown(<TuneUpSheet plan={benchmark} today={TODAY} propose={cause} onClose={onClose} />, unit);
    type('Date', '2026-12-19');
    fireEvent.click(screen.getByLabelText('5K'));
    press('Preview change');
  },
  raceTime: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <RaceTimeSheet
        today={TODAY}
        propose={cause}
        onClose={onClose}
        initial={{ distanceM: 10_000, date: '2026-12-06', timeS: 2900 }}
      />,
      unit,
    );
    press('Preview change');
  },
  raceResult: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <RaceResultSheet distanceM={10_000} date="2026-12-06" onSave={cause} onClose={onClose} />,
      unit,
    );
    type('Time', '48:30');
    press('Save');
  },
  shortenTime: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <ShortenSheet
        plan={firstMarathonInjury}
        session={runOf(firstMarathonInjury, TIMED_RUN)}
        today={TODAY}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    press('Preview');
  },
  shortenDistance: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <ShortenSheet
        plan={benchmark}
        session={runOf(benchmark, '2026-12-15-run-1')}
        today={TODAY}
        propose={cause}
        onClose={onClose}
      />,
      unit,
    );
    press('Preview');
  },
  link: (cause: Cause, unit: DistanceUnit) => {
    const session = runOf(benchmark, CRUISE);
    shown(
      <LinkSheet
        title="Link"
        plan={benchmark}
        rows={[{ session, run: w1, title: 'Cruise', sub: '', value: '' }]}
        onLink={cause}
        onClose={onClose}
      />,
      unit,
    );
    press(/^Cruise/);
  },
  log: (cause: Cause, unit: DistanceUnit) => {
    shown(
      <LogSheet
        plan={benchmark}
        run={runOf(benchmark, CRUISE)}
        initialWhere="outdoors"
        onLog={cause}
        onClose={onClose}
      />,
      unit,
    );
    press('Save');
  },
  unlink: (cause: Cause, unit: DistanceUnit) => {
    const session = runOf(benchmark, CRUISE);
    const plan = logSession(
      benchmark,
      { sessionId: CRUISE, date: session.date, status: 'done', where: 'outdoors', runId: 'w1' },
      TODAY,
    );
    shown(
      <RunScreen
        run={w1}
        track={{ kind: 'loading' }}
        zones={undefined}
        date={TODAY}
        onDelete={vi.fn()}
        plan={plan}
        takenRunIds={new Set()}
        pendingTreadmill={[]}
        onLink={vi.fn()}
        onUnlink={cause as (id: string) => void}
      />,
      unit,
    );
    press(/^Unlink from/);
    press('Unlink');
  },
};

const move = (args: object, plan?: Plan, next?: Plan) =>
  change(
    { op: 'moveSession', args: { sessionId: RUN, toDate: '2026-12-13', ...args } },
    plan,
    TODAY,
    next,
  );
const easeOff = (window: object) =>
  change({ op: 'easeOff', args: { window: { start: TODAY, days: 5, ...window } } });
const days = (args: object, plan?: Plan) =>
  change({ op: 'changeDays', args: { change: { from: '2026-12-14', ...args } } }, plan);
const styled = (args: object, plan?: Plan) =>
  change({ op: 'changeStyle', args: { change: { from: '2026-12-14', ...args } } }, plan);
const STYLE = { volume: 'steady', difficulty: 'comfortable' };
const inUnit = (args: object, plan?: Plan) =>
  change({ op: 'changeUnit', args: { from: '2026-12-14', unit: 'mi', ...args } }, plan);
const goal = (args: object, plan?: Plan) => change({ op: 'setGoalTime', args }, plan);
const hot = (day: object) =>
  change({ op: 'hotDay', args: { day: { date: TODAY, celsius: 25, ...day } } });
const activity = (args: object, plan?: Plan, next?: Plan) =>
  change(
    { op: 'addActivity', args: { activity: { date: TODAY, type: 'hike', minutes: 60, ...args } } },
    plan,
    TODAY,
    next,
  );
const tuneUp = (race: object, plan?: Plan) =>
  change(
    { op: 'addTuneUp', args: { race: { date: '2026-12-19', distanceM: 5000, ...race } } },
    plan,
  );
const recalibrated = (result: object, plan?: Plan, today?: string) =>
  change(
    {
      op: 'recalibrate',
      args: { result: { distanceM: 10_000, timeS: 2900, date: '2026-12-06', ...result } },
    },
    plan,
    today,
  );
const shorten = (target: object, plan: Plan, id: string, today = TODAY) =>
  change({ op: 'shortenSession', args: { sessionId: id, target } }, plan, today);

const repeated = repeatWeek(runWalkFirstTimer, 2).proposed;
const tunedUp = withTuneUp(benchmark, { date: '2026-12-19', distanceM: 5000 });
const TUNE_UP = firstOf(tunedUp, 'tuneUp');
const active = withActivity(benchmark, { date: '2026-12-13', type: 'yoga', minutes: 30 }, TODAY);
const ACTIVITY = firstOf(active, 'activity');
const full = withActivity(active, { date: '2026-12-13', type: 'walk', minutes: 30 }, TODAY);
const cruiseReps = pacedReps(runOf(benchmark, CRUISE), 'km').map((r) => r.plannedKph);
const linkedPlan = logSession(
  benchmark,
  { sessionId: CRUISE, date: '2026-11-26', status: 'done', where: 'outdoors', runId: 'w1' },
  TODAY,
);
const { recovery } = raceChain();
const recoveryChain: ChainState = newChainState(recovery, 'r1');
const result = (args: object, today: string) => () =>
  setRaceResult(
    recoveryChain,
    { distanceM: 10_000, timeS: 2900, date: '2027-01-24', ...args },
    today,
    [],
    'km',
  );

type Row = [
  sheet: keyof typeof SHEETS,
  cause: string,
  sentence: string,
  make: Cause,
  unit?: DistanceUnit,
];
const ROWS: Row[] = [
  [
    'move',
    'a day after a lined-up plan takes over',
    'To date must be on or before 2026-11-22.',
    move({}, fixturePlans.baseOpenEnded, benchmark),
  ],
  [
    'move',
    'a session the plan no longer has',
    'This session is not a session of the plan.',
    move({ sessionId: '2026-12-12-run-9' }),
  ],
  [
    'move',
    'a tune-up',
    'This session a tune-up race cannot move.',
    move({ sessionId: TUNE_UP.id }, tunedUp),
  ],
  [
    'move',
    'a planned activity',
    'This session a planned activity cannot move; remove it and add it again.',
    move({ sessionId: ACTIVITY.id }, active),
  ],
  ['move', 'the race', 'This session a race cannot move.', move({ sessionId: RACE.id })],
  [
    'move',
    'a logged run',
    'This session a logged session cannot move.',
    move({}, logged(benchmark, RUN, '2026-12-13')),
  ],
  [
    'move',
    'its own day',
    'To date is where the session already is.',
    move({ toDate: '2026-12-12' }),
  ],
  [
    'move',
    'a day in another week',
    'To date must be in the same week as the session.',
    move({ toDate: '2026-12-14' }),
  ],
  [
    'move',
    'the race day',
    'To date must be before the race.',
    move({ sessionId: '2027-01-19-run-1', toDate: '2027-01-24' }),
  ],
  [
    'move',
    'a tune-up day',
    'To date is a tune-up race day.',
    move({ sessionId: '2026-12-17-run-1', toDate: '2026-12-19' }, tunedUp),
  ],
  [
    'move',
    'a day with a logged run',
    'To date holds a logged session.',
    move({ toDate: '2026-12-08' }, logged(benchmark, '2026-12-08-run-1')),
  ],
  [
    'ease',
    'a start before today',
    'The start date must be today or later.',
    easeOff({ start: '2026-12-10' }),
  ],
  [
    'ease',
    'a start after the plan',
    'The start date must fall within the plan.',
    easeOff({ start: '2027-03-01' }),
  ],
  ['ease', 'too many days', 'Days must be a whole number from 3 to 14.', easeOff({ days: 15 })],
  [
    'ease',
    'a year past 9000',
    'The start date must be in 9000 or earlier.',
    easeOff({ start: '9999-01-01' }),
  ],
  [
    'ease',
    'a five-digit year',
    'The start date not a YYYY-MM-DD date.',
    easeOff({ start: '10000-01-01' }),
  ],
  [
    'days',
    'a day that is not a Monday',
    'Pick a Monday inside your plan, from today on.',
    days({ from: '2026-12-15', days: DAYS }),
  ],
  [
    'days',
    'a Monday before today',
    'Pick a Monday inside your plan, from today on.',
    days({ from: '2026-12-07', days: DAYS }),
  ],
  [
    'days',
    'a Monday after the plan',
    'Pick a Monday inside your plan, from today on.',
    days({ from: '2027-03-01', days: DAYS }),
  ],
  [
    'days',
    'a Monday before a done run',
    'Pick a Monday inside your plan, from today on.',
    days({ days: DAYS }, logged(benchmark, '2026-12-15-run-1')),
  ],
  ['days', 'the same days', 'Change at least one thing.', days({ days: benchmarkDays() })],
  [
    'days',
    'a repeated week',
    'A repeated week in your plan cannot change its days.',
    days({ from: '2026-12-21', days: DAYS }, repeated),
  ],
  [
    'days',
    'more runs than days',
    'Runs per week cannot exceed the number of available days.',
    days({ days: { ...DAYS, runsPerWeek: 5 } }),
  ],
  [
    'days',
    'one run a week for a race',
    'Runs per week must be at least 2 for a race plan.',
    days({ days: { ...DAYS, runsPerWeek: 1 } }),
  ],
  [
    'days',
    'a long run on another day',
    'Long run day must be one of the available days.',
    days({ days: { ...DAYS, longRunDay: 'sun' } }),
  ],
  [
    'style',
    'a Monday before today',
    'Pick a Monday inside your plan, from today on.',
    styled({ from: '2026-12-07', style: STYLE }),
  ],
  [
    'style',
    'the same style',
    'This change does not affect the weeks left in your plan.',
    styled({ style: benchmark.request.style }),
  ],
  [
    'style',
    'no week it affects',
    'This change does not affect the weeks left in your plan.',
    styled(
      { from: '2026-12-21', style: { volume: 'progressive', difficulty: 'challenging' } },
      runWalkFirstTimer,
    ),
  ],
  [
    'style',
    'a repeated week',
    'A repeated week in your plan cannot change its style.',
    styled(
      { from: '2026-12-21', style: { volume: 'progressive', difficulty: 'challenging' } },
      repeated,
    ),
  ],
  [
    'unit',
    'a Monday before today',
    'Pick a Monday inside your plan, from today on.',
    inUnit({ from: '2026-12-07' }),
  ],
  [
    'unit',
    'the same unit',
    'This change does not affect the weeks left in your plan.',
    inUnit({ unit: 'km' }),
  ],
  [
    'unit',
    'a plan by time',
    'This change does not affect the weeks left in your plan.',
    inUnit({ from: '2026-12-21' }, runWalkFirstTimer),
  ],
  [
    'unit',
    'a repeated week',
    'A repeated week in your plan cannot change its units.',
    inUnit({ from: '2026-12-21' }, repeated),
  ],
  [
    'goalTime',
    'too fast a pace',
    'Goal time must give a pace from 2:30 to 15:00 per km.',
    goal({ goalTimeS: 300 }),
  ],
  [
    'goalTime',
    'too fast a pace in miles',
    'Goal time must give a pace from 4:02 to 24:08 per mile.',
    goal({ goalTimeS: 300 }),
    'mi',
  ],
  [
    'goalTime',
    'no goal time to clear',
    'Goal time must give a pace from 2:30 to 15:00 per km.',
    goal({}, half205Hilly),
  ],
  [
    'goalTime',
    'a plan without a race',
    'Plan only a plan with a goal race can hold a goal time.',
    goal({ goalTimeS: 3000 }, runWalkFirstTimer),
  ],
  ['heat', 'too cold', 'Enter from 16 °C to 50 °C.', hot({ celsius: 5 })],
  ['heat', 'too cold in °F', 'Enter from 60 °F to 122 °F.', hot({ celsius: 5 }), 'mi'],
  ['heat', 'a day before today', 'Date must be today or later.', hot({ date: '2026-12-10' })],
  ['heat', 'a day after the plan', 'Date must fall within the plan.', hot({ date: '2027-03-01' })],
  [
    'heat',
    'no hot day to clear',
    'Date has no hot day.',
    change({ op: 'clearHotDay', args: { date: TODAY } }),
  ],
  [
    'activity',
    'a day before today',
    'Pick a date from today on.',
    activity({ date: '2026-12-10' }),
  ],
  [
    'activity',
    'a day after the plan',
    'Date is after this plan ends.',
    activity({ date: '2027-01-26' }, benchmark),
  ],
  [
    'activity',
    'a day after a lined-up plan takes over',
    'Date is after this plan ends.',
    activity({ date: '2026-12-13' }, fixturePlans.baseOpenEnded, benchmark),
  ],
  [
    'activity',
    'the race day',
    'That day is a race. Pick another date.',
    activity({ date: '2027-01-24' }),
  ],
  [
    'activity',
    'a full day',
    'That day has 2 activities already. Pick another date.',
    activity({ date: '2026-12-13' }, full),
  ],
  ['activity', 'too short a time', 'Give a time of 10 to 1440 minutes.', activity({ minutes: 5 })],
  [
    'activity',
    'a five-digit year',
    'Date not a YYYY-MM-DD date.',
    activity({ date: '10000-01-01' }),
  ],
  ['tuneUp', 'a day before today', 'Pick a date from today on.', tuneUp({ date: '2026-12-10' })],
  [
    'tuneUp',
    'a day after the plan',
    'Pick a date inside your plan.',
    tuneUp({ date: '2027-03-01' }),
  ],
  [
    'tuneUp',
    'a day near the race',
    'Pick a date at least two weeks before your race.',
    tuneUp({ date: '2027-01-11' }),
  ],
  [
    'tuneUp',
    'a day in the taper',
    'Pick a date before your taper starts.',
    tuneUp({ date: '2027-04-02', distanceM: 5000 }, marathon315),
  ],
  [
    'tuneUp',
    'a day with a run',
    'You already ran that day. Pick another date.',
    tuneUp({ date: '2026-12-15' }, logged(benchmark, '2026-12-15-run-1')),
  ],
  [
    'tuneUp',
    'a day after a hard day',
    'Your log has a hard day right before it. Pick another date.',
    tuneUp({ date: '2026-12-13' }, logged(benchmark, RUN, '2026-12-13')),
  ],
  [
    'tuneUp',
    'a day near another tune-up',
    'Pick a date at least a week from your other tune-up.',
    tuneUp({ date: '2026-12-22' }, tunedUp),
  ],
  [
    'tuneUp',
    'a day with an activity',
    'You planned an activity that day. Pick another date.',
    tuneUp({ date: '2026-12-13' }, active),
  ],
  [
    'tuneUp',
    'too short a distance',
    'Pick a distance of at least 1 km, shorter than your race.',
    tuneUp({ distanceM: 900 }),
  ],
  [
    'tuneUp',
    'too short a distance in miles',
    'Pick a distance of at least 0.7 mi, shorter than your race.',
    tuneUp({ distanceM: 900 }),
    'mi',
  ],
  [
    'tuneUp',
    'the distance of the race',
    'Pick a distance of at least 1 km, shorter than your race.',
    tuneUp({ distanceM: 10_000 }),
  ],
  [
    'tuneUp',
    'too long a name',
    'Give the race a name of 1 to 60 characters.',
    tuneUp({ name: 'x'.repeat(61) }),
  ],
  [
    'tuneUp',
    'too fast a goal',
    'Goal time must give a pace from 2:30 to 15:00 per km.',
    tuneUp({ goalTimeS: 300 }),
  ],
  [
    'tuneUp',
    'a year past 9000',
    'The race date must be in 9000 or earlier.',
    tuneUp({ date: '9999-01-01' }),
  ],
  [
    'tuneUp',
    'a plan without a race',
    'Plan only a plan with a goal race can hold a tune-up.',
    tuneUp({}, runWalkFirstTimer),
  ],
  [
    'raceTime',
    'an unrealistic time',
    'Result is not a realistic running result.',
    recalibrated({ timeS: 600 }),
  ],
  [
    'raceTime',
    'too long a time',
    'Time s must be greater than 0 and at most 172800.',
    recalibrated({ timeS: 200_000 }),
  ],
  [
    'raceTime',
    'no full week left',
    'Your plan has no full week left to update.',
    recalibrated({ date: '2027-01-10' }, benchmark, '2027-01-20'),
  ],
  [
    'raceTime',
    'a result in the last week',
    'Date leaves no week of the plan to recalibrate.',
    recalibrated({ date: '2027-01-20' }, benchmark, '2027-01-21'),
  ],
  [
    'raceTime',
    'the goal race',
    'Result is the goal race; enter it in the app, where it starts your recovery.',
    recalibrated({ date: '2027-01-24' }, benchmark, '2027-01-24'),
  ],
  [
    'raceTime',
    'a result after the race',
    'Date must not be after the race date.',
    recalibrated({ date: '2027-01-25' }, benchmark, '2027-01-25'),
  ],
  [
    'raceTime',
    'a run/walk plan',
    'Kind a run/walk plan has no paces to recalibrate.',
    recalibrated({}, runWalkFirstTimer),
  ],
  [
    'raceResult',
    'an unrealistic time',
    'Result is not a realistic running result.',
    result({ timeS: 600 }, '2027-01-25'),
  ],
  [
    'raceResult',
    'too long a time',
    'Time s must be greater than 0 and at most 172800.',
    result({ timeS: 200_000 }, '2027-01-25'),
  ],
  [
    'shortenTime',
    'a session the plan no longer has',
    'This session is not a session of the plan.',
    shorten({ seconds: 1500 }, firstMarathonInjury, '2026-12-20-run-9'),
  ],
  [
    'shortenTime',
    'a strength session',
    'This session only a run can be shortened.',
    shorten({ seconds: 1500 }, benchmark, STRENGTH.id),
  ],
  [
    'shortenTime',
    'a time trial',
    'This session a time trial cannot be shortened.',
    shorten({ seconds: 1500 }, benchmark, timeTrialId()),
  ],
  [
    'shortenTime',
    'a run in the past',
    'This session is in the past.',
    shorten({ seconds: 1500 }, benchmark, CRUISE),
  ],
  [
    'shortenTime',
    'a logged run',
    'This session a logged session cannot be shortened.',
    shorten({ seconds: 1500 }, logged(benchmark, RUN, '2026-12-12'), RUN),
  ],
  [
    'shortenTime',
    'a longer time',
    'Target must be shorter than the session.',
    shorten({ seconds: 90_000 }, firstMarathonInjury, TIMED_RUN),
  ],
  [
    'shortenTime',
    'too short a time',
    'Target must be at least 15 minutes.',
    shorten({ seconds: 600 }, firstMarathonInjury, TIMED_RUN),
  ],
  [
    'shortenTime',
    'too short a run/walk',
    'Target is shorter than the shortest version of this run/walk.',
    shorten({ seconds: 60 }, runWalkFirstTimer, RUN_WALK.id, RUN_WALK.date),
  ],
  [
    'shortenDistance',
    'a longer distance',
    'Enter between 3.5 km and 5.5 km.',
    shorten({ metres: 90_000 }, benchmark, '2026-12-15-run-1'),
  ],
  [
    'shortenDistance',
    'too short a distance',
    'Enter between 3.5 km and 5.5 km.',
    shorten({ metres: 500 }, benchmark, '2026-12-15-run-1'),
  ],
  [
    'shortenDistance',
    'a logged run',
    'This session a logged session cannot be shortened.',
    shorten({ metres: 3000 }, logged(benchmark, RUN, '2026-12-12'), RUN),
  ],
  ['link', 'a deleted run', 'This run is not a stored run.', link({ runId: 'w9' })],
  [
    'link',
    'a linked run',
    'This run is already linked to a session.',
    link({ sessionId: '2026-11-28-run-1' }, linkedPlan),
  ],
  [
    'link',
    'a copy of a linked run',
    'This run is a copy of a run linked to a session.',
    link({ runId: 'w2', sessionId: '2026-11-28-run-1' }, linkedPlan, [w1, w2]),
  ],
  [
    'link',
    'a session waiting for its speeds',
    'This session is waiting for its treadmill speeds.',
    link({}, benchmark, [w1], [CRUISE]),
  ],
  [
    'link',
    'a session the plan no longer has',
    'This session is not a run of the plan.',
    link({ sessionId: '2026-11-26-run-9' }),
  ],
  [
    'link',
    'a session with a run',
    'This session is skipped or already has a recorded run.',
    link({ runId: 'w3' }, linkedPlan, [
      { ...w1, id: 'w3', start: '2026-11-25T06:00:00Z', end: '2026-11-25T07:00:00Z' },
    ]),
  ],
  [
    'link',
    'a session in another week',
    'The run date must be in the same week as the session.',
    link({ sessionId: '2026-12-01-run-1' }),
  ],
  [
    'link',
    'a treadmill run without speeds',
    'Treadmill is required for a treadmill run with paced reps.',
    link({}, benchmark, [indoor]),
  ],
  [
    'link',
    'speeds for a run outdoors',
    'Treadmill is only for an open session with paced reps run on a treadmill.',
    link({ treadmill: { effort: 5, repKph: cruiseReps } }),
  ],
  [
    'unlink',
    'a run that is not linked',
    'This run is not linked to a session of the plan.',
    operation({ op: 'unlinkRun', args: { runId: 'w1' } }),
  ],
  [
    'log',
    'a session the plan no longer has',
    'Session id is not a session of the plan.',
    log({ sessionId: '2026-11-26-run-9' }),
  ],
  [
    'log',
    'a run after today',
    'The run date must be today or earlier.',
    log({ where: 'outdoors' }, CRUISE, '2026-11-20'),
  ],
  ['log', 'no reason for skipping', 'Pick a reason for skipping.', log({ status: 'skipped' })],
  [
    'log',
    'no effort',
    'Effort is required for this run.',
    log({ where: 'treadmill', repKph: cruiseReps }),
  ],
  [
    'log',
    'too high an effort',
    'Effort must be at least 1 and at most 10.',
    log({ where: 'outdoors', effort: 11 }),
  ],
  [
    'log',
    'no speeds',
    'Rep speed is required for this run.',
    log({ where: 'treadmill', effort: 5 }),
  ],
  [
    'log',
    'too few speeds',
    'Rep speed must have 3 values, one per paced rep.',
    log({ where: 'treadmill', effort: 5, repKph: cruiseReps.slice(1) }),
  ],
  [
    'log',
    'too many speeds',
    'Rep speed must have at most 3 items.',
    log({ where: 'treadmill', effort: 5, repKph: [...cruiseReps, 10] }),
  ],
  [
    'log',
    'too low a speed',
    'Rep speed must be at least 3 and at most 25.',
    log({ where: 'treadmill', effort: 5, repKph: cruiseReps.map(() => 2) }),
  ],
  [
    'log',
    'a speed between tenths',
    'Rep speed must be a multiple of 0.1.',
    log({ where: 'treadmill', effort: 5, repKph: cruiseReps.map(() => 10.05) }),
  ],
  [
    'log',
    'a speed between tenths of a mile',
    'Rep speed must be a multiple of 0.1 mph.',
    log({ where: 'treadmill', effort: 5, repUnit: 'mi', repKph: cruiseReps.map(() => 10) }),
  ],
  [
    'log',
    'speeds for an easy run',
    'Rep speed only a log of a pace-checked run has rep speeds.',
    log({ where: 'treadmill', effort: 5, repKph: [10] }, '2026-12-01-run-1'),
  ],
];

function benchmarkDays() {
  const { availableDays, longRunDay, runsPerWeek } = benchmark.request.runner;
  return { availableDays, longRunDay, runsPerWeek };
}
function timeTrialId(): string {
  const run = benchmark.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === 'time-trial-5k');
  if (!run) throw new Error('expected a time trial');
  return run.id;
}

// Trips and stays: the dates typed decide the sentence
type Stay = [
  sheet: 'away' | 'altitude',
  cause: string,
  sentence: string,
  start: string,
  end: string,
  plan?: Plan,
  unit?: DistanceUnit,
  metres?: string,
];
const STAYS: Stay[] = [
  ['away', 'a start before today', 'Pick a start date from today on.', '2026-12-10', '2026-12-13'],
  [
    'away',
    'a start before the plan',
    'Your plan starts on 14 Dec.',
    '2026-12-12',
    '2026-12-13',
    runWalkFirstTimer,
  ],
  [
    'away',
    'a start after the plan',
    'Your plan ends before that date.',
    '2027-03-01',
    '2027-03-04',
  ],
  [
    'away',
    'too long a trip',
    'A trip can be up to 28 days. For longer, start a new plan.',
    '2026-12-12',
    '2027-01-09',
  ],
  ['away', 'the race day', "Your trip can't include race day.", '2027-01-20', '2027-01-30'],
  [
    'away',
    'a tune-up day',
    "Your trip can't include race day.",
    '2026-12-18',
    '2026-12-20',
    tunedUp,
  ],
  [
    'away',
    'a start past the year 9000',
    'Your plan ends before that date.',
    '9998-01-01',
    '9998-01-03',
  ],
  [
    'away',
    'an end past the year 9000',
    'A trip can be up to 28 days. For longer, start a new plan.',
    '2026-12-12',
    '9998-01-03',
  ],
  [
    'altitude',
    'a start before today',
    'Pick a start date from today on.',
    '2026-12-10',
    '2026-12-13',
  ],
  [
    'altitude',
    'a start before the plan',
    'Your plan starts on 14 Dec.',
    '2026-12-12',
    '2026-12-13',
    runWalkFirstTimer,
  ],
  [
    'altitude',
    'a start after the plan',
    'Your plan ends before that date.',
    '2027-03-01',
    '2027-03-04',
  ],
  ['altitude', 'too long a stay', 'A stay can be up to 28 days.', '2026-12-12', '2027-01-09'],
  [
    'altitude',
    'too low a place',
    'From 1,001 to 5,000 m.',
    '2026-12-12',
    '2026-12-13',
    benchmark,
    'km',
    '100',
  ],
  [
    'altitude',
    'too low a place in feet',
    'From 3,283 to 16,405 ft.',
    '2026-12-12',
    '2026-12-13',
    benchmark,
    'mi',
    '100',
  ],
  [
    'altitude',
    'a start past the year 9000',
    'Your plan ends before that date.',
    '9998-01-01',
    '9998-01-03',
  ],
  [
    'altitude',
    'an end past the year 9000',
    'A stay can be up to 28 days.',
    '2026-12-12',
    '9998-01-03',
  ],
];

const showStay = ([
  sheet,
  ,
  ,
  start,
  end,
  plan = benchmark,
  unit = 'km',
  height = '2000',
]: Stay) => {
  const Sheet = sheet === 'away' ? AwaySheet : AltitudeSheet;
  const { propose } = proposing(plan, TODAY, [], unit);
  shown(<Sheet plan={plan} today={TODAY} propose={propose} onClose={onClose} />, unit);
  type('From', start);
  type('To', end);
  if (sheet === 'altitude') type(/^Elevation in /, height);
  press(/^Preview/);
  return screen.getByRole('alert').textContent;
};

const DRAFT: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'race',
  race: { date: '2027-03-07', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: { result: { distanceM: 10_000, timeS: 3120, date: '2026-11-15' } },
  startDate: '2026-12-14',
  strength: { mode: 'off' },
  style: { volume: 'steady', difficulty: 'comfortable' },
};
const race = (patch: object) => ({ race: { ...DRAFT.race, ...patch } });
const fitness = (patch: object) => ({ fitness: { ...DRAFT.fitness, ...patch } });
const ran = (patch: object) =>
  fitness({ result: { distanceM: 10_000, timeS: 3120, date: '2026-11-15', ...patch } });
const week = (patch: object) => ({ week: { ...DRAFT.week, ...patch } });

type Answer = [
  step: 'preview' | 'start',
  cause: string,
  sentence: string,
  patch: object,
  unit?: DistanceUnit,
];
const ANSWERS: Answer[] = [
  [
    'preview',
    'a race too close',
    'This race needs at least 4 weeks of training, and only 2 fit before it.',
    race({ date: '2026-12-27' }),
  ],
  [
    'preview',
    'a race too far away',
    'The race is too far away: the earliest sensible start is Mon 1 Nov 2027.',
    race({ date: '2028-03-05' }),
  ],
  [
    'preview',
    'a race before the start',
    'The race date must be after the start date.',
    race({ date: '2026-12-13' }),
  ],
  [
    'preview',
    'a race on a date that does not exist',
    'The race date not a real calendar date.',
    race({ date: '2027-02-30' }),
  ],
  [
    'preview',
    'too long a race name',
    'Name must be at most 500 characters.',
    race({ name: 'x'.repeat(501) }),
  ],
  [
    'preview',
    'too long a race',
    'Race distance must be more than 0 and at most 50 km.',
    race({ distance: { customM: 60_000 } }),
  ],
  [
    'preview',
    'too short a race',
    'Race distance is too short to predict a time for.',
    race({ distance: { customM: 100 } }),
  ],
  [
    'preview',
    'too fast a goal',
    'Goal time must give a pace from 2:30 to 15:00 per km.',
    race({ goalTimeS: 300 }),
  ],
  [
    'preview',
    'too long injury notes',
    'Injury notes must be at most 500 characters.',
    { you: { ...DRAFT.you, injuryHistory: true, injuryNotes: 'x'.repeat(501) } },
  ],
  [
    'preview',
    'too many km a week',
    'Weekly volume must be at most 300 km.',
    fitness({ weeklyVolumeKm: 400 }),
  ],
  [
    'preview',
    'too many miles a week',
    'Weekly volume must be at most 186 mi.',
    fitness({ weeklyVolumeKm: 400 }),
    'mi',
  ],
  [
    'preview',
    'too long a longest run',
    'Longest run must be at most 100 km.',
    fitness({ longestRunKm: 120 }),
  ],
  [
    'preview',
    'an unrealistic result',
    'Results is not a realistic running result.',
    ran({ timeS: 600 }),
  ],
  [
    'preview',
    'too long a result time',
    'Time s must be greater than 0 and at most 172800.',
    ran({ timeS: 200_000 }),
  ],
  [
    'preview',
    'a result after the race',
    'The result date must not be after the race date.',
    ran({ date: '2027-04-01' }),
  ],
  [
    'preview',
    'more runs than days',
    'Runs per week cannot exceed the number of available days.',
    week({ runsPerWeek: 5 }),
  ],
  [
    'preview',
    'one run a week for a race',
    'Runs per week must be at least 2 for a race plan.',
    week({ runsPerWeek: 1 }),
  ],
  [
    'preview',
    'a long run on another day',
    'The long run day must be one of the available days.',
    week({ longRunDay: 'sun' }),
  ],
  [
    'preview',
    'a recovery that starts before the race',
    'The race date must not be after the start date.',
    { kind: 'recovery', recovery: { distance: '10k', date: '2026-12-20' } },
  ],
  [
    'start',
    'a race too close',
    'Too close to race day: this race needs at least 4 weeks. Pick a later race date.',
    race({ date: '2026-12-27' }),
  ],
  [
    'start',
    'a race too far away',
    'Race is too far away: earliest sensible start is Mon 1 Nov.',
    race({ date: '2028-03-05' }),
  ],
  [
    'start',
    'a race before the start',
    'The race is on or before this start date. Pick a later race date.',
    race({ date: '2026-12-10' }),
  ],
  [
    'start',
    'too many km a week',
    'Weekly volume must be at most 300 km.',
    fitness({ weeklyVolumeKm: 400 }),
  ],
  [
    'start',
    'too short a race',
    'Race distance is too short to predict a time for.',
    race({ distance: { customM: 100 } }),
  ],
  [
    'start',
    'more runs than days',
    'Runs per week cannot exceed the number of available days.',
    week({ runsPerWeek: 5 }),
  ],
];

const showStep = ([step, , , patch, unit = 'km']: Answer) => {
  renderStep(step, { ...DRAFT, ...patch }, { unit });
  return step === 'preview'
    ? screen.getByRole('alert').querySelector('.notice-text')?.textContent
    : screen.getByRole('button', { name: /^Today/ }).textContent?.split(' · ')[1];
};

type Zone = [cause: string, sentence: string, setting: HrSetting, label: string, typed: string];
const ZONES: Zone[] = [
  [
    'a zone that ends below the one before',
    'Each zone has to end above the one before.',
    {},
    'Zone 2 up to',
    '100',
  ],
  ['a limit out of range', 'Use a number between 60 and 230.', {}, 'Zone 1 up to', '50'],
  [
    'a zone 4 above the max',
    'Zone 4 has to end below your max heart rate.',
    { maxHr: 190 },
    'Zone 4 up to',
    '190',
  ],
];

const showZone = ([, , setting, label, typed]: Zone) => {
  shown(
    <Zones
      setting={setting}
      healthBirthDate="1990-06-01"
      today={TODAY}
      onSave={() => true}
      date={TODAY}
    />,
    'km',
  );
  type(label, typed);
  fireEvent.blur(screen.getByLabelText(label));
  return screen.getByRole('alert').textContent;
};

// A lined-up race behind the recovery starts on the Monday after it
const recoveryEnd = newChainState(recovery, 'r1');
type Next = [cause: string, sentence: string, date: string];
const NEXT: Next[] = [
  [
    'too close',
    "Your next plan couldn't be built: Too close to race day: this race needs at least 4 weeks. Pick a later race date.",
    '2027-02-07',
  ],
  [
    'too far away',
    "Your next plan couldn't be built: Race is too far away: earliest sensible start is Mon 31 Jul.",
    '2028-12-03',
  ],
];
const showNext = ([, , date]: Next) => {
  if (benchmark.request.kind !== 'race') throw new Error('benchmark is a race');
  const request = { ...benchmark.request, race: { ...benchmark.request.race, date } };
  shown(
    <YourPlans
      plan={recovery}
      date={TODAY}
      chain={lineUp(recoveryEnd, request, TODAY, 'km')}
      archive={{ entries: [], dropped: 0, indexReadable: true }}
      onNewPlan={vi.fn()}
      onLineUp={vi.fn()}
      onRemoveLined={vi.fn()}
    />,
    'km',
  );
  return screen.getByRole('status').textContent;
};

describe('the sentence for each thing a runner can get wrong', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 11, 12));
  });
  afterEach(() => vi.useRealTimers());

  it.each(ROWS)('%s: %s', (sheet, _cause, sentence, make, unit = 'km') => {
    SHEETS[sheet](make, unit);
    expect(screen.getByRole('alert').textContent).toBe(sentence);
  });

  it.each(STAYS)('%s: %s', (...row) => {
    expect(showStay(row)).toBe(row[2]);
  });

  it.each(ANSWERS)('setup %s: %s', (...row) => {
    expect(showStep(row)).toBe(row[2]);
  });

  it.each(ZONES)('zones: %s', (...row) => {
    expect(showZone(row)).toBe(row[1]);
  });

  it.each(NEXT)('next plan: a race %s', (...row) => {
    expect(showNext(row)).toBe(row[1]);
  });
});
