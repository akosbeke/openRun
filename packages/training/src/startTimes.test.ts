import { InvalidRequestError, moveDays, moveSession, plannedId } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, Session } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { rebuildNext } from './chain.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { NoPlanError, makeOperation } from './operation.js';
import type { OperationBody, PlanChangeBody } from './operation.js';
import { newChainState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';
import { canSetStartTime, isStartTime, startTimeOf } from './startTimes.js';

// Week 3 of the benchmark plan runs Mon 7 Dec to Sun 13 Dec 2026
const TODAY: IsoDate = '2026-12-09';
const plan = fixturePlans.benchmark;
const doc: TrainingDocument = {
  ...emptyDocument,
  chain: rebuildNext(newChainState(plan, 'c1'), 'km'),
  unit: 'km',
};

const apply = (d: TrainingDocument, body: OperationBody, today = TODAY): TrainingDocument =>
  applyOperation(d, makeOperation(body, { today, at: `${today}T10:00:00.000Z` }, [])).doc;
const change = (d: TrainingDocument, body: PlanChangeBody): TrainingDocument =>
  apply(d, { ...body, entry: { id: 'e1', note: { kind: 'easeBackIn' } } });
const timeOp = (d: TrainingDocument, session: Session, time?: string, today = TODAY) =>
  makeOperation(
    {
      op: 'setStartTime',
      args: {
        planId: d.chain?.currentId ?? 'none',
        plannedId: plannedId(session),
        ...(time !== undefined && { time }),
      },
    },
    { today, at: `${today}T10:00:00.000Z` },
    [],
  );
const setTime = (d: TrainingDocument, session: Session, time?: string, today = TODAY) =>
  applyOperation(d, timeOp(d, session, time, today)).doc;

const planOf = (d: TrainingDocument): Plan => {
  if (d.chain === undefined) throw new Error('expected a plan');
  return d.chain.current.plan;
};
const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const planned = (d: TrainingDocument, id: string): Session => {
  const found = sessions(planOf(d)).find((s) => plannedId(s) === id);
  if (found === undefined) throw new Error(`no session planned as ${id}`);
  return found;
};
const timeOf = (d: TrainingDocument, id: string) => startTimeOf(d, planned(d, id));

// Two runs of the week from Mon 14 Dec
const week = plan.weeks.find((w) => w.startDate === '2026-12-14');
const [run, other] = (week?.sessions.filter((s) => s.kind === 'run') ?? []) as [
  RunSession,
  RunSession,
];
const past = sessions(plan).find((s) => s.kind === 'run' && s.date < TODAY) as RunSession;
const freeDay = ['14', '15', '16', '17', '18', '19', '20']
  .map((d): IsoDate => `2026-12-${d}`)
  .find((d) => !week?.sessions.some((s) => s.date === d)) as IsoDate;

describe('isStartTime', () => {
  it.each(['00:00', '07:05', '19:59', '23:59'])('takes %s', (v) => {
    expect(isStartTime(v)).toBe(true);
  });

  it.each(['24:00', '7:00', '18:60', '18:00:00', '18:00\n', '', 1800, null, undefined])(
    'refuses %j',
    (v) => {
      expect(isStartTime(v)).toBe(false);
    },
  );
});

describe('the start time of a session', () => {
  // Such as a crafted file can hold: the names are found on every object
  it.each(['constructor', '__proto__'])('is none for one with the id %s', (id) => {
    expect(startTimeOf({ startTimes: { [run.id]: '18:00' } }, { ...run, id })).toBeUndefined();
  });
});

describe('setting a start time', () => {
  it('stores it under the planned id, and changes nothing else', () => {
    const after = setTime(doc, run, '18:00');
    expect(after).toEqual({ ...doc, startTimes: { [run.id]: '18:00' } });
    expect(startTimeOf(after, run)).toBe('18:00');
    expect(startTimeOf(after, other)).toBeUndefined();
    expect(startTimeOf(doc, run)).toBeUndefined();
  });

  it('stores the time of a moved session under its planned id', () => {
    const moved = change(doc, {
      op: 'moveSession',
      args: { sessionId: run.id, toDate: freeDay },
    });
    const session = planned(moved, run.id);
    expect(session.id).not.toBe(run.id);
    expect(setTime(moved, session, '18:00').startTimes).toEqual({ [run.id]: '18:00' });
  });

  it('replaces a time', () => {
    expect(setTime(setTime(doc, run, '18:00'), run, '06:30').startTimes).toEqual({
      [run.id]: '06:30',
    });
  });

  it('removes a time, and leaves out the times after the last one', () => {
    const both = setTime(setTime(doc, run, '18:00'), other, '07:00');
    const one = setTime(both, run);
    expect(one.startTimes).toEqual({ [other.id]: '07:00' });
    const none = setTime(one, other);
    expect(none).toEqual(doc);
    expect(none).not.toHaveProperty('startTimes');
    expect(setTime(doc, run)).not.toHaveProperty('startTimes');
  });

  it('gives the same document back when nothing changes', () => {
    const timed = setTime(doc, run, '18:00');
    expect(setTime(timed, run, '18:00')).toBe(timed);
    expect(setTime(timed, other)).toBe(timed);
    expect(setTime(doc, run)).toBe(doc);
  });

  it('takes every kind of session, from today on', () => {
    for (const kind of ['run', 'race', 'strength'] as const) {
      const session = sessions(plan).find((s) => s.kind === kind && s.date >= TODAY) as Session;
      expect(startTimeOf(setTime(doc, session, '18:00'), session), kind).toBe('18:00');
      expect(startTimeOf(setTime(doc, session, '18:00', session.date), session)).toBe('18:00');
    }
    const more = change(doc, {
      op: 'addActivity',
      args: { activity: { date: '2026-12-12', type: 'hike', minutes: 90 } },
    });
    const hike = sessions(planOf(more)).find((s) => s.kind === 'activity') as Session;
    expect(startTimeOf(setTime(more, hike, '09:00'), hike)).toBe('09:00');
    const raced = change(doc, {
      op: 'addTuneUp',
      args: { race: { date: '2027-01-02', distanceM: 5000 } },
    });
    const tuneUp = sessions(planOf(raced)).find((s) => s.kind === 'tuneUp') as Session;
    expect(startTimeOf(setTime(raced, tuneUp, '10:00'), tuneUp)).toBe('10:00');
  });

  it('is refused for an unknown session and for one of the next plan', () => {
    const next = doc.chain?.next?.plan;
    const later = next && sessions(next)[0];
    if (later === undefined) throw new Error('expected a next plan');
    for (const session of [{ ...run, id: 'no-such-session' }, later]) {
      expect(() => setTime(doc, session, '18:00')).toThrow(InvalidRequestError);
      expect(() => setTime(doc, session)).toThrow(InvalidRequestError);
    }
  });

  it('is refused for a past session', () => {
    expect(canSetStartTime(plan, past, TODAY)).toBe(false);
    expect(canSetStartTime(plan, past, past.date)).toBe(true);
    expect(() => setTime(doc, past, '18:00')).toThrow(InvalidRequestError);
  });

  it('is refused for a logged session', () => {
    const logged = apply(
      setTime(doc, run, '18:00'),
      {
        op: 'logSession',
        args: {
          entry: { sessionId: run.id, date: run.date, status: 'skipped', skipReason: 'noTime' },
        },
      },
      run.date,
    );
    expect(canSetStartTime(plan, run, run.date)).toBe(true);
    expect(canSetStartTime(planOf(logged), run, run.date)).toBe(false);
    for (const time of ['18:00', undefined]) {
      expect(() => setTime(logged, run, time, run.date)).toThrow(
        expect.objectContaining({ problem: { code: 'start-time-logged' } }),
      );
    }
  });

  it('is refused without a plan', () => {
    expect(() => setTime(emptyDocument, run, '18:00')).toThrow(NoPlanError);
  });
});

describe('a start time after a plan change', () => {
  const timed = setTime(setTime(doc, run, '18:00'), other, '07:00');

  it('stays with a session that moves to another day', () => {
    const moved = change(timed, {
      op: 'moveSession',
      args: { sessionId: run.id, toDate: freeDay },
    });
    expect(planned(moved, run.id).date).toBe(freeDay);
    expect(timeOf(moved, run.id)).toBe('18:00');
    expect(timeOf(moved, other.id)).toBe('07:00');
  });

  it('stays with each of two runs that swap days', () => {
    const swapped = change(timed, {
      op: 'moveSession',
      args: { sessionId: run.id, toDate: other.date },
    });
    expect(planned(swapped, run.id).date).toBe(other.date);
    expect(planned(swapped, other.id).date).toBe(run.date);
    expect(timeOf(swapped, run.id)).toBe('18:00');
    expect(timeOf(swapped, other.id)).toBe('07:00');
  });

  it.each<[string, PlanChangeBody]>([
    [
      'shortening',
      { op: 'shortenSession', args: { sessionId: run.id, target: { seconds: 1800 } } },
    ],
    ['heat', { op: 'hotDay', args: { day: { date: run.date, celsius: 32 } } }],
    ['easing off', { op: 'easeOff', args: { window: { start: TODAY, days: 14 } } }],
    [
      'altitude',
      {
        op: 'atAltitude',
        args: { stay: { window: { start: '2026-12-14', days: 7 }, metres: 3000 } },
      },
    ],
  ])('is kept by %s and by undoing it', (_what, body) => {
    const after = change(timed, body);
    expect(planned(after, run.id)).not.toEqual(run);
    expect(timeOf(after, run.id)).toBe('18:00');
    const undone = apply(after, { op: 'undo', args: { entryId: 'e1' } });
    expect(planned(undone, run.id)).toEqual(run);
    expect(timeOf(undone, run.id)).toBe('18:00');
  });

  it('comes back when undo brings back a session a trip removed', () => {
    const away = change(timed, {
      op: 'goAway',
      args: { trip: { start: '2026-12-14', end: '2026-12-20', running: 'none' } },
    });
    expect(sessions(planOf(away)).some((s) => plannedId(s) === run.id)).toBe(false);
    const undone = apply(away, { op: 'undo', args: { entryId: 'e1' } });
    expect(timeOf(undone, run.id)).toBe('18:00');
  });
});

// The other device's change reached the server first, so the time is applied after it
describe('a start time set on another device while the plan changed', () => {
  const op = timeOp(doc, run, '18:00');
  const replayed = (d: TrainingDocument) => applyOperation(d, op).doc;
  const move = (toDate: IsoDate) =>
    change(doc, { op: 'moveSession', args: { sessionId: run.id, toDate } });

  it('lands on the same run after it swapped days with another', () => {
    const after = replayed(move(other.date));
    expect(timeOf(after, run.id)).toBe('18:00');
    expect(timeOf(after, other.id)).toBeUndefined();
  });

  it('lands on the same run after it moved', () => {
    expect(timeOf(replayed(move(freeDay)), run.id)).toBe('18:00');
  });

  it('is refused after a new plan, also when that has a session of the same id', () => {
    const { request } = fixturePlans.benchmark;
    const replaced = apply(doc, { op: 'startPlan', args: { request, id: 'p2', unit: 'km' } });
    expect(planned(replaced, run.id).id).toBe(run.id);
    expect(() => replayed(replaced)).toThrow(
      expect.objectContaining({ problem: { code: 'session-not-in-plan' } }),
    );
  });
});

describe('a start time after a new plan', () => {
  const early = setTime(doc, past, '06:00', past.date);
  const timed = setTime(early, run, '18:00');
  const startOn = (today: IsoDate, d = timed) =>
    apply(
      d,
      {
        op: 'startPlan',
        args: { request: fixturePlans.half205Hilly.request, id: 'p2', unit: 'km' },
      },
      today,
    );

  it('is dropped from the day the plan starts, and kept before it', () => {
    expect(startOn(run.date).startTimes).toEqual({ [past.id]: '06:00' });
    expect(startOn('2026-12-20').startTimes).toEqual(timed.startTimes);
  });

  it('leaves out the times when none is kept', () => {
    expect(startOn(TODAY, setTime(doc, run, '18:00'))).not.toHaveProperty('startTimes');
  });

  it('is kept when an open-ended base is only extended', () => {
    const base: TrainingDocument = {
      ...doc,
      chain: rebuildNext(newChainState(fixturePlans.baseOpenEnded, 'c1'), 'km'),
    };
    const last = sessions(planOf(base)).at(-1) as Session;
    const withLast = setTime(base, last, '18:00');
    const extended = apply(withLast, { op: 'advance', args: {} }, last.date);
    expect(planOf(extended).weeks.length).toBeGreaterThan(planOf(base).weeks.length);
    expect(extended.startTimes).toEqual({ [last.id]: '18:00' });
  });

  it('of a past session is kept when the plan moves on to the next one', () => {
    const advanced = apply(timed, { op: 'advance', args: {} }, '2027-01-25');
    expect(advanced.pastPlans).toHaveLength(1);
    expect(advanced.startTimes).toEqual(timed.startTimes);
  });
});

it('follows a moved session to the planned day new running days give it, and back on undo', () => {
  const today = '2026-12-01';
  const longRun = '2026-12-07-run-1';
  const { proposed } = moveSession(plan, longRun, '2026-12-06');
  const moved = { ...doc, chain: rebuildNext(newChainState(proposed, 'c1'), 'km') };
  const timed = setTime(moved, planned(moved, longRun), '09:00', today);
  const days = {
    availableDays: ['mon', 'tue', 'thu', 'sat'],
    longRunDay: 'sat',
    runsPerWeek: 4,
  } as const;
  const after = apply(
    timed,
    {
      op: 'changeDays',
      args: { change: { from: '2026-12-07', days } },
      entry: { id: 'e1', note: { kind: 'easeBackIn' } },
    },
    today,
  );
  expect(after.startTimes).toEqual({ '2026-12-12-run-1': '09:00' });
  expect(planned(after, '2026-12-12-run-1').date).toBe('2026-12-06');
  expect(planned(after, longRun).date).toBe('2026-12-07');
  const undone = apply(after, { op: 'undo', args: { entryId: 'e1' } }, today);
  expect(undone.startTimes).toEqual(timed.startTimes);
});

describe('a start time of a run moved before a change of days', () => {
  const today = '2026-12-01';
  const longRun = '2026-12-07-run-1';
  const entry = (id: string) => ({ id, note: { kind: 'easeBackIn' } }) as const;
  const moved = apply(
    doc,
    { op: 'moveSession', args: { sessionId: longRun, toDate: '2026-12-06' }, entry: entry('e1') },
    today,
  );
  const changedDays = (d: TrainingDocument) =>
    apply(
      d,
      {
        op: 'changeDays',
        args: {
          change: {
            from: '2026-12-07',
            days: {
              availableDays: ['mon', 'tue', 'thu', 'sat'],
              longRunDay: 'sat',
              runsPerWeek: 4,
            },
          },
        },
        entry: entry('e2'),
      },
      today,
    );

  it('goes back with it when both changes are undone at once', () => {
    const after = changedDays(setTime(moved, planned(moved, longRun), '09:00', today));
    const undone = apply(after, { op: 'undo', args: { entryId: 'e1' } }, today);
    expect(undone.startTimes).toEqual({ [longRun]: '09:00' });
  });

  it('stays when the change of days leaves the list of changes', () => {
    const after = changedDays(setTime(moved, planned(moved, longRun), '09:00', today));
    let d = setTime(after, planned(after, longRun), '06:30', today);
    const { startTimes } = d;
    const later = sessions(planOf(d)).filter((s) => s.kind === 'run' && s.date > '2027-01-03');
    const [far] = later as [Session];
    const free = moveDays(planOf(d), far.id).find((day) => !later.some((s) => s.date === day));
    if (free === undefined) throw new Error('expected a free day');
    for (let i = 0; i < 22; i++) {
      const toDate = i % 2 === 0 ? free : far.date;
      const sessionId = planned(d, far.id).id;
      d = apply(
        d,
        { op: 'moveSession', args: { sessionId, toDate }, entry: entry(`m${i}`) },
        today,
      );
    }
    expect(d.chain?.current.history.some((e) => e.id === 'e2')).toBe(false);
    expect(d.startTimes).toEqual(startTimes);
  });

  it('takes the place of the time of the run whose planned day it gets', () => {
    const target = planned(moved, '2026-12-12-run-1');
    const own = setTime(moved, planned(moved, longRun), '09:00', today);
    const after = changedDays(setTime(own, target, '18:00', today));
    expect(after.startTimes).toEqual({ '2026-12-12-run-1': '09:00' });
  });
});
