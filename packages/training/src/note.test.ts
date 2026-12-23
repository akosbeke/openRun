import type { DistanceUnit } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { checkDocument } from './check.js';
import type { TrainingDocument } from './document.js';
import { chainOf } from './operation.js';
import type { PlanChange } from './operation.js';
import { changeNote } from './note.js';
import type { NoteExtra } from './note.js';
import { parseOperation } from './parse.js';
import { TODAY, parseFixtures } from './parse.fixtures.test-helpers.js';

const changes = parseFixtures.filter(
  (f): f is { op: PlanChange & typeof f.op; doc: typeof f.doc } => 'entry' in f.op,
);
const noted = (
  { op, doc }: (typeof changes)[number],
  unit: DistanceUnit,
  extra?: NoteExtra,
): PlanChange & (typeof changes)[number]['op'] => ({
  ...op,
  entry: { id: 'e1', note: changeNote(op, chainOf(doc).current.plan, unit, extra) },
});
const change = (kind: PlanChange['op']) => {
  const found = changes.find((f) => f.op.op === kind);
  if (!found) throw new Error(`no fixture for ${kind}`);
  return found;
};
const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe('changeNote', () => {
  // The server and the restore must take every change Plan Says Run makes
  it.each(changes.map((f) => [f.op.op, f] as const))(
    'the note of %s passes the checks of an operation and of a document',
    (_, fixture) => {
      for (const unit of ['km', 'mi'] as const) {
        const op = noted(fixture, unit, { activityType: 'hike' });
        expect(parseOperation(json(op), TODAY)).toEqual(op);
        const after: TrainingDocument = applyOperation(fixture.doc, op).doc;
        expect(chainOf(after).current.history[0]?.note).toEqual(op.entry.note);
        expect(checkDocument(json(after))).toEqual(after);
      }
    },
  );

  const noteOf = (kind: PlanChange['op'], unit: DistanceUnit, extra?: NoteExtra) =>
    noted(change(kind), unit, extra).entry.note;

  it('keeps the number and the unit the runner typed', () => {
    expect(noteOf('hotDay', 'mi', { value: 85 })).toMatchObject({ value: 85, unit: 'F' });
    expect(noteOf('hotDay', 'mi')).toMatchObject({ value: 86, unit: 'F' });
    expect(noteOf('hotDay', 'km')).toMatchObject({ value: 30, unit: 'C' });
    expect(noteOf('atAltitude', 'mi', { value: 5000 })).toMatchObject({ value: 5000, unit: 'ft' });
  });

  const sessionOf = ({ doc }: (typeof changes)[number], id: string) => {
    const { plan } = chainOf(doc).current;
    const found = plan.weeks.flatMap((w) => w.sessions).find((s) => s.id === id);
    if (found?.kind !== 'run') throw new Error(`no run ${id}`);
    return { session: found.nameId, date: found.date };
  };

  it('names the activity a change is made after only when it is given, and always the session', () => {
    for (const [kind, noteKind] of [
      ['easeForActivity', 'easeAfter'],
      ['shortenForActivity', 'shortenAfter'],
    ] as const) {
      const { op } = change(kind) as { op: PlanChange & { op: typeof kind } };
      const about = sessionOf(change(kind), op.args.suggestion.sessionId);
      expect(noteOf(kind, 'km')).toEqual({ kind: noteKind, ...about });
      const type = 'cycle' as const;
      expect(noteOf(kind, 'km', { activityType: type })).toEqual({
        kind: noteKind,
        ...about,
        type,
      });
    }
  });

  it('says which session and day a change is about', () => {
    const shorten = change('shortenSession') as { op: PlanChange & { op: 'shortenSession' } };
    const about = sessionOf(change('shortenSession'), shorten.op.args.sessionId);
    expect(noteOf('shortenSession', 'km')).toMatchObject(about);
    const move = change('moveSession') as { op: PlanChange & { op: 'moveSession' } };
    const { date: fromDate } = sessionOf(change('moveSession'), move.op.args.sessionId);
    expect(noteOf('moveSession', 'km')).toMatchObject({ fromDate, toDate: move.op.args.toDate });
    const add = change('addActivity') as { op: PlanChange & { op: 'addActivity' } };
    const { date, type } = add.op.args.activity;
    expect(noteOf('addActivity', 'km')).toEqual({ kind: 'addActivity', date, type });
    expect(noteOf('removeActivity', 'km')).toHaveProperty('date');
  });

  it('keeps where a race time comes from', () => {
    const { doc } = change('recalibrate');
    const result = { distanceM: 5000, timeS: 1400, date: '2026-12-06' } as const;
    const note = (source?: 'timeTrial') =>
      changeNote(
        { op: 'recalibrate', args: { result: { ...result, ...(source && { source }) } } },
        chainOf(doc).current.plan,
        'km',
      );
    expect(note('timeTrial')).toMatchObject({ kind: 'raceTime', source: 'timeTrial' });
    expect(note()).toEqual({ kind: 'raceTime', distanceM: 5000, timeS: 1400 });
  });

  it('holds a tune-up name only when the runner typed one', () => {
    const { op, doc } = change('addTuneUp') as {
      op: PlanChange & { op: 'addTuneUp' };
      doc: TrainingDocument;
    };
    const { plan } = chainOf(doc).current;
    const { date, distanceM } = op.args.race;
    const typed = {
      op: 'addTuneUp',
      args: { race: { date, distanceM, name: ' <b>x</b> ' } },
    } as const;
    const untyped = { op: 'addTuneUp', args: { race: { date, distanceM } } } as const;
    expect(changeNote(typed, plan, 'km')).toEqual({
      kind: 'tuneUp',
      date,
      distanceM,
      name: '<b>x</b>',
    });
    expect(changeNote(untyped, plan, 'km')).toEqual({ kind: 'tuneUp', date, distanceM });
  });
});
