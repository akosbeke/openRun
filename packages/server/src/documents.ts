import { randomUUID } from 'node:crypto';
import type { RunRecord, TrackPoint } from '@plansays/engine';
import { checkDocument, type TrainingDocument } from '@plansays/training';
import type { Database } from './db.js';

/** Where an account's history stands: `generation` is new whenever the document row is created. */
export interface Position {
  generation: string;
  version: number;
}

export interface Stored extends Position {
  document: TrainingDocument;
}

export function readPosition(db: Database, accountId: number): Position | undefined {
  return db
    .prepare('SELECT generation, version FROM documents WHERE account_id = ?')
    .get(accountId) as Position | undefined;
}

/** The id of the operation that gave a version; none for the version of an upload. */
export function operationAt(db: Database, accountId: number, version: number): string | undefined {
  const row = db
    .prepare('SELECT op_id FROM operations WHERE account_id = ? AND version = ?')
    .get(accountId, version) as { op_id: string } | undefined;
  return row?.op_id;
}

/** When the account's training last changed, as an ISO instant. */
export function readUpdatedAt(db: Database, accountId: number): string | undefined {
  const row = db.prepare('SELECT updated_at FROM documents WHERE account_id = ?').get(accountId) as
    { updated_at: string } | undefined;
  return row?.updated_at;
}

/** The account's document, checked; a row that no longer checks throws, so the account gets 500. */
export function loadDocument(db: Database, accountId: number): Stored | undefined {
  const row = db
    .prepare('SELECT generation, version, document FROM documents WHERE account_id = ?')
    .get(accountId) as (Position & { document: string }) | undefined;
  if (!row) return undefined;
  return { ...row, document: checkDocument(JSON.parse(row.document)) };
}

/** Inside a transaction: the account's first document, at version 0. Returns its generation. */
export function createDocument(
  db: Database,
  accountId: number,
  document: TrainingDocument,
  now: Date,
): string {
  const generation = randomUUID();
  db.prepare(
    'INSERT INTO documents (account_id, generation, document, version, updated_at) VALUES (?, ?, ?, 0, ?)',
  ).run(accountId, generation, JSON.stringify(document), now.toISOString());
  return generation;
}

export function updateDocument(
  db: Database,
  accountId: number,
  document: TrainingDocument,
  version: number,
  now: Date,
): void {
  db.prepare(
    'UPDATE documents SET document = ?, version = ?, updated_at = ? WHERE account_id = ?',
  ).run(JSON.stringify(document), version, now.toISOString(), accountId);
}

/** Inside a transaction: the account's document, log and tracks. */
export function clearTraining(db: Database, accountId: number): void {
  for (const table of ['tracks', 'operations', 'documents']) {
    db.prepare(`DELETE FROM ${table} WHERE account_id = ?`).run(accountId);
  }
}

export function writeTrack(
  db: Database,
  accountId: number,
  runId: string,
  track: readonly TrackPoint[],
): void {
  db.prepare(
    'INSERT INTO tracks (account_id, run_id, track) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET track = excluded.track',
  ).run(accountId, runId, JSON.stringify(track));
}

export function removeTracks(db: Database, accountId: number, runIds: readonly string[]): void {
  const remove = db.prepare('DELETE FROM tracks WHERE account_id = ? AND run_id = ?');
  for (const id of runIds) remove.run(accountId, id);
}

/**
 * Inside a transaction: the tracks of runs just recorded. Of records with one id the last counts,
 * as in the document; a run the document keeps without a track loses a stored one.
 */
export function recordTracks(
  db: Database,
  accountId: number,
  document: TrainingDocument,
  records: readonly RunRecord[],
): void {
  const latest = new Map(records.map((r) => [r.id, r]));
  const tracked = new Set(document.runs.filter((r) => r.hasTrack).map((r) => r.id));
  for (const [id, record] of latest) {
    if (tracked.has(id)) writeTrack(db, accountId, id, record.track);
    else removeTracks(db, accountId, [id]);
  }
}

export function readTrack(db: Database, accountId: number, runId: string): string | undefined {
  const row = db
    .prepare('SELECT track FROM tracks WHERE account_id = ? AND run_id = ?')
    .get(accountId, runId) as { track: string } | undefined;
  return row?.track;
}
