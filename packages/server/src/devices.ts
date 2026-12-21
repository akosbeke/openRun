import { toAccount, type Account } from './accounts.js';
import type { AppDeps } from './app.js';
import type { Database } from './db.js';
import type { Request } from './http.js';
import { hashSecret, newSecret } from './secrets.js';

export interface Device {
  id: number;
  accountId: number;
  name: string;
  client: string;
}

const LAST_USED_STEP_MS = 60_000;
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/i;

/** Inside a transaction: a new device for the account; returns its key, sent once. */
export function createDevice(
  db: Database,
  device: { accountId: number; name: string; client: string; now: Date },
): string {
  const key = newSecret();
  db.prepare(
    'INSERT INTO devices (account_id, key_hash, name, client, created_at) VALUES (?, ?, ?, ?, ?)',
  ).run(device.accountId, hashSecret(key), device.name, device.client, device.now.toISOString());
  return key;
}

/** Inside a transaction: every live key of the account stops working. */
export function revokeAccountDevices(db: Database, accountId: number, now: Date): void {
  db.prepare('UPDATE devices SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').run(
    now.toISOString(),
    accountId,
  );
}

/** Inside a transaction: whether the device is not revoked and its account exists and is not disabled. */
export function deviceIsLive(db: Database, deviceId: number): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM devices d JOIN accounts a ON a.id = d.account_id
         WHERE d.id = ? AND d.revoked_at IS NULL AND a.disabled = 0`,
      )
      .get(deviceId) !== undefined
  );
}

/** Records a device's use, and its account's activity, at most once a minute. */
export function recordDeviceUse(
  db: Database,
  deviceId: number,
  accountId: number,
  lastUsedAt: string | null,
  now: Date,
): void {
  if (lastUsedAt !== null && now.getTime() - Date.parse(lastUsedAt) < LAST_USED_STEP_MS) return;
  db.transaction(() => {
    db.prepare('UPDATE devices SET last_used_at = ? WHERE id = ?').run(now.toISOString(), deviceId);
    db.prepare('UPDATE accounts SET last_active_at = ? WHERE id = ?').run(
      now.toISOString(),
      accountId,
    );
  });
}

interface DeviceRow {
  device_id: number;
  device_name: string;
  client: string;
  last_used_at: string | null;
  id: number;
  name: string;
  is_admin: number;
  disabled: number;
}

/**
 * The device and account of a request's `Authorization: Bearer` key, if the key is live: not
 * revoked, and its account exists and is not disabled. Records the use at most once a minute.
 * An assistant's row never signs in here: assistants use `/mcp`.
 */
export function requireDevice(
  deps: AppDeps,
  req: Request,
): { account: Account; device: Device } | undefined {
  const key = BEARER.exec(req.headers.authorization ?? '')?.[1];
  if (!key) return undefined;
  const row = deps.db
    .prepare(
      `SELECT d.id AS device_id, d.name AS device_name, d.client, d.last_used_at,
              a.id, a.name, a.is_admin, a.disabled
       FROM devices d JOIN accounts a ON a.id = d.account_id
       WHERE d.key_hash = ? AND d.client <> 'assistant' AND d.revoked_at IS NULL
         AND a.disabled = 0`,
    )
    .get(hashSecret(key)) as DeviceRow | undefined;
  if (!row) return undefined;
  recordDeviceUse(deps.db, row.device_id, row.id, row.last_used_at, deps.clock());
  req.account = row.id;
  return {
    account: toAccount(row),
    device: { id: row.device_id, accountId: row.id, name: row.device_name, client: row.client },
  };
}
