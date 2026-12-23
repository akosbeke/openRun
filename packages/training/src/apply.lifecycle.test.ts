import { InvalidRequestError, generatePlan } from '@plansays/engine';
import type { DistanceUnit, IsoDate, Plan, PlanRequest, RaceResult } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { LinedStartError, rebuildNext } from './chain.js';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { fitnessAfter } from './fitness.js';
import { makeOperation } from './operation.js';
import type { Operation, OperationBody } from './operation.js';
import { MAX_HISTORY, newChainState } from './plan.js';
import type { ChainState } from './plan.js';
import { checkDocument } from './check.js';
import { fixturePlans } from './plans.test-helpers.js';

const AT = '2027-01-25T08:00:00.000Z';
const LINE_UP_DAY = '2026-12-01';
const RACE_DATE = '2027-01-24';
const raceResult: RaceResult = { distanceM: 10000, timeS: 3000, date: RACE_DATE };

const docOf = (p: Plan, unit: DistanceUnit = 'km'): TrainingDocument => ({
  ...emptyDocument,
  chain: rebuildNext(newChainState(p, 'c1'), unit),
  unit,
  fitness: fitnessAfter([], p, { kind: 'plan', planKind: p.request.kind }, p.request.startDate),
});

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const make = (body: OperationBody, today: IsoDate = LINE_UP_DAY): Operation =>
  makeOperation(body, { today, at: AT }, []);
const applied = (doc: TrainingDocument, body: OperationBody, today?: IsoDate): TrainingDocument =>
  applyOperation(doc, make(body, today)).doc;

const chainOf = (d: TrainingDocument): ChainState => {
  if (d.chain === undefined) throw new Error('expected a plan');
  return d.chain;
};

function linedRequest(raceDate = '2027-05-02'): PlanRequest {
  const req = fixturePlans.benchmark.request;
  if (req.kind !== 'race') throw new Error('benchmark is a race request');
  return { ...req, startDate: '2026-12-28', race: { ...req.race, date: raceDate } };
}

const benchmark = docOf(fixturePlans.benchmark);
const recovery = applied(benchmark, { op: 'advance', args: {} }, '2027-01-25');
const fallback = applied(benchmark, { op: 'advance', args: {} }, '2027-02-03');
const lined = applied(benchmark, { op: 'lineUp', args: { request: linedRequest() } });
const halfRequest = fixturePlans.half205Hilly.request;

