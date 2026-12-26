import { describe, expect, it, vi } from 'vitest';
import { accessStore } from './access';

function setUp(key?: string) {
  const keychain = {
    getKey: vi.fn(async () => (key === undefined ? {} : { key })),
    setKey: vi.fn(async () => undefined),
    deleteKey: vi.fn(async () => undefined),
  };
  return { keychain, store: accessStore(keychain) };
}

describe('the access to intervals.icu', () => {
  it('has a place of its own in the Keychain, apart from the server’s key', async () => {
    const { keychain, store } = setUp('{"kind":"token","value":"t"}');
    expect(await store.read()).toEqual({ kind: 'token', value: 't' });
    await store.save({ kind: 'key', value: 'k' });
    await store.delete();
    expect(keychain.getKey).toHaveBeenCalledWith({ of: 'intervals' });
    expect(keychain.setKey).toHaveBeenCalledWith({
      key: '{"kind":"key","value":"k"}',
      of: 'intervals',
    });
    expect(keychain.deleteKey).toHaveBeenCalledWith({ of: 'intervals' });
  });

  it('is none when it is missing or damaged', async () => {
    for (const stored of [undefined, 'x', '{}', '{"kind":"other","value":"t"}']) {
      expect(await setUp(stored).store.read()).toBeUndefined();
    }
  });
});
