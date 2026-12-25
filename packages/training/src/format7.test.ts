/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { checkPlan, readProblem } from '@plansays/engine';
import type { Plan, Problem } from '@plansays/engine';
import { applyOperation } from './apply.js';
import { checkDocument } from './check.js';
import type { Operation } from './operation.js';
import { parseOperation } from './parse.js';

// Files with only what export version 7 adds to format 6: sessions moved to another week. As with
// those of format 5, every later version must keep reading them unchanged: never regenerate or edit
// them. The tests of the app and the connector read them too
const golden = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/format7/${name}`, import.meta.url), 'utf8'));

// The planned days of the sessions a week holds from other weeks, by the start of that week
const fromOtherWeeks = ({ weeks }: Plan) =>
  weeks.flatMap((w) =>
    w.sessions.flatMap((s) => {
      const from = 'movedFrom' in s ? s.movedFrom : undefined;
      const home = weeks.filter((o) => from !== undefined && o.startDate <= from).at(-1);
      return home === undefined || home === w ? [] : [[w.startDate, s.kind, from]];
    }),
  );

describe('data saved in format 7', () => {
  it('reads a plan with sessions in another week without a loss', () => {
    const document = golden('document.json');
    const read = checkDocument(document);
    expect(read).toEqual(document);
    const plan = read.chain?.current.plan as Plan;
    expect(fromOtherWeeks(plan)).toEqual([
      ['2026-11-30', 'run', '2026-12-07'],
      ['2026-12-14', 'run', '2026-12-12'],
      ['2026-12-14', 'strength', '2026-12-09'],
    ]);
    expect(plan.log).toHaveLength(1);
    expect(() => checkPlan(plan)).not.toThrow();
  });

  it('reads the moves to another week without a loss, and undoes them', () => {
    const operations = golden('operations.json') as Operation[];
    expect(operations.map(({ op }) => op)).toEqual(['moveSession', 'moveSession', 'moveSession']);
    for (const op of operations) expect(parseOperation(op, '2026-12-08')).toEqual(op);
    const last = operations.at(-1) as Operation;
    const undo = { ...last, op: 'undo', args: { entryId: 'e2' } } as Operation;
    const { doc } = applyOperation(checkDocument(golden('document.json')), undo);
    expect(fromOtherWeeks(doc.chain?.current.plan as Plan)).toEqual([
      ['2026-11-30', 'run', '2026-12-07'],
    ]);
  });

  it('reads the refusals that came with them without a loss', () => {
    const problems = golden('problems.json') as Problem[];
    expect(problems.map(({ code }) => code)).toEqual([
      'move-race-week',
      'days-moved-runs',
      'next-moved-session',
    ]);
    for (const problem of problems) expect(readProblem(problem)).toEqual(problem);
  });
});
