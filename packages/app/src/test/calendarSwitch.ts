import { vi } from 'vitest';
import type { CalendarSwitch } from '../lib/calendar/useCalendarSync';

export const calendarSwitch = (overrides: Partial<CalendarSwitch> = {}): CalendarSwitch => ({
  on: false,
  state: 'off',
  removeFailed: undefined,
  notKept: undefined,
  unread: undefined,
  turnOn: vi.fn(async () => undefined),
  turnOff: vi.fn(),
  ...overrides,
});
