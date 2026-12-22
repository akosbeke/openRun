/// <reference types="node" />
import { readFileSync } from 'node:fs';
import type { ChangeNote } from '@openrun/engine';
import type { HistoryEntry } from './plan.js';
import { checkDocument } from './check.js';
import type { Operation } from './operation.js';
import { parseOperation } from './parse.js';

// Files saved by the first version with stored format 5 (engine 0.3.0). Runners' own data looks like
// this, so every later version must keep reading these files unchanged: never regenerate or edit
// them, also when the format grows. The app and server tests read them too
const golden = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/format5/${name}`, import.meta.url), 'utf8'));

const NOTE_KINDS: readonly ChangeNote['kind'][] = [
  'move',
  'movedToRunDay',
  'shorten',
  'easeOff',
  'goAway',
  'days',
  'style',
  'unit',
  'tuneUp',
  'goalTime',
  'easeBackIn',
  'pacesFromTraining',
  'addActivity',
  'removeActivity',
  'hotDay',
  'notHot',
  'altitude',
  'raceTime',
  'shortenAfter',
  'easeAfter',
];

describe('data saved in format 5', () => {
  it('reads a server document without a loss', () => {
    const document = golden('document.json');
    expect(checkDocument(document)).toEqual(document);
  });

  it('reads one operation of every kind of that version without a loss', () => {
    const operations = golden('operations.json') as Operation[];
    for (const op of operations) expect(parseOperation(op, '2026-12-09'), op.op).toEqual(op);
    // 36 kinds then; a later kind is not in the file
    expect(new Set(operations.map((op) => op.op)).size).toBe(36);
  });

  it('has an undo entry of every kind of change of that version', () => {
    const phone = golden('phone.json') as Record<string, string>;
    const { history } = JSON.parse(phone['openrun.plan'] ?? '') as { history: HistoryEntry[] };
    expect(new Set(history.map((h) => h.note.kind))).toEqual(new Set(NOTE_KINDS));
  });
});
