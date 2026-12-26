import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IsoDate, PlanRequest, Session } from '@plansays/engine';
import {
  applyOperation,
  emptyDocument,
  fingerprint,
  makeOperation,
  type Operation,
  type TrainingDocument,
} from '@plansays/training';
import { PasswordHasher } from './passwords.js';
import {
  connectAssistant,
  connectDevice,
  postToken,
  setUpAdmin,
  signUpRunner,
  startTestServer,
} from './test-helpers.js';

const TODAY: IsoDate = '2026-12-09';
const AT = '2026-12-09T10:00:00.000Z';
const ADA = { name: 'Ada', password: 'ada password 1' };
const REQUEST = JSON.parse(
  readFileSync(new URL('../../engine/fixtures/benchmark.json', import.meta.url), 'utf8'),
) as PlanRequest;

const fastHasher = new PasswordHasher({
  derive: (password, salt, keyBytes) =>
    Promise.resolve(
      createHash('sha256').update(password).update(salt).digest().subarray(0, keyBytes),
    ),
});

describe('an assistant connected over HTTP', () => {
  it('registers, signs in, consents, lists tools, previews and applies a change, then refreshes', async () => {
    const server = await startTestServer({ now: new Date(AT), hasher: fastHasher });
    try {
      const admin = await setUpAdmin(server);
      await signUpRunner(server, admin, ADA);
      const phone = await connectDevice(server, { ...ADA, deviceName: 'iPhone' });
      const phoneHeaders = { Authorization: `Bearer ${phone}`, 'PlanSays-Client-Version': '0.6.0' };

      // The phone starts a plan
      const startPlan = makeOperation(
        { op: 'startPlan', args: { request: REQUEST, id: 'p1', unit: 'km' } },
        { today: TODAY, at: AT },
        [],
      );
      const started = await fetch(`${server.url}/api/operations`, {
        method: 'POST',
        headers: { ...phoneHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'phone-1',
          base: 0,
          operation: startPlan,
          expect: fingerprint(applyOperation(emptyDocument, startPlan).doc),
        }),
      });
      expect(started.status).toBe(200);

      // Registration, the consent page, the code and the token exchange
      const tokens = await connectAssistant(server, ADA);
      expect(tokens.scope).not.toBe('');

      let id = 0;
      const mcp = async (method: string, params?: object, key = tokens.access_token) => {
        const res = await fetch(`${server.url}/mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2025-11-25',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, ...(params && { params }) }),
        });
        expect(res.status).toBe(200);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- answers are checked by the test
        return ((await res.json()) as any).result;
      };

      const init = await mcp('initialize', { protocolVersion: '2025-11-25', capabilities: {} });
      expect(init.serverInfo.title).toBe('Plan Says Run');
      const listed = await mcp('tools/list');
      const names = (listed.tools as { name: string }[]).map((t) => t.name);
      expect(names).toEqual(
        expect.arrayContaining(['plan_overview', 'move_session', 'apply_change']),
      );

      // A change preview, then apply
      const stored = await (
        await fetch(`${server.url}/api/document`, { headers: phoneHeaders })
      ).json();
      const {
        generation,
        version: before,
        document,
      } = stored as {
        generation: string;
        version: number;
        document: TrainingDocument;
      };
      let move: { sessionId: string; toDate: IsoDate } | undefined;
      for (const week of document.chain?.current.plan.weeks ?? []) {
        const run = week.sessions.find((s: Session) => s.kind === 'run' && s.date > TODAY);
        if (!run) continue;
        for (let i = 0; i < 7 && !move; i++) {
          const d = new Date(`${week.startDate}T00:00:00Z`);
          d.setUTCDate(d.getUTCDate() + i);
          const toDate = d.toISOString().slice(0, 10) as IsoDate;
          if (toDate > TODAY && toDate !== run.date) move = { sessionId: run.id, toDate };
        }
        if (move) break;
      }
      if (!move) throw new Error('No session to move');
      const preview = await mcp('tools/call', { name: 'move_session', arguments: move });
      expect(preview.isError).toBe(false);
      const previewId = /Preview id: (\S+)$/.exec(preview.content[0].text)?.[1];
      if (!previewId) throw new Error('No preview id');
      const applied = await mcp('tools/call', {
        name: 'apply_change',
        arguments: { preview_id: previewId },
      });
      expect(applied.isError).toBe(false);

      // The phone's next pull sees it
      const pull = await fetch(
        `${server.url}/api/operations?generation=${generation}&after=${before}`,
        { headers: phoneHeaders },
      );
      const { operations } = (await pull.json()) as {
        operations: { id: string; operation: Operation }[];
      };
      expect(operations).toHaveLength(1);
      expect(operations[0]).toMatchObject({
        id: previewId,
        operation: { op: 'moveSession', args: move },
      });

      // A refreshed access token still works
      const refreshed = await postToken(server, {
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
        client_id: tokens.clientId,
      });
      expect(refreshed.status).toBe(200);
      const next = (await refreshed.json()) as { access_token: string };
      expect(next.access_token).not.toBe(tokens.access_token);
      const again = await mcp(
        'tools/call',
        { name: 'plan_overview', arguments: {} },
        next.access_token,
      );
      expect(again.isError).toBe(false);
    } finally {
      await server.close();
    }
  });
});
