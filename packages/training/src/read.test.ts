import { EngineError, EngineFaultError, followOn } from '@plansays/engine';
import type { Plan } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { proposalOf } from './operation.js';
import type { Operation, PlanChange } from './operation.js';
import { parseFixtures } from './parse.fixtures.test-helpers.js';
import { MAX_HISTORY } from './plan.js';
import {
  describeError,
  isPlan,
  isRaceResult,
  isRecord,
  readArchived,
  readChecked,
  readHistory,
  readLined,
  readNext,
} from './read.js';
import { fixturePlans, raceChain } from './plans.test-helpers.js';

const benchmark = fixturePlans.benchmark;
const NOW = '2026-12-11T12:00:00.000Z';

const withFirstWeek = (plan: Plan, change: Record<string, unknown>) => {
  const [first, ...rest] = plan.weeks;
  return { ...plan, weeks: [{ ...first, ...change }, ...rest] } as Plan;
};

const withBadLog = (plan: Plan) => {
  const bad = { sessionId: 'nope', date: '2026-12-14', status: 'done', where: 'outdoors' };
  return { ...plan, log: [bad] } as unknown as Plan;
};

describe('the shape guards', () => {
  it('tell a record from an array, null and a primitive', () => {
    expect(isRecord({})).toBe(true);
    expect([[], null, 'a', 1].some(isRecord)).toBe(false);
  });

  it('accept a plan and refuse a plan with weeks of the wrong shape', () => {
    expect(isPlan(benchmark)).toBe(true);
    expect(isPlan({ ...benchmark, weeks: 'nope' })).toBe(false);
  });

  const withSession = (kind: string, change: Record<string, unknown>) => ({
    ...benchmark,
    weeks: benchmark.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => (s.kind === kind ? { ...s, ...change } : s)),
    })),
  });

  it.each([undefined, 'tempo-9000', 'Easy run', 'toString', 3])(
    'refuse a plan with a run named %s',
    (nameId) => {
      expect(isPlan(withSession('run', { nameId }))).toBe(false);
    },
  );

  it('refuse a plan whose race name is blank or not text', () => {
    expect(isPlan(withSession('race', {}))).toBe(true);
    expect(isPlan(withSession('race', { name: 'City 10K' }))).toBe(true);
    for (const name of ['', ' ', 3, null]) {
      expect(isPlan(withSession('race', { name }))).toBe(false);
    }
  });

  it('accept a race result and refuse one without a time', () => {
    expect(isRaceResult({ distanceM: 10000, timeS: 2970, date: '2026-12-09' })).toBe(true);
    expect(isRaceResult({ distanceM: 10000, date: '2026-12-09' })).toBe(false);
  });
});

describe('describeError', () => {
  it('names the kind of failure without quoting stored values', () => {
    expect(describeError(new SyntaxError('Unexpected token x'))).toBe('not valid JSON');
    expect(describeError(new Error('secret'))).toBe('malformed');
    expect(describeError(new EngineError('secret'))).toBe('engine fault');
    expect(describeError(new EngineFaultError('no-week-group', 'secret'))).toBe(
      'fault no-week-group',
    );
    expect(describeError(new EngineError('secret', { code: 'undo-loses-run' }))).toBe(
      'undo-loses-run',
    );
  });

  it('names the operation that hit an engine error', () => {
    const { op, doc } = parseFixtures.find(
      (f) => f.op.op === 'moveSession',
    ) as (typeof parseFixtures)[number];
    const gone = { ...op, args: { ...op.args, sessionId: 'gone' } } as Operation & PlanChange;
    const thrown = (run: () => unknown): unknown => {
      try {
        return run();
      } catch (e) {
        return e;
      }
    };
    const what = 'invalid sessionId (moveSession)';
    expect(describeError(thrown(() => applyOperation(doc, gone)))).toBe(what);
    expect(describeError(thrown(() => proposalOf(doc, gone, { today: op.today }, [])))).toBe(what);
  });
});