describe('applyOperation: lifecycle', () => {
  it('starts the first plan with the given id and unit', () => {
    const request = fixturePlans.benchmark.request;
    const after = applied(emptyDocument, {
      op: 'startPlan',
      args: { request, id: 'p1', unit: 'mi' },
    });
    const chain = chainOf(after);
    expect(after.unit).toBe('mi');
    expect(chain.currentId).toBe('p1');
    expect(chain.current).toEqual({ plan: generatePlan(request), history: [] });
    expect(chain.next?.plan.request).toMatchObject({ kind: 'recovery', unit: 'mi' });
    expect(after.pastPlans).toEqual([]);
    expect(after.fitness).toEqual([
      expect.objectContaining({ cause: { kind: 'plan', planKind: 'race' } }),
    ]);
  });

  it('refuses a new plan with the id of the current plan or of a past plan', () => {
    const start = (id: string) => ({
      op: 'startPlan' as const,
      args: { request: halfRequest, id, unit: 'km' as const },
    });
    expect(() => applied(benchmark, start('c1'))).toThrow(InvalidRequestError);
    const replaced = applied(benchmark, start('p2'));
    expect(() => applied(replaced, start('c1'))).toThrow(InvalidRequestError);
    expect(() => applied(replaced, start('p2'))).toThrow(InvalidRequestError);
  });

  it('replacing a plan archives it as abandoned, or completed when it was the fallback', () => {
    const replaced = applied(benchmark, {
      op: 'startPlan',
      args: { request: halfRequest, id: 'p2', unit: 'km' },
    });
    expect(chainOf(replaced).currentId).toBe('p2');
    expect(chainOf(replaced).current.plan).toEqual(fixturePlans.half205Hilly);
    expect(replaced.pastPlans).toEqual([
      {
        id: 'c1',
        plan: fixturePlans.benchmark,
        history: [],
        outcome: 'abandoned',
        archivedAt: AT,
      },
    ]);

    const fromBase = applied(fallback, {
      op: 'startPlan',
      args: { request: halfRequest, id: 'p3', unit: 'km' },
    });
    expect(fromBase.pastPlans.map((e) => [e.plan.request.kind, e.outcome, e.archivedAt])).toEqual([
      ['base', 'completed', AT],
      ['recovery', 'completed', AT],
      ['race', 'completed', AT],
    ]);
    expect(chainOf(fromBase).fallback).toBe(false);
  });

  it('replacing a plan takes the unit it is started with', () => {
    const replaced = applied(benchmark, {
      op: 'startPlan',
      args: { request: fixturePlans.benchmark.request, id: 'p2', unit: 'mi' },
    });
    expect(replaced.unit).toBe('mi');
    expect(chainOf(replaced).next?.plan.request).toMatchObject({ kind: 'recovery', unit: 'mi' });
  });

  it('advance crosses two boundaries in one operation', () => {
    const recoveryId = chainOf(benchmark).next?.id;
    expect(fallback.pastPlans.map((e) => [e.id, e.plan.request.kind])).toEqual([
      [recoveryId, 'recovery'],
      ['c1', 'race'],
    ]);
    const chain = chainOf(fallback);
    expect(chain.current.plan.request).toMatchObject({ kind: 'base', startDate: '2027-02-01' });
    expect(chain.currentId).toMatch(/-2027-02-01$/);
    expect(chain.fallback).toBe(true);
  });

  it('advance keeps one entry per past plan when one was archived before', () => {
    // The archive was written, but the chain left behind it was not, so the advance runs again
    const again = applied(
      { ...benchmark, pastPlans: recovery.pastPlans },
      { op: 'advance', args: {} },
      '2027-01-25',
    );
    expect(again.pastPlans).toEqual(recovery.pastPlans);
  });

  it('advance with nothing due returns the same document', () => {
    expect(applyOperation(benchmark, make({ op: 'advance', args: {} }, RACE_DATE)).doc).toBe(
      benchmark,
    );
  });

  it('a race result during recovery also goes onto the archived race plan', () => {
    const after = applied(
      recovery,
      { op: 'setRaceResult', args: { result: raceResult } },
      '2027-01-25',
    );
    expect(chainOf(after).raceResult).toEqual(raceResult);
    expect(after.pastPlans).toEqual([{ ...recovery.pastPlans[0], raceResult }]);

    // A recovery with weeks left is recalibrated, so the result gives a fitness entry
    const marathon = applied(
      docOf(fixturePlans.marathon315),
      { op: 'advance', args: {} },
      '2027-04-19',
    );
    const result: RaceResult = { distanceM: 42195, timeS: 11400, date: '2027-04-18' };
    const recalibrated = applied(marathon, { op: 'setRaceResult', args: { result } }, '2027-04-19');
    expect(recalibrated.fitness.at(-1)).toMatchObject({
      date: '2027-04-19',
      cause: { kind: 'raceResult' },
    });

    // On race day the race plan is not archived yet; it takes the result when it is
    const raceDay = applied(benchmark, { op: 'setRaceResult', args: { result: raceResult } });
    expect(raceDay.pastPlans).toEqual([]);
    const archived = applied(raceDay, { op: 'advance', args: {} }, '2027-01-25');
    expect(archived.pastPlans[0]?.raceResult).toEqual(raceResult);
  });

  it('a race result patches no archived plan that is not a race plan', () => {
    const [race, ...rest] = recovery.pastPlans;
    if (race === undefined) throw new Error('expected the archived race plan');
    const notRace = { ...race, plan: fixturePlans.baseOpenEnded };
    const doc = { ...recovery, pastPlans: [notRace, ...rest] };
    const after = applied(doc, { op: 'setRaceResult', args: { result: raceResult } }, '2027-01-25');
    expect(after.pastPlans).toEqual([notRace, ...rest]);
  });

  it('lining up a plan that starts today behind an open-ended base throws LinedStartError', () => {
    const base = docOf(fixturePlans.baseOpenEnded);
    const today = '2027-01-04';
    const body: OperationBody = {
      op: 'lineUp',
      args: { request: { ...linedRequest(), startDate: today } },
    };
    expect(() => applyOperation(base, make(body, today))).toThrow(LinedStartError);
  });

  it('lines up, removes the lined-up plan and dismisses the goal', () => {
    expect(chainOf(lined).lined).toEqual(linedRequest());
    const removed = applied(lined, { op: 'removeLined', args: {} });
    expect(chainOf(removed).lined).toBeUndefined();
    expect(chainOf(applied(fallback, { op: 'dismissGoal', args: {} })).goalDismissed).toBe(true);
  });

  it('choosing the unit relabels a plan by time and rebuilds the follower', () => {
    const byTime = docOf(fixturePlans.runWalkFirstTimer);
    const after = applied(byTime, { op: 'setUnit', args: { unit: 'mi' } });
    expect(after.unit).toBe('mi');
    expect(chainOf(after).current.plan.request.unit).toBe('mi');
    expect(chainOf(after).current.plan.weeks).toEqual(fixturePlans.runWalkFirstTimer.weeks);
    expect(chainOf(after).next?.plan.request.unit).toBe('mi');

    expect(applied(emptyDocument, { op: 'setUnit', args: { unit: 'mi' } })).toEqual({
      ...emptyDocument,
      unit: 'mi',
    });
  });

  it('sets the heart-rate zones, with or without a plan', () => {
    const setting = { maxHr: 190, restHr: 50 };
    expect(applied(emptyDocument, { op: 'setHr', args: { setting } }).hr).toEqual(setting);
    expect(applied(benchmark, { op: 'setHr', args: { setting } })).toEqual({
      ...benchmark,
      hr: setting,
    });
  });

  it('keeps past plans newest archivedAt first when an older change arrives later', () => {
    const start = (doc: TrainingDocument, id: string, at: string) =>
      applyOperation(
        doc,
        makeOperation(
          { op: 'startPlan', args: { request: halfRequest, id, unit: 'km' } },
          { today: LINE_UP_DAY, at },
          [],
        ),
      ).doc;
    const online = start(benchmark, 'p2', '2026-12-01T11:00:00.000Z');
    // Made offline at 10:00, sent after the 11:00 change
    const offline = start(online, 'p3', '2026-12-01T10:00:00.000Z');
    expect(offline.pastPlans.map((e) => [e.id, e.archivedAt])).toEqual([
      ['c1', '2026-12-01T11:00:00.000Z'],
      ['p2', '2026-12-01T10:00:00.000Z'],
    ]);
    expect(checkDocument(JSON.parse(JSON.stringify(offline)))).toEqual(offline);

    const advanced = applyOperation(
      offline,
      makeOperation(
        { op: 'advance', args: {} },
        { today: '2027-06-01', at: '2026-11-01T00:00:00.000Z' },
        [],
      ),
    ).doc;
    const ats = advanced.pastPlans.map((e) => Date.parse(e.archivedAt));
    expect(advanced.pastPlans.length).toBeGreaterThan(offline.pastPlans.length);
    expect(ats).toEqual([...ats].sort((a, b) => b - a));
  });

  it('places a plan archived at the same instant as a past plan first', () => {
    const at = '2026-12-01T11:00:00.000Z';
    const start = (doc: TrainingDocument, id: string) =>
      applyOperation(
        doc,
        makeOperation(
          { op: 'startPlan', args: { request: halfRequest, id, unit: 'km' } },
          { today: LINE_UP_DAY, at },
          [],
        ),
      ).doc;
    const twice = start(start(benchmark, 'p2'), 'p3');
    expect(twice.pastPlans.map((e) => [e.id, e.archivedAt])).toEqual([
      ['p2', at],
      ['c1', at],
    ]);
  });

  it('replacing a plan archived before its chain was saved keeps one entry for it', () => {
    // The recovery was archived, but the chain left behind it was not
    const archivedAgain = applied(recovery, { op: 'advance', args: {} }, '2027-02-03');
    const split = { ...recovery, pastPlans: archivedAgain.pastPlans };
    const recoveryId = chainOf(recovery).currentId;
    expect(split.pastPlans.map((e) => e.id)).toContain(recoveryId);
    expect(checkDocument(json(split))).toEqual(split);

    const after = applied(split, {
      op: 'startPlan',
      args: { request: halfRequest, id: 'p3', unit: 'km' },
    });
    expect(after.pastPlans.filter((e) => e.id === recoveryId)).toHaveLength(1);
    expect(after.pastPlans[0]).toMatchObject({ id: recoveryId, outcome: 'abandoned' });
    expect(checkDocument(json(after))).toEqual(after);
  });

  describe('every document a sequence of operations leaves passes checkDocument', () => {
    const recalibrate = (id: string, timeS: number): OperationBody => ({
      op: 'recalibrate',
      args: { result: { distanceM: 5000, timeS, date: '2026-11-28', source: 'timeTrial' } },
      entry: { id, note: { kind: 'raceTime', distanceM: 5000, timeS } },
    });
    const start = (id: string, request: PlanRequest = halfRequest): OperationBody => ({
      op: 'startPlan',
      args: { request, id, unit: 'km' },
    });

    // Applies each body in turn, a refused one leaving the document as it was; names the refused
    function sequence(bodies: OperationBody[]): { doc: TrainingDocument; refused: number[] } {
      let doc = emptyDocument;
      const refused: number[] = [];
      bodies.forEach((body, i) => {
        try {
          doc = applied(doc, body);
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          refused.push(i);
        }
        expect(checkDocument(json(doc))).toEqual(doc);
      });
      return { doc, refused };
    }

    it('refuses a change id a plan replaced before already used', () => {
      const { doc, refused } = sequence([
        start('p1', fixturePlans.benchmark.request),
        recalibrate('e1', 1500),
        start('p2'),
        recalibrate('e1', 1400),
        recalibrate('e2', 1400),
      ]);
      expect(refused).toEqual([3]);
      expect(chainOf(doc).current.history.map((e) => e.id)).toEqual(['e2']);
    });

    it('refuses a change id that left the history but is still in the fitness log', () => {
      const goals: OperationBody[] = Array.from({ length: MAX_HISTORY }, (_, i) => ({
        op: 'setGoalTime',
        args: { goalTimeS: 3000 + (i % 2) * 60 },
        entry: { id: `g${i}`, note: { kind: 'goalTime', timeS: 3000 } },
      }));
      const { doc, refused } = sequence([
        start('p1', fixturePlans.benchmark.request),
        recalibrate('e1', 1500),
        ...goals,
        recalibrate('e1', 1400),
      ]);
      expect(chainOf(doc).current.history.map((e) => e.id)).not.toContain('e1');
      expect(refused).toEqual([goals.length + 2]);
    });
  });

  const kinds: [string, TrainingDocument, OperationBody, IsoDate?][] = [
    [
      'startPlan',
      emptyDocument,
      { op: 'startPlan', args: { request: halfRequest, id: 'p1', unit: 'km' } },
    ],
    [
      'startPlan replacing',
      benchmark,
      { op: 'startPlan', args: { request: halfRequest, id: 'p1', unit: 'km' } },
    ],
    ['lineUp', benchmark, { op: 'lineUp', args: { request: linedRequest() } }],
    ['removeLined', lined, { op: 'removeLined', args: {} }],
    ['dismissGoal', fallback, { op: 'dismissGoal', args: {} }],
    [
      'setRaceResult',
      recovery,
      { op: 'setRaceResult', args: { result: raceResult } },
      '2027-01-25',
    ],
    ['advance', benchmark, { op: 'advance', args: {} }, '2027-02-03'],
    ['setUnit', benchmark, { op: 'setUnit', args: { unit: 'mi' } }],
    ['setHr', benchmark, { op: 'setHr', args: { setting: { maxHr: 190 } } }],
  ];

  it.each(kinds)('gives the same document twice for %s', (_name, start, body, today) => {
    const op = make(body, today);
    const once = applyOperation(start, op);
    expect(once).not.toEqual({ doc: start, outcome: { kind: 'none' } });
    expect(once).toEqual(applyOperation(start, op));
    expect(applyOperation(start, JSON.parse(JSON.stringify(op)))).toEqual(once);
  });
});
