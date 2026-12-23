import { beforeEach, expect, it, vi } from 'vitest';

const tap = vi.hoisted(() => vi.fn());
const native = vi.hoisted(() => ({ on: false }));
vi.mock('@plansays/capacitor-watch', () => ({ AppSettings: { tap } }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }));

import { tapHaptic } from './haptics';

beforeEach(() => {
  tap.mockReset();
  tap.mockResolvedValue(undefined);
});

it('taps once on the phone', () => {
  native.on = true;
  tapHaptic();
  expect(tap).toHaveBeenCalledTimes(1);
});

it('does nothing on the web', () => {
  native.on = false;
  tapHaptic();
  expect(tap).not.toHaveBeenCalled();
});

it('a tap the phone refuses is logged, not thrown', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  native.on = true;
  tap.mockRejectedValue(new Error('nope'));
  tapHaptic();
  await vi.waitFor(() => expect(error).toHaveBeenCalled());
  error.mockRestore();
});