describe('readChecked', () => {
  it('passes a plan that holds, with no log entries dropped', () => {
    expect(readChecked(benchmark)).toEqual({ ok: true, plan: benchmark, dropped: 0 });
  });

  it('refuses a plan whose request is invalid, carrying no request', () => {
    const strength = Object.fromEntries(
      Object.entries(benchmark.request.strength).filter(([k]) => k !== 'focus'),
    );
    const request = { ...benchmark.request, strength } as unknown as Plan['request'];
    const read = readChecked({ ...benchmark, request });
    expect(read.ok).toBe(false);
    expect(!read.ok && read.request).toBeUndefined();
  });

  it('refuses a plan that fails the engine checks, carrying its request', () => {
    const read = readChecked(withFirstWeek(benchmark, { index: 99 }));
    expect(read.ok).toBe(false);
    expect(!read.ok && read.request).toEqual(benchmark.request);
  });

  it('refuses a plan with an effort that is not a whole number from 1 to 5', () => {
    const weeks = benchmark.weeks.map((w) => ({
      ...w,
      sessions: w.sessions.map((s) => (s.kind === 'run' ? { ...s, effort: 7 } : s)),
    }));
    const read = readChecked({ ...benchmark, weeks } as Plan);
    expect(!read.ok && read.message).toBe('an effort is not a whole number from 1 to 5');
  });

  it('refuses a plan of the wrong shape as malformed', () => {
    const sessions = benchmark.weeks[0]?.sessions.map((s) => ({ ...s, blocks: [null] }));
    const read = readChecked(withFirstWeek(benchmark, { sessions }));
    expect(!read.ok && read.where).toBe('malformed plan');
  });

  it('refuses a plan whose follower request is invalid', () => {
    const read = readChecked({ ...benchmark, nextPlan: { kind: 'nope' } } as unknown as Plan);
    expect(!read.ok && read.where).toMatch(/^next request: /);
  });

  it('keeps the plan without its unreadable log entries, counting them', () => {
    const read = readChecked(withBadLog(benchmark));
    expect(read.ok && read.dropped).toBe(1);
    expect(read.ok && read.plan).toEqual(benchmark);
  });
});

describe('readHistory', () => {
  const entry = (id: string, before: unknown = benchmark, appliedAt = NOW) => ({
    id,
    note: { kind: 'easeBackIn' },
    appliedAt,
    before,
  });

  it('drops entries that are malformed, have a plan that fails the checks or a time that is not a date', () => {
    const read = readHistory([
      entry('a'),
      'nope',
      entry('b', withFirstWeek(benchmark, { index: 99 })),
      entry('c', benchmark, 'yesterday'),
    ]);
    expect(read.kept.map((e) => e.id)).toEqual(['a']);
    expect(read.unusable).toBe(3);
  });

  it('drops an entry without a note it knows', () => {
    const notes = [undefined, { kind: 'magic' }, { kind: 'goalTime', timeS: 1e9 }];
    const read = readHistory([entry('a'), ...notes.map((note) => ({ ...entry('b'), note }))]);
    expect(read.kept).toEqual([entry('a')]);
    expect(read.unusable).toBe(3);
  });

  it('keeps at most MAX_HISTORY entries, newest first', () => {
    const entries = Array.from({ length: MAX_HISTORY + 2 }, (_, i) => entry(`e${i}`));
    const read = readHistory(entries);
    expect(read.kept.map((e) => e.id)).toEqual(entries.slice(0, MAX_HISTORY).map((e) => e.id));
    expect(read.unusable).toBe(0);
  });

  it('counts the log entries lost from the entries kept', () => {
    const read = readHistory([entry('a', withBadLog(benchmark))]);
    expect(read.logDropped).toBe(1);
    expect(read.kept[0]?.before).toEqual(benchmark);
  });
});

