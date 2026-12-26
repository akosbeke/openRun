import { vi } from 'vitest';
import type { GarminSync } from '../lib/intervals/useIntervalsSync';

export const garminSync = (overrides: Partial<GarminSync> = {}): GarminSync => ({
  available: true,
  canSignIn: true,
  name: undefined,
  state: { kind: 'off' },
  removal: undefined,
  connecting: false,
  problem: undefined,
  connect: vi.fn(async () => undefined),
  useKey: vi.fn(async () => undefined),
  disconnect: vi.fn(),
  ...overrides,
});
