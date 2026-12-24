/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { readProblem } from '@plansays/engine';
import type { Problem } from '@plansays/engine';
import { checkDocument } from './check.js';
import type { Operation } from './operation.js';
import { parseOperation } from './parse.js';

// Files with only what export version 6 adds to format 5: start times. As with those of format 5,
// every later version must keep reading them unchanged: never regenerate or edit them. The tests of
// the app and the connector read them too
const golden = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/format6/${name}`, import.meta.url), 'utf8'));

describe('data saved in format 6', () => {
  it('reads a document with start times without a loss', () => {
    const document = golden('document.json');
    expect(document).toHaveProperty('startTimes');
    expect(checkDocument(document)).toEqual(document);
  });

  it('reads the operation that sets or removes a start time without a loss', () => {
    const operations = golden('operations.json') as Operation[];
    expect(operations.map((op) => [op.op, 'time' in op.args])).toEqual([
      ['setStartTime', true],
      ['setStartTime', false],
    ]);
    for (const op of operations) expect(parseOperation(op, '2026-12-14')).toEqual(op);
  });

  it('reads the refusal of a start time without a loss', () => {
    const problems = golden('problems.json') as Problem[];
    expect(problems.map(({ code }) => code)).toEqual(['start-time-logged']);
    for (const problem of problems) expect(readProblem(problem)).toEqual(problem);
  });
});
