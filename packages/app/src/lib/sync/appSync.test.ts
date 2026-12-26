import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDocument } from '@plansays/training';
import { exportEverything } from '../export/useExport';
import { saveFile } from '../export/saveFile';
import { appConnectFlow, createConnectDeps, exportPhoneTraining } from './appSync';

const serverConnect = vi.hoisted(() => ({
  signIn: vi.fn(),
  getKey: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
}));
vi.mock('../export/useExport', () => ({ exportEverything: vi.fn() }));
vi.mock('../export/saveFile', () => ({ saveFile: vi.fn() }));
vi.mock('./serverConnect', () => ({ ServerConnect: serverConnect }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('the connect flow’s client', () => {
  it('a session call carries the key it was given, not the Keychain’s', async () => {
    serverConnect.getKey.mockResolvedValue({ key: 'keychain-key' });
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({ app: 'plansays', server: '0.6.0' }))),
    );
    vi.stubGlobal('fetch', fetch);
    const deps = createConnectDeps(
      { doc: () => emptyDocument },
      { exportPhone: vi.fn(), exportServer: vi.fn() },
      () => 'hu-HU',
    );
    await deps.client('https://run.example.com', 'flow-key').status();
    const headers = fetch.mock.calls.at(-1)?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer flow-key');
    expect(headers['PlanSays-Language']).toBe('hu-HU');
    expect(serverConnect.getKey).not.toHaveBeenCalled();
  });
});

describe('exporting the phone before a connect', () => {
  it('resolves whether the runner shared the file', async () => {
    vi.mocked(exportEverything).mockResolvedValueOnce({ note: 'gaps', shared: true });
    expect(await exportPhoneTraining('1.0.0')).toBe(true);
    vi.mocked(exportEverything).mockResolvedValueOnce({ note: undefined, shared: false });
    expect(await exportPhoneTraining('1.0.0')).toBe(false);
  });

  it('throws when the export failed', async () => {
    vi.mocked(exportEverything).mockResolvedValueOnce({ note: 'failed', shared: false });
    await expect(exportPhoneTraining('1.0.0')).rejects.toThrow('failed');
  });
});

describe('a cancelled share while connecting', () => {
  const choose = async (keep: 'phone' | 'server') => {
    serverConnect.getKey.mockResolvedValue({ key: 'flow-key' });
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            app: 'plansays',
            server: '0.6.0',
            generation: 'gen-1',
            version: 4,
            document: emptyDocument,
          }),
        ),
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const flow = appConnectFlow({ doc: () => emptyDocument }, '1.0.0', () => 'en-IE')(vi.fn());
    await flow.resumeChoice({
      address: 'https://run.example.com',
      account: 'Runner',
      generation: 'gen-1',
    });
    return { result: await flow.finishChoice(keep), fetch };
  };

  it.each(['phone', 'server'] as const)(
    'keeping the %s changes nothing and ends cancelled',
    async (keep) => {
      vi.mocked(exportEverything).mockResolvedValue({ note: undefined, shared: false });
      vi.mocked(saveFile).mockResolvedValue(false);
      const { result, fetch } = await choose(keep);
      expect(result).toEqual({ kind: 'cancelled' });
      // Only the read of the server's document, after its version: nothing was uploaded
      expect(fetch.mock.calls.map(([url, init]) => `${init?.method} ${String(url)}`)).toEqual([
        'GET https://run.example.com/health',
        'GET https://run.example.com/api/document',
      ]);
    },
  );
});
