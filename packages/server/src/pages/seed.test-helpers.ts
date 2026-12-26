import type { Database } from '../db.js';

export const TRAINING = {
  runId: 'run-7f3a91c2',
  planName: 'Spring Half Marathon Build',
  date: '2027-03-14',
};

/** A device and some training rows for an account, written straight to the database. */
export function seedTraining(db: Database, accountId: number): number {
  const device = db
    .prepare(
      `INSERT INTO devices (account_id, key_hash, name, client, created_at)
       VALUES (?, ?, 'iPhone', 'plansays-app', '2026-12-20T08:00:00Z')`,
    )
    .run(accountId, `key-${accountId}`);
  const document = JSON.stringify({
    plan: { name: TRAINING.planName, startDate: TRAINING.date },
    runs: [{ id: TRAINING.runId, date: TRAINING.date }],
  });
  db.prepare(
    `INSERT INTO documents (account_id, generation, document, version, updated_at)
     VALUES (?, 'g1', ?, 1, '2026-12-20T08:00:00Z')`,
  ).run(accountId, document);
  db.prepare(
    `INSERT INTO operations (account_id, version, op_id, operation, received_at, device_id, request_hash, answer)
     VALUES (?, 1, 'op1', ?, '2026-12-20T08:00:00Z', ?, 'h', '{}')`,
  ).run(
    accountId,
    JSON.stringify({ kind: 'recordRuns', runId: TRAINING.runId }),
    device.lastInsertRowid,
  );
  db.prepare(`INSERT INTO tracks (account_id, run_id, track) VALUES (?, ?, '[]')`).run(
    accountId,
    TRAINING.runId,
  );
  return Number(device.lastInsertRowid);
}

export const TRAINING_TABLES = ['devices', 'documents', 'operations', 'tracks', 'sessions'];
