import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from './db.js';
import { loadDocument } from './documents.js';
import { PasswordHasher } from './passwords.js';
import { ADMIN, Browser, fastDerive, startTestServer } from './test-helpers.js';

const NOW = '2026-12-20T08:00:00Z';

// main.ts finds the root package.json from where it is built, not from src
vi.mock('./version.js', () => ({ readVersion: () => '1.2.3' }));

// As the last test version left it, with one account
function oldDatabase(file: string, passwordHash: string): DatabaseSync {
  const old = new DatabaseSync(file);
  for (const sql of MIGRATIONS.slice(0, 2)) old.exec(sql);
  old.exec('PRAGMA user_version = 2');
  old
    .prepare('INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES (?, ?, 1, ?)')
    .run(ADMIN.name, passwordHash, NOW);
  return old;
}

describe('a server that finds the database of a test version', () => {
  it('starts and signs its accounts in when it holds no training', async () => {
    const hasher = new PasswordHasher({ derive: fastDerive });
    const hash = await hasher.hash(ADMIN.password);
    const server = await startTestServer({
      now: new Date(NOW),
      hasher,
      seed: (file) => oldDatabase(file, hash).close(),
    });
    const browser = new Browser(server);
    await browser.get('/signin');
    const res = await browser.post('/signin', ADMIN);
    expect(res.status).toBe(303);
    expect((await browser.get('/admin')).status).toBe(200);
    await server.close();
  });

  it('stops with one line in the log and exit code 1 when it holds training', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plansays-old-'));
    const old = oldDatabase(join(dir, 'openrun.db'), 'x');
    old.exec(
      `INSERT INTO documents (account_id, generation, document, version, updated_at)
       VALUES (1, 'g', '{}', 0, '${NOW}')`,
    );
    old.close();
    vi.stubEnv('PUBLIC_URL', 'http://localhost:8080');
    vi.stubEnv('DATA_DIR', dir);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const exitCode = process.exitCode;
    try {
      await import('./main.js');
      expect(process.exitCode).toBe(1);
      expect(error.mock.calls).toEqual([
        [
          `The training data in ${dir} is from an earlier test version of Plan Says Run and can't be upgraded. Move the folder away and start with an empty one.`,
        ],
      ]);
    } finally {
      process.exitCode = exitCode;
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// A file saved by server 0.2.0. Later versions must keep reading it unchanged, so it is never
// regenerated or edited (see packages/training/src/format5.test.ts)
it('reads a document of the first version with format 5 without a loss', async () => {
  const text = readFileSync(
    new URL('../../training/src/fixtures/format5/document.json', import.meta.url),
    'utf8',
  );
  const server = await startTestServer({ now: new Date(NOW) });
  server.db.exec(
    `INSERT INTO accounts (name, password_hash, is_admin, created_at) VALUES ('ada', 'x', 1, '${NOW}')`,
  );
  server.db
    .prepare(
      `INSERT INTO documents (account_id, generation, document, version, updated_at)
       VALUES (1, 'g', ?, 0, ?)`,
    )
    .run(text, NOW);
  expect(loadDocument(server.db, 1)?.document).toEqual(JSON.parse(text));
  await server.close();
});
