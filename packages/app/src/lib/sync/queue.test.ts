import type { IsoDate, RunRecord } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { applyOperation, emptyDocument, fingerprint, makeOperation } from '@plansays/training';
import type { Operation, OperationBody, TrainingDocument } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { chainOf } from '../export/collect';
import type { ExportTraining } from '../export/collect';
import exampleJson from '../export/example-export.json';
import type { SendAnswer } from './client';
import {
  applyLog,
  changeOf,
  enqueue,
  nextToSend,
  onAnswer,
  rebuild,
  resolveRecheck,
} from './queue';
import type { SyncState } from './types';

const today = '2026-12-16' as IsoDate;
const now = { today, at: '2026-12-16T09:30:00.000Z' };
const later = '2026-12-16T10:00:00.000Z';

const doc: TrainingDocument = {
  ...emptyDocument,
  chain: chainOf((exampleJson as unknown as { training: ExportTraining }).training),
  unit: 'mi',
};

const make = (body: OperationBody): Operation => makeOperation(body, now, []);
const goalTime = (id: string, goalTimeS: number): Operation =>
  make({
    op: 'setGoalTime',
    args: { goalTimeS },
    entry: { id, note: { kind: 'goalTime', timeS: goalTimeS } },
  });
const badMove = (id: string): Operation =>
  make({
    op: 'moveSession',
    args: { sessionId: 'no-such-session', toDate: '2026-12-20' as IsoDate },
    entry: {
      id,
      note: { kind: 'move', session: 'easy', fromDate: '2026-12-19', toDate: '2026-12-20' },
    },
  });
const record: RunRecord = {
  id: 'r1',
  source: { bundleId: 'com.apple.health' },
  start: '2026-12-15T09:00:00.000Z',
  end: '2026-12-15T09:25:00.000Z',
  date: '2026-12-15' as IsoDate,
  location: 'outdoor',
  distanceM: 5000,
  movingS: 1500,
  elapsedS: 1600,
  track: [],
};
const runs = make({ op: 'recordRuns', args: { records: [record] } });

const entryAt = (queue: SyncState['queue'], i: number) => {
  const entry = queue[i];
  if (entry === undefined) throw new Error(`no queue entry ${i}`);
  return entry;
};

const empty: SyncState = {
  connection: { address: 'https://run.example.com', account: 'a', generation: 'gen-1' },
  confirmed: { version: 3, doc },
  queue: [],
};
const withQueue = (...ops: Operation[]): SyncState =>
  ops.reduce((s, op, i) => enqueue(s, op, doc, `id-${i}`), empty);

const applied = (state: SyncState, version: number, op: Operation): SendAnswer => ({
  status: 'applied',
  generation: 'gen-1',
  version,
  fingerprint: fingerprint(applyOperation(state.confirmed.doc, op).doc),
  outcome: { kind: 'none' },
});

