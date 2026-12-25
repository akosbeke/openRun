import { plannedId } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, SessionLog } from '@plansays/engine';
import { addDays } from '../../engine/src/dates.js';
import { INTERVALS_ID_PREFIX, intervalsChanges, intervalsRuns } from './intervals.js';
import type { IntervalsEvent, IntervalsWorkout } from './intervals.js';
import { newChainState } from './plan.js';
import type { ChainState } from './plan.js';
import { fixturePlans, raceChain } from './plans.test-helpers.js';

const TODAY: IsoDate = '2026-12-09';
const plan = fixturePlans.benchmark;
const chainOf = (p: Plan): ChainState => newChainState(p, 'now');
const runsOf = (p: Plan): RunSession[] =>
  p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const ahead = runsOf(plan).filter((r) => r.date >= TODAY && r.date <= addDays(TODAY, 13));
const idOf = (r: RunSession) => `plansays:now/${plannedId(r)}`;
const sentIds = (p: Plan, today = TODAY) =>
  intervalsRuns(chainOf(p), today).map((r) => r.externalId);
const withLog = (...log: SessionLog[]): Plan => ({ ...plan, log });

describe('the runs that go to intervals.icu', () => {
  it('are those of today and the 13 days after it', () => {
    expect(ahead.length).toBeGreaterThan(5);
    expect(intervalsRuns(chainOf(plan), TODAY)).toEqual(
      ahead.map((run) => ({ externalId: idOf(run), run, done: false })),
    );
  });

  it('go on into the next plan, under its own id', () => {
    const { race, recovery } = raceChain();
    const chain = { ...chainOf(race), next: { plan: recovery, lined: false, id: 'then' } };
    const first = runsOf(recovery)[0] as RunSession;
    const ids = intervalsRuns(chain, addDays(first.date, -13)).map((r) => r.externalId);
    expect(ids).toContain(`plansays:then/${plannedId(first)}`);
    expect(ids.some((id) => id.startsWith('plansays:now/'))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('leave out one that is skipped, or done before its day, and mark the one of today as done', () => {
    const [first, second, third] = ahead as [RunSession, RunSession, RunSession];
    const today = first.date;
    const log = (r: RunSession, status: 'done' | 'skipped'): SessionLog => ({
      sessionId: r.id,
      date: r.date,
      status,
    });
    const sent = sentIds(
      withLog(log(first, 'done'), log(second, 'skipped'), log(third, 'done')),
      today,
    );
    expect(sent).toContain(idOf(first));
    expect(intervalsRuns(chainOf(withLog(log(first, 'done'))), today)[0]?.done).toBe(true);
    expect(sent).not.toContain(idOf(second));
    expect(sent).not.toContain(idOf(third));
    expect(sentIds(withLog(log(first, 'skipped')), today)).not.toContain(idOf(first));
  });
});

const workout = (n: number, over: Partial<IntervalsWorkout> = {}): IntervalsWorkout => ({
  externalId: `${INTERVALS_ID_PREFIX}now/${n}`,
  date: addDays(TODAY, n),
  name: 'Easy run',
  description: 'Easy.\n\n- Run 8km',
  done: false,
  ...over,
});
const event = (
  id: number,
  w: IntervalsWorkout,
  over: Partial<IntervalsEvent> = {},
): IntervalsEvent => ({
  ...w,
  id,
  type: 'Run',
  ...over,
});
const none = { add: [], change: [], remove: [] };

describe('what has to change in intervals.icu', () => {
  const a = workout(1);
  const b = workout(2);

  it('is nothing when all is there', () => {
    expect(intervalsChanges([a, b], [event(1, a), event(2, b)], TODAY)).toEqual(none);
  });

  it('is nothing when only line ends and spaces at the end of a line differ', () => {
    const kept = event(1, a, { description: 'Easy. \r\n\r\n- Run 8km\n', name: 'Easy run ' });
    expect(intervalsChanges([a], [kept], TODAY)).toEqual(none);
  });

  it('adds what is missing', () => {
    expect(intervalsChanges([a, b], [event(1, a)], TODAY)).toEqual({ ...none, add: [b] });
  });

  it.each<[string, Partial<IntervalsEvent>]>([
    ['day', { date: addDays(TODAY, 5) }],
    ['day, beyond the days that are sent', { date: addDays(TODAY, 40) }],
    ['name', { name: 'Mine' }],
    ['steps', { description: 'Easy.\n\n- Run 5km' }],
    ['type', { type: 'Ride' }],
  ])('puts back a workout with another %s', (_, over) => {
    expect(intervalsChanges([a], [event(1, a, over)], TODAY)).toEqual({
      ...none,
      change: [{ id: 1, workout: a }],
    });
  });

  it('puts back a workout that lost its name and text', () => {
    const { externalId, date } = a;
    expect(intervalsChanges([a], [{ id: 1, externalId, date }], TODAY).change).toHaveLength(1);
  });

  it('removes what is no longer planned, and all of it when nothing is', () => {
    const found = [event(1, a), event(2, b)];
    expect(intervalsChanges([b], found, TODAY)).toEqual({ ...none, remove: [1] });
    expect(intervalsChanges([], found, TODAY)).toEqual({ ...none, remove: [1, 2] });
  });

  it('keeps one of a workout that is there twice, the unchanged one', () => {
    const found = [event(1, a, { name: 'Old' }), event(2, a), event(3, a)];
    expect(intervalsChanges([a], found, TODAY)).toEqual({ ...none, remove: [1, 3] });
  });

  it('changes one and removes the other when both differ', () => {
    const found = [event(1, a, { name: 'Old' }), event(2, a, { name: 'Older' })];
    expect(intervalsChanges([a], found, TODAY)).toEqual({
      add: [],
      change: [{ id: 1, workout: a }],
      remove: [2],
    });
  });

  describe('for a run that is done', () => {
    const done = workout(0, { done: true });

    it('leaves its workout as it is', () => {
      const found = [event(1, done, { name: 'Old' })];
      expect(intervalsChanges([done], found, TODAY)).toEqual(none);
    });

    it('adds none, as when it was done before its day or before connecting', () => {
      expect(intervalsChanges([done], [], TODAY)).toEqual(none);
    });

    it('removes the one of a later day, from which it was moved to the day it was done', () => {
      const found = [event(1, done, { date: addDays(TODAY, 2) })];
      expect(intervalsChanges([done], found, TODAY)).toEqual({ ...none, remove: [1] });
    });
  });

  it('leaves past days alone, and today not', () => {
    const past = event(1, a, { date: addDays(TODAY, -1) });
    const today = event(2, b, { date: TODAY });
    expect(intervalsChanges([], [past, today], TODAY)).toEqual({ ...none, remove: [2] });
  });

  it('never touches a workout the app did not make', () => {
    const { date, name, description } = a;
    const own = { id: 1, date, name, description, type: 'Run' };
    const other = event(2, a, { externalId: 'other-app/1' });
    expect(intervalsChanges([], [own, other], TODAY)).toEqual(none);
    expect(intervalsChanges([a], [own, other], TODAY)).toEqual({ ...none, add: [a] });
  });
});
