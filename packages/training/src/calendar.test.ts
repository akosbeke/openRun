import { chainEnd, plannedId } from '@plansays/engine';
import type {
  ActivityRecord,
  IsoDate,
  Plan,
  RaceSession,
  RunSession,
  RunSummary,
  Session,
  SessionLog,
  TuneUpSession,
} from '@plansays/engine';
import { expectTypeOf } from 'vitest';
import { applyOperation } from './apply.js';
import type { ArchivedPlan } from './archive.js';
import { boundedTime, calendarEntries } from './calendar.js';
import type { CalendarEntry } from './calendar.js';
import { rebuildNext } from './chain.js';
import { checkDocument } from './check.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { makeOperation } from './operation.js';
import type { OperationBody, PlanChangeBody } from './operation.js';
import { newChainState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';

// Week 3 of the benchmark plan runs Mon 7 Dec to Sun 13 Dec 2026; its race is on 24 Jan 2027
const TODAY: IsoDate = '2026-12-09';
const plan = fixturePlans.benchmark;
const docOf = (p: Plan): TrainingDocument => ({
  ...emptyDocument,
  chain: rebuildNext(newChainState(p, 'c1'), 'km'),
  unit: 'km',
});
const doc = docOf(plan);

const apply = (d: TrainingDocument, body: OperationBody, today = TODAY): TrainingDocument =>
  applyOperation(d, makeOperation(body, { today, at: `${today}T10:00:00.000Z` }, [])).doc;
const change = (d: TrainingDocument, body: PlanChangeBody): TrainingDocument =>
  apply(d, { ...body, entry: { id: 'e1', note: { kind: 'easeBackIn' } } });
const setTime = (d: TrainingDocument, session: Session, time: string) =>
  apply(d, {
    op: 'setStartTime',
    args: { planId: d.chain?.currentId ?? 'none', plannedId: plannedId(session), time },
  });
const startPlan = (d: TrainingDocument, id: string, startDate: IsoDate, today: IsoDate) =>
  apply(
    d,
    {
      op: 'startPlan',
      args: { request: { ...fixturePlans.half205Hilly.request, startDate }, id, unit: 'km' },
    },
    today,
  );

const sessions = (p: Plan | undefined): Session[] => p?.weeks.flatMap((w) => w.sessions) ?? [];
const currentOf = (d: TrainingDocument): Session[] => sessions(d.chain?.current.plan);
const entryOf = (d: TrainingDocument, id: string): CalendarEntry | undefined =>
  calendarEntries(d).find((e) => e.id === id);
const entriesOf = (d: TrainingDocument, planId: string): CalendarEntry[] =>
  calendarEntries(d).filter((e) => e.id.startsWith(`${planId}/`));
const datesOf = (entries: readonly CalendarEntry[]) => entries.map((e) => e.session.date);

const runs = sessions(plan).filter((s): s is RunSession => s.kind === 'run');
const past = runs.filter((s) => s.date < TODAY) as [RunSession, RunSession];
const upcoming = runs.find((s) => s.date > TODAY) as RunSession;
const race = sessions(plan).find((s) => s.kind === 'race') as RaceSession;

function record(id: string, date: IsoDate, over: Partial<RunSummary> = {}): RunSummary {
  return {
    id,
    source: { bundleId: 'com.apple.health' },
    start: `${date}T09:00:00.000Z`,
    end: `${date}T10:00:00.000Z`,
    date,
    location: 'outdoor',
    distanceM: 10_000,
    movingS: 3000,
    elapsedS: 3600,
    hasTrack: false,
    bests: [],
    ...over,
  };
}

const withRuns = (d: TrainingDocument, ...list: RunSummary[]): TrainingDocument => ({
  ...d,
  runs: list,
});

// The current plan with a log of the session, as an import or the runner writes it
function logged(
  d: TrainingDocument,
  session: Session,
  log: Pick<SessionLog, 'status' | 'runId' | 'skipReason'>,
): TrainingDocument {
  if (d.chain === undefined) throw new Error('expected a plan');
  const { current } = d.chain;
  const entry = { sessionId: session.id, date: session.date, ...log };
  const next = { ...current.plan, log: [...(current.plan.log ?? []), entry] };
  return { ...d, chain: { ...d.chain, current: { ...current, plan: next } } };
}

const exact = (run: { start: string; end: string }) => ({
  kind: 'exact',
  start: run.start,
  end: run.end,
});

it('has real times exactly for a finished entry', () => {
  type When<K> = Extract<CalendarEntry['when'], { kind: K }>;
  type Finished = Extract<CalendarEntry, { done: object }>;
  expectTypeOf<Finished['when']>().toEqualTypeOf<When<'exact'>>();
  expectTypeOf<Exclude<CalendarEntry, Finished>['when']>().toEqualTypeOf<When<'day' | 'local'>>();
});

describe('a planned session in the calendar', () => {
  it('is on its day without a time', () => {
    expect(entryOf(doc, `c1/${upcoming.id}`)).toEqual({
      id: `c1/${upcoming.id}`,
      session: upcoming,
      plan,
      when: { kind: 'day', date: upcoming.date },
    });
  });

  it('starts at its time and lasts the estimate for a run', () => {
    expect(entryOf(setTime(doc, upcoming, '18:00'), `c1/${upcoming.id}`)?.when).toEqual({
      kind: 'local',
      date: upcoming.date,
      time: '18:00',
      durationS: upcoming.estimatedDurationS,
    });
  });

  it('lasts its minutes for strength and an activity', () => {
    const hiking = change(doc, {
      op: 'addActivity',
      args: { activity: { date: '2026-12-12', type: 'hike', minutes: 90 } },
    });
    for (const kind of ['strength', 'activity'] as const) {
      const session = currentOf(hiking).find((s) => s.kind === kind && s.date >= TODAY) as Extract<
        Session,
        { minutes: number }
      >;
      const when = entryOf(setTime(hiking, session, '07:30'), `c1/${session.id}`)?.when;
      expect(when, kind).toMatchObject({ kind: 'local', durationS: session.minutes * 60 });
    }
  });

  it('lasts the goal time for a race, or else the estimate', () => {
    const timed = setTime(doc, race, '10:00');
    expect(entryOf(timed, `c1/${race.id}`)?.when).toMatchObject({ durationS: race.targetTimeS });
    const goal = change(timed, { op: 'setGoalTime', args: { goalTimeS: 3000 } });
    expect(race.targetTimeS).not.toBe(3000);
    expect(entryOf(goal, `c1/${race.id}`)?.when).toMatchObject({ durationS: 3000 });
  });

  it('lasts the goal time for a tune-up race, or else the estimate', () => {
    const tuneUpWhen = (goalTimeS?: number) => {
      const raced = change(doc, {
        op: 'addTuneUp',
        args: {
          race: {
            date: '2027-01-02',
            distanceM: 5000,
            ...(goalTimeS !== undefined && { goalTimeS }),
          },
        },
      });
      const session = currentOf(raced).find((s) => s.kind === 'tuneUp') as TuneUpSession;
      return { session, when: entryOf(setTime(raced, session, '10:00'), `c1/${session.id}`)?.when };
    };
    const estimated = tuneUpWhen();
    expect(estimated.session.goal).toBe(false);
    expect(estimated.when).toMatchObject({ durationS: estimated.session.targetTimeS });
    expect(tuneUpWhen(1450).when).toMatchObject({ durationS: 1450 });
  });

  it('stays as planned when it is past and not logged', () => {
    expect(entryOf(doc, `c1/${past[0].id}`)).toMatchObject({
      when: { kind: 'day', date: past[0].date },
    });
    expect(entryOf(doc, `c1/${past[0].id}`)).not.toHaveProperty('done');
  });
});

describe('a logged run in the calendar', () => {
  const run = record('r1', upcoming.date, { distanceM: 8210 });
  const id = `c1/${upcoming.id}`;

  it('is when it was really run, also when it had a time', () => {
    for (const d of [doc, setTime(doc, upcoming, '18:00')]) {
      const done = withRuns(logged(d, upcoming, { status: 'done', runId: 'r1' }), run);
      expect(entryOf(done, id)).toMatchObject({ when: exact(run), done: { distanceM: 8210 } });
    }
  });

  it('keeps the instants of a run that ended after midnight', () => {
    const late = record('r1', upcoming.date, {
      start: '2026-12-10T22:30:00.000Z',
      end: '2026-12-11T00:10:00.000Z',
    });
    const done = withRuns(logged(doc, upcoming, { status: 'done', runId: 'r1' }), late);
    expect(entryOf(done, id)?.when).toEqual(exact(late));
  });

  it('stays as planned without a recorded run, or when that run is gone', () => {
    const timed = setTime(doc, upcoming, '18:00');
    const planned = entryOf(timed, id)?.when;
    for (const log of [{ status: 'done' }, { status: 'done', runId: 'gone' }] as const) {
      const entry = entryOf(withRuns(logged(timed, upcoming, log), run), id);
      expect(entry?.when).toEqual(planned);
      expect(entry).not.toHaveProperty('done');
    }
  });

  it('is left out when it was skipped', () => {
    const skipped = calendarEntries(logged(doc, upcoming, { status: 'skipped' }));
    expect(skipped.map((e) => e.id)).toEqual(
      calendarEntries(doc)
        .map((e) => e.id)
        .filter((x) => x !== id),
    );
  });
});

describe('a race in the calendar', () => {
  const id = `c1/${race.id}`;
  const day = { kind: 'day', date: race.date };

  it('takes the run of its day with the closest distance', () => {
    const near = record('near', race.date, { distanceM: 10_120 });
    const far = record('far', race.date, {
      distanceM: 9300,
      start: `${race.date}T14:00:00.000Z`,
      end: `${race.date}T15:00:00.000Z`,
    });
    for (const list of [
      [near, far],
      [far, near],
    ]) {
      expect(entryOf(withRuns(doc, ...list), id)).toMatchObject({
        when: exact(near),
        done: { distanceM: 10_120 },
      });
    }
  });

  it('takes a distance up to 10% off, and no more', () => {
    for (const [distanceM, kind] of [
      [2000, 'day'],
      [8999, 'day'],
      [9000, 'exact'],
      [11_000, 'exact'],
      [11_001, 'day'],
    ] as const) {
      const entry = entryOf(withRuns(doc, record('r', race.date, { distanceM })), id);
      expect(entry?.when.kind, `${distanceM} m`).toBe(kind);
    }
  });

  it('takes no run of another day', () => {
    expect(entryOf(withRuns(doc, record('r', '2027-01-23')), id)?.when).toEqual(day);
  });

  it('takes no run linked to a session of any plan, and no copy of one', () => {
    const run = record('r1', race.date);
    const copy = record('r2', race.date, { distanceM: 10_050 });
    const linked = logged(doc, upcoming, { status: 'done', runId: 'r1' });
    expect(entryOf(withRuns(linked, run, copy), id)?.when).toEqual(day);
    const archived: ArchivedPlan = {
      id: 'old',
      plan: linked.chain?.current.plan as Plan,
      history: [],
      outcome: 'completed',
      archivedAt: '2026-11-22T10:00:00.000Z',
    };
    const d = withRuns({ ...doc, pastPlans: [archived] }, run, copy);
    expect(entryOf(d, id)?.when).toEqual(day);
  });

  it('is matched for a tune-up race too', () => {
    const raced = change(doc, {
      op: 'addTuneUp',
      args: { race: { date: '2027-01-02', distanceM: 5000 } },
    });
    const tuneUp = currentOf(raced).find((s) => s.kind === 'tuneUp') as Session;
    const run = record('r1', '2027-01-02', { distanceM: 5080 });
    expect(entryOf(withRuns(raced, run), `c1/${tuneUp.id}`)).toMatchObject({
      when: exact(run),
      done: { distanceM: 5080 },
    });
  });
});

describe('a planned activity in the calendar', () => {
  const DATE = '2026-12-12';
  const hiking = change(doc, {
    op: 'addActivity',
    args: { activity: { date: DATE, type: 'hike', minutes: 90 } },
  });
  const id = `c1/${currentOf(hiking).find((s) => s.kind === 'activity')?.id}`;
  const activity = (over: Partial<ActivityRecord>): ActivityRecord => ({
    id: 'a1',
    source: { bundleId: 'com.apple.health' },
    start: `${DATE}T08:00:00.000Z`,
    end: `${DATE}T09:00:00.000Z`,
    date: DATE,
    type: 'hike',
    durationS: 3600,
    ...over,
  });

  it('takes the longest record of its day and type', () => {
    const short = activity({ id: 'short', durationS: 600 });
    const long = activity({
      id: 'long',
      start: `${DATE}T12:00:00.000Z`,
      end: `${DATE}T14:00:00.000Z`,
      durationS: 7000,
      distanceM: 9000,
    });
    const cycle = activity({ id: 'cycle', type: 'cycle', durationS: 9000 });
    const activities = [short, long, cycle];
    expect(entryOf({ ...hiking, activities }, id)).toMatchObject({
      when: exact(long),
      done: { distanceM: 9000 },
    });
  });

  it('is done without a distance when the record has none', () => {
    expect(entryOf({ ...hiking, activities: [activity({})] }, id)?.done).toEqual({});
  });

  it('takes no record of another day or type', () => {
    const activities = [activity({ id: 'a', type: 'walk' }), activity({ id: 'b', date: TODAY })];
    expect(entryOf({ ...hiking, activities }, id)?.when).toEqual({ kind: 'day', date: DATE });
  });
});

describe('the plans in the calendar', () => {
  it('are the current and the next one, by date', () => {
    const entries = calendarEntries(doc);
    expect(entries.map((e) => e.session)).toEqual([
      ...sessions(plan),
      ...sessions(doc.chain?.next?.plan),
    ]);
    expect(entries.at(-1)?.id.startsWith(`${doc.chain?.next?.id}/`)).toBe(true);
    expect(datesOf(entries)).toEqual([...datesOf(entries)].sort());
  });

  // The base runs from Mon 14 Dec 2026; the half marathon plan takes over on 28 Dec
  const START = '2026-12-28';
  const base = docOf(fixturePlans.baseOpenEnded);
  const request = { ...fixturePlans.half205Hilly.request, startDate: START };
  const lined = apply(base, { op: 'lineUp', args: { request } }, '2026-12-15');

  it('stop an open-ended base where the next plan starts', () => {
    expect(datesOf(entriesOf(base, 'c1')).some((d) => d >= START)).toBe(true);
    const dates = datesOf(entriesOf(lined, 'c1'));
    expect(dates.length).toBeGreaterThan(0);
    expect(dates.every((d) => d < START)).toBe(true);
    expect(datesOf(calendarEntries(lined)).some((d) => d >= START)).toBe(true);
  });

  it('keep every entry, and its id, when the next plan becomes current', () => {
    for (const [before, today] of [
      [doc, '2027-01-25'],
      [lined, START],
    ] as const) {
      const after = apply(before, { op: 'advance', args: {} }, today);
      expect(after.pastPlans).toHaveLength(1);
      const ids = calendarEntries(after).map((e) => e.id);
      expect(ids).toEqual(expect.arrayContaining(calendarEntries(before).map((e) => e.id)));
      expect(new Set(ids).size).toBe(ids.length);
      expect(entriesOf(after, 'c1').map((e) => e.id)).toEqual(
        entriesOf(before, 'c1').map((e) => e.id),
      );
    }
  });

  describe('with a start time on a session the next plan takes over', () => {
    const taken = (d: TrainingDocument) => sessions(d.chain?.next?.plan).map((s) => s.id);
    const both = currentOf(base).find((s) => taken(lined).includes(s.id)) as Session;
    const early = currentOf(base)[0] as Session;
    const timed = setTime(setTime(base, early, '06:30'), both, '18:00');
    const lineUp = (d: TrainingDocument) =>
      apply(d, { op: 'lineUp', args: { request } }, '2026-12-15');
    const at = (d: TrainingDocument, session: Session) =>
      calendarEntries(d).filter((e) => plannedId(e.session) === session.id);
    const local = (session: Session, time: string) =>
      expect.objectContaining({ kind: 'local', date: session.date, time });

    it('give the next plan no time, and keep those of the days before it', () => {
      const d = lineUp(timed);
      expect(at(d, both).map((e) => [e.id, e.when])).toEqual([
        [`${d.chain?.next?.id}/${both.id}`, { kind: 'day', date: both.date }],
      ]);
      expect(at(d, early).map((e) => e.when)).toEqual([local(early, '06:30')]);
    });

    it('have the time again when the next plan is removed', () => {
      const d = apply(lineUp(timed), { op: 'removeLined', args: {} }, '2026-12-16');
      expect(at(d, both).map((e) => e.when)).toEqual([local(both, '18:00')]);
    });

    it('keep only the times of the past days once the next plan is current', () => {
      const d = apply(lineUp(timed), { op: 'advance', args: {} }, START);
      expect(d.startTimes).toEqual({ [early.id]: '06:30' });
      expect(at(d, both).map((e) => e.when)).toEqual([{ kind: 'day', date: both.date }]);
      expect(at(d, early).map((e) => e.when)).toEqual([local(early, '06:30')]);
    });

    it('have no such time either when several plans ended at once', () => {
      const d = apply(lineUp(timed), { op: 'advance', args: {} }, '2028-03-01');
      expect(d.pastPlans.length).toBeGreaterThan(1);
      expect(d.startTimes).toEqual({ [early.id]: '06:30' });
      expect(at(d, both).map((e) => e.when)).toEqual([{ kind: 'day', date: both.date }]);
    });
  });

  it('keep the id of a session that moves', () => {
    const toDate = '2026-12-13';
    const moved = change(doc, { op: 'moveSession', args: { sessionId: upcoming.id, toDate } });
    const session = currentOf(moved).find((s) => plannedId(s) === upcoming.id) as Session;
    expect(session.id).not.toBe(upcoming.id);
    expect(entryOf(moved, `c1/${upcoming.id}`)?.when).toEqual({ kind: 'day', date: toDate });
  });

  it('are none in an empty document', () => {
    expect(calendarEntries(emptyDocument)).toEqual([]);
  });
});

describe('an abandoned plan in the calendar', () => {
  const upTo = (day: IsoDate) =>
    sessions(plan)
      .filter((s) => s.date <= day)
      .map((s) => `c1/${s.id}`);
  const ids = (d: TrainingDocument) => entriesOf(d, 'c1').map((e) => e.id);
  const today = upcoming.date;

  it('keeps its entries up to the day it was archived', () => {
    const later = startPlan(doc, 'p2', '2026-12-14', today);
    expect(later.pastPlans[0]?.outcome).toBe('abandoned');
    expect(upTo(today)).toContain(`c1/${upcoming.id}`);
    expect(ids(later)).toEqual(upTo(today));
  });

  it('leaves the days from the start of the plan after it to that plan', () => {
    expect(ids(startPlan(doc, 'p2', today, today))).toEqual(
      upTo(today).filter((id) => id < `c1/${today}`),
    );
  });

  it('leaves them to the plan after it, also when that one is replaced the same day', () => {
    const tried = startPlan(doc, 'p2', today, today);
    const settled = startPlan(tried, 'p3', '2026-12-14', today);
    expect(ids(settled)).toEqual(ids(tried));
    expect(datesOf(entriesOf(settled, 'p2'))).toContain(today);
  });

  it('leaves them to a later plan that starts before the one after it', () => {
    const tried = startPlan(doc, 'p2', '2026-12-14', today);
    const settled = startPlan(tried, 'p3', today, today);
    expect(settled.pastPlans).toHaveLength(2);
    expect(datesOf(calendarEntries(settled)).filter((d) => d === today)).toEqual(
      datesOf(entriesOf(settled, 'p3')).filter((d) => d === today),
    );
    expect(entriesOf(settled, 'p2')).toEqual([]);
  });

  it('keeps a run done on the day the new plan starts', () => {
    const run = record('r1', today);
    const done = withRuns(logged(doc, upcoming, { status: 'done', runId: 'r1' }), run);
    expect(entryOf(startPlan(done, 'p2', today, today), `c1/${upcoming.id}`)?.when).toEqual(
      exact(run),
    );
  });

  it('keeps a run logged by hand on the day the new plan starts, as planned', () => {
    const after = startPlan(logged(doc, upcoming, { status: 'done' }), 'p2', today, today);
    expect(entryOf(after, `c1/${upcoming.id}`)?.when).toEqual({ kind: 'day', date: today });
  });

  it('keeps a run done on a day that had not begun in UTC when it was archived', () => {
    const run = record('r1', today);
    const done = withRuns(logged(doc, upcoming, { status: 'done', runId: 'r1' }), run);
    const after = startPlan(done, 'p2', today, today);
    const pastPlans = after.pastPlans.map((p) => ({ ...p, archivedAt: `${TODAY}T22:00:00.000Z` }));
    expect(entryOf({ ...after, pastPlans }, `c1/${upcoming.id}`)?.when).toEqual(exact(run));
  });

  it('keeps a race run on the day the new plan starts, but no race after it was archived', () => {
    const run = record('r1', race.date);
    const ran = startPlan(withRuns(doc, run), 'p2', race.date, race.date);
    expect(entryOf(ran, `c1/${race.id}`)?.when).toEqual(exact(run));
    const left = withRuns(startPlan(doc, 'p2', '2026-12-14', today), run);
    expect(entryOf(left, `c1/${race.id}`)).toBeUndefined();
  });

  it('keeps a race run before it was archived on a local day ahead of UTC', () => {
    // Sydney: the race day starts at 13:00 UTC the day before
    const run = record('r1', race.date, {
      start: '2027-01-23T21:00:00.000Z',
      end: '2027-01-23T21:50:00.000Z',
    });
    const id = `c1/${race.id}`;
    const ran = withRuns(doc, run);
    expect(entryOf(ran, id)?.when).toEqual(exact(run));
    const after = startPlan(ran, 'p2', race.date, race.date);
    const archivedAt = (at: string) => ({
      ...after,
      pastPlans: after.pastPlans.map((p) => ({ ...p, archivedAt: at })),
    });
    expect(entryOf(archivedAt('2027-01-23T23:30:00.000Z'), id)?.when).toEqual(exact(run));
    expect(entryOf(archivedAt('2027-01-23T20:30:00.000Z'), id)).toBeUndefined();
  });

  it('keeps an activity done later on the day it was archived, before the next plan starts', () => {
    const hiking = change(doc, {
      op: 'addActivity',
      args: { activity: { date: today, type: 'hike', minutes: 90 } },
    });
    const id = `c1/${currentOf(hiking).find((s) => s.kind === 'activity')?.id}`;
    const hike: ActivityRecord = {
      id: 'a1',
      source: { bundleId: 'com.apple.health' },
      start: `${today}T15:00:00.000Z`,
      end: `${today}T16:00:00.000Z`,
      date: today,
      type: 'hike',
      durationS: 3600,
    };
    const after = startPlan({ ...hiking, activities: [hike] }, 'p2', '2026-12-14', today);
    expect(entryOf(after, id)?.when).toEqual(exact(hike));
  });

  it('keeps entries when there is no plan after it', () => {
    const { pastPlans } = startPlan(doc, 'p2', '2026-12-14', today);
    expect(ids({ ...emptyDocument, pastPlans })).toEqual(upTo(today));
  });
});

describe('a completed plan in the calendar', () => {
  // Archived as completed though it still has weeks to come
  it('stops as an abandoned one when it is a fallback base the runner replaced', () => {
    const chain = newChainState(fixturePlans.baseOpenEnded, 'c1');
    const base = { ...emptyDocument, chain: { ...chain, fallback: true }, unit: 'km' as const };
    const today = '2026-12-18';
    const after = startPlan(base, 'p2', '2026-12-21', today);
    expect(after.pastPlans[0]?.outcome).toBe('completed');
    expect(chainEnd(fixturePlans.baseOpenEnded) > today).toBe(true);
    const dates = datesOf(entriesOf(after, 'c1'));
    expect(dates).toContain(today);
    expect(dates.every((d) => d <= today)).toBe(true);
  });

  it('gives no second entry when it is archived while still in the chain', () => {
    const ran = logged(doc, past[0], { status: 'done' });
    const { pastPlans } = apply(ran, { op: 'advance', args: {} }, '2027-01-25');
    expect(calendarEntries({ ...doc, pastPlans })).toEqual(calendarEntries(doc));
  });
});

// Restoring a backup archives the device's version of a plan under a new id when the two differ
describe('two versions of one plan in the calendar', () => {
  const [first, second] = past;
  const r1 = record('r1', first.date);
  const raced = record('race', race.date, {
    start: `${race.date}T07:00:00.000Z`,
    end: `${race.date}T08:00:00.000Z`,
  });
  const ran = logged(doc, first, { status: 'done', runId: 'r1' });
  const copyOf = (
    d: TrainingDocument,
    outcome: ArchivedPlan['outcome'],
    archivedAt: string,
  ): ArchivedPlan => ({
    id: 'copy',
    plan: d.chain?.current.plan as Plan,
    history: [],
    outcome,
    archivedAt,
  });
  const sessionIds = (d: TrainingDocument, planId?: string) =>
    (planId === undefined ? calendarEntries(d) : entriesOf(d, planId)).map((e) =>
      e.id.slice(e.id.indexOf('/') + 1),
    );
  const AT = `${TODAY}T12:00:00.000Z`;

  it('show a finished run once when the older one was abandoned', () => {
    const older = copyOf(logged(ran, second, { status: 'done' }), 'abandoned', AT);
    const d = checkDocument({ ...withRuns(ran, r1), pastPlans: [older] });
    expect(entryOf(d, `c1/${first.id}`)?.when).toEqual(exact(r1));
    // Only the run logged by hand in the older one alone is added
    expect(sessionIds(d, 'copy')).toEqual([second.id]);
  });

  it('show each session once when both were completed', () => {
    const { pastPlans, ...after } = apply(
      withRuns(ran, raced, r1),
      { op: 'advance', args: {} },
      '2027-01-25',
    );
    const older = copyOf(
      logged(ran, second, { status: 'skipped', skipReason: 'noTime' }),
      'completed',
      '2027-01-25T09:00:00.000Z',
    );
    const d = checkDocument({ ...after, pastPlans: [...pastPlans, older] });
    expect(sessionIds(d, 'c1')).toEqual(sessions(plan).map((s) => s.id));
    expect(entryOf(d, `c1/${race.id}`)?.when).toEqual(exact(raced));
    expect(entriesOf(d, 'copy')).toEqual([]);
  });

  it('show a run logged by hand once when the newer one has it as done too', () => {
    const older = copyOf(logged(doc, first, { status: 'done' }), 'abandoned', AT);
    for (const newer of [logged(doc, first, { status: 'done' }), withRuns(ran, r1)]) {
      const d = checkDocument({ ...newer, pastPlans: [older] });
      expect(sessionIds(d).filter((id) => id === first.id)).toHaveLength(1);
      expect(entriesOf(d, 'copy')).toEqual([]);
    }
  });

  it('show the recorded run when the newer one has it logged by hand', () => {
    const newer = withRuns(logged(doc, first, { status: 'done' }), r1);
    const d = checkDocument({ ...newer, pastPlans: [copyOf(ran, 'abandoned', AT)] });
    const shown = calendarEntries(d).filter((e) => plannedId(e.session) === first.id);
    expect(shown.map((e) => [e.id, e.when])).toEqual([[`copy/${first.id}`, exact(r1)]]);
  });

  it('show both runs when each has another one recorded', () => {
    const r2 = record('r2', first.date, {
      start: `${first.date}T06:00:00.000Z`,
      end: `${first.date}T07:00:00.000Z`,
    });
    const newer = withRuns(logged(doc, first, { status: 'done', runId: 'r2' }), r1, r2);
    const d = checkDocument({ ...newer, pastPlans: [copyOf(ran, 'abandoned', AT)] });
    expect(entryOf(d, `c1/${first.id}`)?.when).toEqual(exact(r2));
    expect(entryOf(d, `copy/${first.id}`)?.when).toEqual(exact(r1));
  });

  it('show a recorded activity once', () => {
    const DATE = '2026-12-12';
    const hiking = change(doc, {
      op: 'addActivity',
      args: { activity: { date: DATE, type: 'hike', minutes: 90 } },
    });
    const activities: ActivityRecord[] = [
      {
        id: 'a1',
        source: { bundleId: 'com.apple.health' },
        start: `${DATE}T08:00:00.000Z`,
        end: `${DATE}T09:00:00.000Z`,
        date: DATE,
        type: 'hike',
        durationS: 3600,
      },
    ];
    const older = copyOf(hiking, 'abandoned', '2026-12-13T12:00:00.000Z');
    const d = checkDocument({ ...hiking, activities, pastPlans: [older] });
    expect(calendarEntries(d).filter((e) => e.done !== undefined)).toHaveLength(1);
    expect(entriesOf(d, 'copy')).toEqual([]);
  });
});

// A restore archives every plan it moves past at one instant, and lists them in either order
describe('plans archived at one instant in the calendar', () => {
  const FAR = '2028-03-01';
  const moved = apply(doc, { op: 'advance', args: {} }, FAR);
  const [base, recovery, raced] = moved.pastPlans as [ArchivedPlan, ArchivedPlan, ArchivedPlan];

  it('are whole, whichever way they are listed', () => {
    expect(moved.pastPlans.map((p) => p.plan.request.kind)).toEqual(['base', 'recovery', 'race']);
    expect(new Set(moved.pastPlans.map((p) => p.archivedAt)).size).toBe(1);
    const swapped = checkDocument({ ...moved, pastPlans: [raced, recovery, base] });
    for (const d of [checkDocument(moved), swapped]) {
      for (const { id, plan: p } of [base, recovery, raced]) {
        expect(
          entriesOf(d, id).map((e) => e.session.id),
          p.request.kind,
        ).toEqual(sessions(p).map((s) => s.id));
      }
    }
    expect(calendarEntries(swapped)).toEqual(calendarEntries(moved));
  });

  it('show each session once beside a second version of one of them', () => {
    const copy: ArchivedPlan = { ...raced, id: 'copy', outcome: 'abandoned' };
    for (const pastPlans of [
      [copy, raced, recovery, base],
      [raced, recovery, base, copy],
      [base, recovery, raced, copy],
    ]) {
      const d = checkDocument({ ...moved, pastPlans });
      expect(entriesOf(d, recovery.id)).toHaveLength(sessions(recovery.plan).length);
      const sessionIds = (x: TrainingDocument) => calendarEntries(x).map((e) => e.session.id);
      expect(sessionIds(d)).toEqual(sessionIds(moved));
    }
  });

  it('are ordered by the instant, whatever its offset', () => {
    // 10:00 UTC written with an offset, an hour before the copy, though its text sorts after it
    const older = { ...raced, archivedAt: `${FAR}T12:00:00.000+02:00` };
    const newer = { ...raced, id: 'copy', archivedAt: `${FAR}T11:00:00.000Z` };
    const d = { ...moved, pastPlans: [older, newer] };
    expect(entriesOf(d, 'copy')).toHaveLength(sessions(raced.plan).length);
    expect(entriesOf(d, raced.id)).toEqual([]);
  });
});

it('gives two activities of one type on one day the same record', () => {
  const DATE = '2026-12-12';
  const cycle = {
    op: 'addActivity',
    args: { activity: { date: DATE, type: 'cycle', minutes: 30 } },
  } as const;
  const entry = { id: 'e2', note: { kind: 'easeBackIn' } } as const;
  const twice = apply(change(doc, cycle), { ...cycle, entry });
  const ride: ActivityRecord = {
    id: 'a1',
    source: { bundleId: 'com.apple.health' },
    start: `${DATE}T08:00:00.000Z`,
    end: `${DATE}T08:30:00.000Z`,
    date: DATE,
    type: 'cycle',
    durationS: 1800,
  };
  const rides = calendarEntries({ ...twice, activities: [ride] }).filter(
    (e) => e.session.kind === 'activity',
  );
  expect(rides.map((e) => e.when)).toEqual([exact(ride), exact(ride)]);
});

// One entry the phone refuses would stop the whole calendar
describe('boundedTime', () => {
  const start = '2026-12-20T07:00:00.000Z';
  it.each([
    [3000, 3000],
    [2999.6, 3000],
    [0.2, 1],
    [172_801, 172_800],
    [1e18, 172_800],
  ])('gives a planned entry of %s s as %s s', (durationS, given) => {
    const when = { kind: 'local', date: '2026-12-20', time: '18:00' } as const;
    expect(boundedTime({ ...when, durationS })).toEqual({ ...when, durationS: given });
  });

  it.each([
    ['2026-12-20T08:00:00.000Z', '2026-12-20T08:00:00.000Z'],
    ['2026-12-22T07:00:01.000Z', '2026-12-22T07:00:00.000Z'],
    ['9999-12-31T00:00:00.000Z', '2026-12-22T07:00:00.000Z'],
    ['2026-12-20T06:00:00.000Z', start],
  ])('ends a finished run of up to %s at %s', (end, given) => {
    expect(boundedTime({ kind: 'exact', start, end })).toEqual({
      kind: 'exact',
      start,
      end: given,
    });
  });
});

// The server makes the calendar for anyone with its address
it('reads each record a few times at most, however many sessions there are', () => {
  let reads = 0;
  const counted = <T extends { date: IsoDate }>(item: T): T =>
    Object.defineProperty({ ...item }, 'date', {
      enumerable: true,
      get: () => {
        reads++;
        return item.date;
      },
    });
  const start = `${TODAY}T08:00:00.000Z`;
  const record = { source: { bundleId: 'com.apple.health' }, start, end: start, date: TODAY };
  const walk: ActivityRecord = { ...record, id: 'a', type: 'walk', durationS: 60 };
  const far = { ...record, id: 'r', distanceM: 1 } as RunSummary;
  const many = <T extends { id: string; date: IsoDate }>(item: T): T[] =>
    Array.from({ length: 500 }, (_, i) => counted({ ...item, id: `${item.id}${i}` }));

  const activity = sessions(
    change(doc, {
      op: 'addActivity',
      args: { activity: { date: TODAY, type: 'walk', minutes: 30 } },
    }).chain?.current.plan,
  ).find((s) => s.kind === 'activity');
  const race = sessions(plan).find((s) => s.kind === 'race');
  if (!activity || !race) throw new Error('no activity or race');
  const [week] = plan.weeks;
  if (!week) throw new Error('no week');
  const busy = {
    ...plan,
    weeks: [{ ...week, sessions: Array.from({ length: 100 }, () => [activity, race]).flat() }],
  };
  const entries = calendarEntries({ ...docOf(busy), runs: many(far), activities: many(walk) });
  expect(entries).toHaveLength(200);
  expect(reads).toBeLessThanOrEqual(3 * 1000);
});
