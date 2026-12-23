import { textFor } from '@plansays/text';
import { expect, it } from 'vitest';
import type { SyncStatus } from '../lib/sync/controller';
import { servedNotice, servedRow } from './status';

const text = textFor('en');
const now = new Date('2026-12-16T12:00:00Z');
const row = (status: SyncStatus, unsent = 0) => servedRow(status, unsent, now, text);
const notice = (status: SyncStatus, unsent = 0) => servedNotice(status, unsent, now, text);
const address = 'https://run.example.com';
const side = { runs: 0, training: false };

const HEALTHY: [string, SyncStatus][] = [
  ['up to date', { kind: 'upToDate', at: '2026-12-16T11:55:00Z' }],
  ['sending', { kind: 'waiting', count: 1, offline: false }],
  ['offline with nothing to send', { kind: 'waiting', count: 0, offline: true }],
  ['a change to check again', { kind: 'recheck', change: { op: 'undo' }, behind: 0 }],
];
const PROBLEMS: [string, SyncStatus][] = [
  ['offline', { kind: 'waiting', count: 2, offline: true }],
  ['updateServer', { kind: 'updateServer', count: 2 }],
  ['updateApp', { kind: 'updateApp' }],
  ['tooLarge', { kind: 'tooLarge' }],
  ['broken', { kind: 'broken', reason: 'invalid' }],
  ['stopped', { kind: 'stopped' }],
  ['signed out', { kind: 'disconnected', address }],
  ['replaced', { kind: 'choose', phone: side, server: side }],
];

it('says the same as the phone while all is well', () => {
  expect(HEALTHY.map(([, status]) => row(status))).toEqual([
    { title: 'Up to date', sub: 'Synced 5 minutes ago', tone: 'good', action: 'syncNow' },
    { title: '1 change waiting', tone: 'warn', action: 'syncNow' },
    {
      title: 'No changes waiting',
      sub: "Can't reach the server.",
      tone: 'warn',
      action: 'tryAgain',
    },
    { title: '1 change waiting', sub: 'Check a change again on Today.', tone: 'warn' },
  ]);
  expect(HEALTHY.map(([, status]) => notice(status))).toEqual(HEALTHY.map(() => undefined));
});

it.each(PROBLEMS)('names no phone, and says in a notice what the row says: %s', (_, status) => {
  const { title, sub } = row(status, 2);
  expect(`${title} ${sub}`).not.toMatch(/phone|Update Plan Says Run/);
  expect(notice(status, 2)?.text).toBe(sub);
});

it.each([
  ['offline', 'tryAgain'],
  ['updateServer', 'tryAgain'],
  ['updateApp', 'reload'],
  ['tooLarge', 'reload'],
  ['broken', 'tryAgain'],
  ['stopped', 'tryAgain'],
  ['signed out', 'signIn'],
  ['replaced', 'reload'],
])('%s: the action is %s', (name, action) => {
  const status = new Map(PROBLEMS).get(name);
  if (status === undefined) throw new Error(`no status ${name}`);
  expect(row(status, 2).action).toBe(action);
  expect(notice(status, 2)?.action).toBe(action);
});

it('has no notice for an end that lost nothing, as the page is leaving', () => {
  expect(notice({ kind: 'disconnected', address })).toBeUndefined();
  expect(notice({ kind: 'choose', phone: side, server: side })).toBeUndefined();
});