describe('queue rules', () => {
  it('enqueue sets expect only for kinds that need it', () => {
    const s = enqueue(enqueue(empty, goalTime('e1', 3000), doc, 'a'), runs, doc, 'b');
    expect(s.queue.map((e) => [e.id, e.base, e.expect])).toEqual([
      ['a', 3, fingerprint(doc)],
      ['b', 3, undefined],
    ]);
    expect('expect' in (s.queue[1] ?? {})).toBe(false);
  });

  it('rebuild equals confirmed with the queue applied in order', () => {
    const one = goalTime('e1', 3000);
    const two = goalTime('e2', 3100);
    const r = rebuild(withQueue(one, runs, two));
    const expected = [one, runs, two].reduce((d, op) => applyOperation(d, op).doc, doc);
    expect(r.doc).toEqual(expected);
    expect(r.dropped).toEqual([]);
    expect(r.state.queue).toHaveLength(3);
  });

  it('rebuild drops a queued change that no longer applies and names it', () => {
    const state = withQueue(goalTime('e1', 3000), badMove('e2'), runs);
    const r = rebuild(state);
    expect(r.dropped.map((e) => e.id)).toEqual(['id-1']);
    expect(r.state.queue.map((e) => e.id)).toEqual(['id-0', 'id-2']);
    expect(r.doc).toEqual(applyOperation(applyOperation(doc, goalTime('e1', 3000)).doc, runs).doc);
  });

  it('rebuild rethrows an error that is not a refusal', () => {
    const broken = { ...runs, op: 'nonsense' } as unknown as Operation;
    expect(() => rebuild(withQueue(broken))).toThrow();
  });

  it('rebuild releases a recheck hold on a change it drops', () => {
    const held: SyncState = {
      ...withQueue(badMove('e1')),
      hold: { kind: 'recheck', id: 'id-0', version: 4, document: doc },
    };
    expect(rebuild(held).state.hold).toBeUndefined();
  });

  it('nextToSend is empty while held', () => {
    const state = withQueue(goalTime('e1', 3000));
    expect(nextToSend(state)?.id).toBe('id-0');
    expect(nextToSend({ ...state, hold: { kind: 'updateApp' } })).toBeUndefined();
    expect(nextToSend(empty)).toBeUndefined();
  });

  it('applied with the next version moves the change into the confirmed copy', () => {
    const op = goalTime('e1', 3000);
    const state = withQueue(op, runs);
    const entry = entryAt(state.queue, 0);
    const step = onAnswer(state, entry, applied(state, 4, op), later);
    expect(step.effect).toBe('none');
    expect(step.state.confirmed).toEqual({
      version: 4,
      last: 'id-0',
      doc: applyOperation(doc, op).doc,
    });
    expect(step.state.queue.map((e) => e.id)).toEqual(['id-1']);
    expect(step.state.syncedAt).toBeUndefined();
    const last = onAnswer(
      step.state,
      entryAt(step.state.queue, 0),
      applied(step.state, 5, runs),
      later,
    );
    expect(last.state.queue).toEqual([]);
    expect(last.state.syncedAt).toBe(later);
  });

  it('applied with a version gap asks to catch up and keeps the entry', () => {
    const op = goalTime('e1', 3000);
    const state = withQueue(op);
    const step = onAnswer(state, entryAt(state.queue, 0), applied(state, 6, op), later);
    expect(step).toEqual({ state, effect: 'catchUp' });
  });

  it('applied whose plan fingerprint differs asks to download', () => {
    const op = goalTime('e1', 3000);
    const state = withQueue(op);
    const answer = { ...applied(state, 4, op), fingerprint: 'other' } as SendAnswer;
    const step = onAnswer(state, entryAt(state.queue, 0), answer, later);
    expect(step.effect).toBe('download');
    expect(step.state.queue).toEqual([]);
    expect(step.state.confirmed.version).toBe(4);
  });

  it("recheck holds the queue at that change with the server's document and catches up", () => {
    const state = withQueue(goalTime('e1', 3000));
    const step = onAnswer(
      state,
      entryAt(state.queue, 0),
      { status: 'recheck', version: 5, document: doc },
      later,
    );
    expect(step.state.hold).toEqual({ kind: 'recheck', id: 'id-0', version: 5, document: doc });
    expect(step.state.queue).toEqual(state.queue);
    // The held change was not applied: catching up gives the plan the server applied it to
    expect(step.effect).toBe('catchUp');
  });

  it('refused removes the change and names it', () => {
    const state = withQueue(goalTime('e1', 3000), runs);
    const step = onAnswer(
      state,
      entryAt(state.queue, 0),
      { status: 'refused', error: { name: 'InvalidRequestError', problem: { code: 'move-race' } } },
      later,
    );
    expect(step.state.queue.map((e) => e.id)).toEqual(['id-1']);
    expect(step.refused).toEqual({
      change: { note: { kind: 'goalTime', timeS: 3000 } },
      reason: { code: 'move-race' },
    });
    const bare = onAnswer(
      state,
      entryAt(state.queue, 1),
      { status: 'refused', error: { name: 'InvalidDocumentError' } },
      later,
    );
    expect(bare.refused).toEqual({
      change: { op: 'recordRuns' },
      reason: 'notAllowed',
    });
  });

  it.each(['updateServer', 'updateApp', 'tooLarge'] as const)(
    'update the server, update the app and too large hold the queue: %s',
    (status) => {
      const state = withQueue(runs);
      const step = onAnswer(state, entryAt(state.queue, 0), { status }, later);
      expect(step.state.hold).toEqual({ kind: status });
      expect(step.state.queue).toEqual(state.queue);
    },
  );

  it.each(['idReused', 'invalid'] as const)(
    'id reused and invalid hold the queue as broken: %s',
    (status) => {
      const state = withQueue(runs);
      const step = onAnswer(state, entryAt(state.queue, 0), { status }, later);
      expect(step.state.hold).toEqual({ kind: 'broken', reason: status });
    },
  );

  it('unauthorized asks to disconnect; offline changes nothing', () => {
    const state = withQueue(runs);
    const entry = entryAt(state.queue, 0);
    expect(onAnswer(state, entry, { status: 'unauthorized' }, later)).toEqual({
      state,
      effect: 'disconnect',
    });
    expect(onAnswer(state, entry, { status: 'offline' }, later)).toEqual({
      state,
      effect: 'none',
    });
    expect(onAnswer(state, entry, { status: 'download' }, later)).toEqual({
      state,
      effect: 'download',
    });
  });

  it('a change whose answer was lost leaves the queue in catch-up', () => {
    // The server applied it as version 4, then another device made 5; the resend answers 5
    const op = goalTime('e1', 3000);
    const state = withQueue(op);
    const step = onAnswer(state, entryAt(state.queue, 0), applied(state, 5, op), later);
    expect(step.effect).toBe('catchUp');
    const caught = applyLog(step.state, [
      { version: 4, id: 'id-0', operation: op },
      { version: 5, id: 'other', operation: runs },
    ]);
    expect(caught.queue).toEqual([]);
    expect(caught.confirmed.version).toBe(5);
    expect(caught.confirmed.doc).toEqual(applyOperation(applyOperation(doc, op).doc, runs).doc);
  });

  it('applyLog keeps queued changes the log does not contain', () => {
    const state = withQueue(goalTime('e1', 3000), runs);
    const caught = applyLog(state, [{ version: 4, id: 'other', operation: goalTime('e9', 2900) }]);
    expect(caught.queue.map((e) => e.id)).toEqual(['id-0', 'id-1']);
    expect(caught.confirmed.version).toBe(4);
  });

  it.each([
    ['starts at the confirmed version', 3],
    ['starts below the confirmed version', 2],
    ['skips a version', 5],
  ])('applyLog throws when a page %s', (_name, version) => {
    const state = withQueue(runs);
    expect(() =>
      applyLog(state, [{ version, id: 'other', operation: goalTime('e9', 2900) }]),
    ).toThrow(/does not follow/);
  });

  it('applyLog throws on a gap inside a page', () => {
    const page = [
      { version: 4, id: 'a', operation: goalTime('e8', 2900) },
      { version: 6, id: 'b', operation: goalTime('e9', 2800) },
    ];
    expect(() => applyLog(empty, page)).toThrow(/does not follow/);
  });

  describe('after a recheck', () => {
    const server = applyOperation(doc, goalTime('e9', 2900)).doc;
    const held = (): SyncState => ({
      ...withQueue(goalTime('e1', 3000), runs),
      hold: { kind: 'recheck', id: 'id-0', version: 4, document: server },
    });

    it("apply after a recheck resends with a new id on the server's version and its fingerprint", () => {
      const s = resolveRecheck(held(), 'apply', 'new-id');
      expect(s.hold).toBeUndefined();
      expect(s.queue[0]).toEqual({
        id: 'new-id',
        base: 4,
        operation: goalTime('e1', 3000),
        expect: fingerprint(server),
      });
      expect(s.queue[1]?.id).toBe('id-1');
    });

    it('drop after a recheck removes it and releases the queue', () => {
      const s = resolveRecheck(held(), 'drop', 'new-id');
      expect(s.hold).toBeUndefined();
      expect(s.queue.map((e) => e.id)).toEqual(['id-1']);
    });

    it('resolving without a recheck hold throws', () => {
      expect(() => resolveRecheck(withQueue(runs), 'drop', 'x')).toThrow();
    });
  });

  it('a plan change is worded from its note, any other by a plain label', () => {
    const label = (op: Operation) =>
      textFor('en').data.changeName(changeOf(op), { unit: 'km', today });
    expect(label(goalTime('e1', 3000))).toBe('Goal time: 50:00');
    expect(label(runs)).toBe('Logged run');
    expect(label(make({ op: 'advance', args: {} }))).toBe('Next plan started');
    const link = { runId: 'r1', sessionId: 's1', moveEntryId: 'm1' };
    expect(label(make({ op: 'linkRun', args: link }))).toBe('Linked run');
    expect(label(make({ op: 'unlinkRun', args: { runId: 'r1' } }))).toBe('Unlinked run');
  });
});
