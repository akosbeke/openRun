import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isWelcomed, markWelcomed } from './welcome';
import { runWipe } from './wipe/run';

// The web wipe only touches localStorage; the native pieces are faked
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false },
  registerPlugin: () => ({}),
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {},
}));
vi.mock('./sync/serverConnect', () => ({ ServerConnect: {} }));

beforeEach(() => {
  vi.stubGlobal('localStorage', new Storage());
  vi.stubGlobal('sessionStorage', new Storage());
});
afterEach(() => vi.unstubAllGlobals());

describe('welcome flag', () => {
  it('is not welcomed on a fresh install', () => {
    expect(isWelcomed(localStorage)).toBe(false);
  });

  it('is welcomed once marked', () => {
    markWelcomed(localStorage);
    expect(isWelcomed(localStorage)).toBe(true);
  });

  it('is welcomed when the test switch is set', () => {
    vi.stubGlobal('plansaysSkipWelcome', true);
    expect(isWelcomed(localStorage)).toBe(true);
  });

  it('is cleared by Delete my data', async () => {
    markWelcomed(localStorage);
    expect(await runWipe()).toBe('deleted');
    expect(isWelcomed(localStorage)).toBe(false);
  });
});
