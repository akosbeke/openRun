import type { DistanceUnit } from '@openrun/engine';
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
  // The server and the restore must take every change openRun makes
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

  it('names the activity a change is made after only when it is given', () => {
    expect(noteOf('easeForActivity', 'km', { activityType: 'cycle' })).toEqual({
      kind: 'easeAfter',
      type: 'cycle',
    });
    expect(noteOf('shortenForActivity', 'km')).toEqual({ kind: 'shortenAfter' });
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
      args: { race: { date, distanceM, name: '<b>x</b>' } },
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
