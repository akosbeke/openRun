import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDocument } from '@openrun/training';
import { exportEverything } from '../export/useExport';
import { createConnectDeps, exportPhoneTraining } from './appSync';

const serverConnect = vi.hoisted(() => ({
  signIn: vi.fn(),
  getKey: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
}));
vi.mock('../export/useExport', () => ({ exportEverything: vi.fn() }));
vi.mock('./serverConnect', () => ({ ServerConnect: serverConnect }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('the connect flow’s client', () => {
  it('a session call carries the key it was given, not the Keychain’s', async () => {
    serverConnect.getKey.mockResolvedValue({ key: 'keychain-key' });
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(new Response(JSON.stringify({}), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetch);
    const deps = createConnectDeps(
      { doc: () => emptyDocument },
      { exportPhone: vi.fn(), exportServer: vi.fn() },
    );
    await deps.client('https://run.example.com', 'flow-key').status();
    const headers = fetch.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer flow-key');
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
