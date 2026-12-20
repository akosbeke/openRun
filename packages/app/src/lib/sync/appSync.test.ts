import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDocument } from '@openrun/training';
import { createConnectDeps } from './appSync';

const serverConnect = vi.hoisted(() => ({
  signIn: vi.fn(),
  getKey: vi.fn(),
  setKey: vi.fn(),
  deleteKey: vi.fn(),
}));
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