describe('readNext', () => {
  const follower = raceChain().recovery;
  const stored = (plan: unknown) => ({ plan, lined: false, id: 'b' });

  it('reads nothing as no follower, with nothing dropped', () => {
    expect(readNext(undefined, benchmark)).toEqual({ logDropped: 0 });
  });

  it('keeps a follower that follows the current plan', () => {
    const read = readNext(stored(follower), benchmark);
    expect(read).toEqual({ next: { plan: follower, lined: false, id: 'b' }, logDropped: 0 });
  });

  it('drops a follower that is not a plan, saying so', () => {
    expect(readNext({ plan: follower, lined: false }, benchmark)).toEqual({
      dropped: 'not a plan',
      logDropped: 0,
    });
  });

  it('drops a follower that fails the checks, saying why', () => {
    const read = readNext(stored(withFirstWeek(follower, { index: 99 })), benchmark);
    expect(read.next).toBeUndefined();
    expect(read.dropped).toMatch(/^rule /);
  });

  it('drops a follower that overlaps the current plan', () => {
    const read = readNext(stored(benchmark), benchmark);
    expect(read.next).toBeUndefined();
    expect(read.dropped).toMatch(/^rule /);
  });

  it('keeps a follower without its unreadable log entries, counting them', () => {
    const read = readNext(stored(withBadLog(follower)), benchmark);
    expect(read.next?.plan).toEqual(follower);
    expect(read.logDropped).toBe(1);
  });
});

describe('readLined', () => {
  const lined = followOn(benchmark);

  it('reads nothing as nothing', () => {
    expect(readLined(undefined)).toBeUndefined();
  });

  it('keeps a request that is valid', () => {
    expect(readLined(lined)).toEqual(lined);
  });

  it('drops a request that is not valid, saying why', () => {
    const read = readLined({ ...lined, startDate: '2027-13-01' });
    expect(read).toMatchObject({ dropped: 'invalid startDate' });
  });
});

describe('readArchived', () => {
  const archived = (over: Record<string, unknown> = {}) => ({
    id: 'a',
    plan: benchmark,
    history: [],
    outcome: 'completed',
    archivedAt: NOW,
    ...over,
  });

  it('reads an archived plan whole', () => {
    expect(readArchived(archived())).toEqual({
      entry: archived(),
      resultDropped: false,
      planLogDropped: 0,
      logDropped: 0,
      unusable: 0,
    });
  });

  it('counts the log entries lost from the archived plan itself', () => {
    const read = readArchived(archived({ plan: withBadLog(benchmark) }));
    expect(typeof read !== 'string' && read.planLogDropped).toBe(1);
    expect(typeof read !== 'string' && read.logDropped).toBe(0);
    expect(typeof read !== 'string' && read.entry.plan).toEqual(benchmark);
  });

  it('says a document of the wrong shape is not an archived plan', () => {
    expect(readArchived({ ...archived(), outcome: 'lost' })).toBe('not an archived plan');
    expect(readArchived({ ...archived(), end: '2026-02-30' })).toBe('not an archived plan');
  });

  it('says why a plan that fails the checks is unreadable', () => {
    expect(readArchived(archived({ plan: withFirstWeek(benchmark, { index: 99 }) }))).toMatch(
      /^rule /,
    );
  });

  it('keeps the race result of a race plan', () => {
    const raceResult = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    const read = readArchived(archived({ raceResult }));
    expect(typeof read !== 'string' && read.entry.raceResult).toEqual(raceResult);
  });

  it('drops a race result on a plan that is not a race plan, saying so', () => {
    const raceResult = { distanceM: 10000, timeS: 2970, date: '2026-12-09' };
    const read = readArchived(archived({ plan: fixturePlans.baseOpenEnded, raceResult }));
    expect(typeof read !== 'string' && read.resultDropped).toBe(true);
    expect(typeof read !== 'string' && read.entry.raceResult).toBeUndefined();
  });

  it('counts the history entries it cannot read', () => {
    const read = readArchived(archived({ history: ['nope'] }));
    expect(typeof read !== 'string' && read.unusable).toBe(1);
  });
});
