import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, vi } from 'vitest';
import { openPlace } from '../lib/navigation';
import { fixturePlans, milesPlan, repeatedWeekPlan } from '../test/plans';
import { proposing } from '../test/propose';
import type { CalendarSwitch } from '../lib/calendar/useCalendarSync';
import type { SyncStatus } from '../lib/sync/controller';
import { Settings } from './Settings';

type Props = ComponentProps<typeof Settings>;

const show = (overrides: Partial<Props> = {}) => {
  const props: Props = {
    date: '2026-12-15',
    native: true,
    plan: fixturePlans.benchmark,
    today: '2026-12-15',
    pendingIds: [],
    propose: vi.fn(),
    unit: 'km',
    onUnit: vi.fn(),
    zones: { maxHr: 198, maxHrFrom: 'age', limitsFrom: 'max', limits: [118, 138, 158, 178] },
    watch: { kind: 'idle' },
    clearFailed: false,
    onWatchOn: vi.fn(),
    onWatchOff: vi.fn(),
    health: { access: 'notAsked', readBackAsked: true, onAllow: vi.fn() },
    theme: 'system',
    onTheme: vi.fn(),
    language: 'device',
    onLanguage: vi.fn(),
    version: '0.1.0',
    server: {
      sync: undefined,
      status: undefined,
      connect: vi.fn(),
      disconnect: vi.fn(),
      flow: vi.fn(),
    },
    ...overrides,
  };
  render(<Settings {...props} />);
  return props;
};

const calendarSwitch = (overrides: Partial<CalendarSwitch> = {}): CalendarSwitch => ({
  on: false,
  state: 'off',
  removeFailed: false,
  notKept: undefined,
  unread: undefined,
  turnOn: vi.fn(async () => undefined),
  turnOff: vi.fn(),
  ...overrides,
});
// The switch, which its sub line describes
const calendarRow = (description: string) =>
  screen.getByRole<HTMLInputElement>('switch', { name: 'Calendar', description });

const openedFrom = (state: object) => {
  history.replaceState(state, '', '#/settings');
  openPlace();
};

const pressed = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('button')
    .map((b) => [b.textContent, b.getAttribute('aria-pressed')]);

describe('Settings', () => {
  afterEach(() => openedFrom({ index: 0 }));

  it('lists a server row after Watch and Health and Your data after Appearance on the iPhone', () => {
    show();
    const labels = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(labels).toEqual(['You', 'Watch and Health', 'Appearance', 'About']);
    const rows = screen.getAllByRole('link').map((a) => a.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows.indexOf('Your server Not connected')).toBeGreaterThan(
      rows.findIndex((t) => t?.startsWith('Heart rate zones')),
    );
    expect(rows.indexOf('Your data')).toBeGreaterThan(rows.indexOf('Your server Not connected'));
  });

  it('leaves out the server row on the web build but keeps Your data', () => {
    show({ native: false });
    expect(screen.queryByRole('link', { name: /^Your server/ })).toBeNull();
    expect(screen.queryByText('Connect a server')).toBeNull();
    expect(screen.getByRole('link', { name: 'Your data' }).getAttribute('href')).toBe(
      '#/settings/data?date=2026-12-15',
    );
  });

  it('has the group of the web view before Appearance', () => {
    show({ native: false, served: <h2>Your server</h2> });
    const labels = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(labels).toEqual(['You', 'Your server', 'Appearance', 'About']);
  });

  it('puts the server and the data in panels without a group label', () => {
    show();
    for (const name of [/^Your server/, 'Your data']) {
      const group = screen.getByRole('link', { name }).closest('.group');
      expect(group?.querySelector('h2')).toBeNull();
    }
  });

  it.each([
    [true, 'device', 'Language English Same as phone'],
    [false, 'device', 'Language English Same as browser'],
    [true, 'hu', 'Language Magyar'],
  ] as const)('shows the language (iPhone: %s, chosen: %s)', (native, language, row) => {
    show({ native, language });
    const own = within(screen.getByRole('button', { name: row })).getByText(/English|Magyar/);
    expect(own.closest('[lang]')?.getAttribute('lang')).toBe(language === 'hu' ? 'hu' : 'en');
  });

  it('opens the languages, beside the theme', () => {
    const { onLanguage } = show();
    const row = screen.getByRole('button', { name: /^Language/ });
    expect(row.closest('.group')?.querySelector('h2')?.textContent).toBe('Appearance');
    fireEvent.click(row);
    const sheet = within(screen.getByRole('dialog', { name: 'Language' }));
    fireEvent.click(sheet.getByRole('button', { name: 'Magyar' }));
    expect(onLanguage).toHaveBeenCalledExactlyOnceWith('hu');
    fireEvent.click(sheet.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('goes back to Today', () => {
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Settings');
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe(
      '#/today?date=2026-12-15',
    );
  });

  it('goes back to Activity when it was opened there', () => {
    openedFrom({ index: 1, from: '#/activity?date=2026-12-15' });
    show();
    expect(screen.getByRole('link', { name: 'Back to Activity' }).getAttribute('href')).toBe(
      '#/activity?date=2026-12-15',
    );
  });

  it('shows max heart rate and where it comes from', () => {
    show();
    const zones = screen.getByRole('link', { name: 'Heart rate zones From your age Max 198' });
    expect(zones.getAttribute('href')).toBe('#/zones?date=2026-12-15');
  });

  it('says when max heart rate was set by the runner or is not set', () => {
    show({
      zones: { maxHr: 192, maxHrFrom: 'set', limitsFrom: 'max', limits: [114, 133, 153, 172] },
    });
    screen.getByRole('link', { name: 'Heart rate zones Set by you Max 192' });
    cleanup();
    show({ zones: undefined });
    screen.getByRole('link', { name: 'Heart rate zones Not set' });
  });

  it('hides Watch and Health in the browser', () => {
    show({ native: false });
    expect(screen.queryByText('Workouts on your Watch')).toBeNull();
    expect(screen.queryByText('Apple Health')).toBeNull();
  });

  it('turning the watch switch off calls onWatchOff', () => {
    const props = show({
      watch: { kind: 'synced', result: { at: '2026-12-15T08:00:00Z', sessionIds: [] } },
    });
    const watch = screen.getByRole('switch', { name: 'Workouts on your Watch' });
    expect((watch as HTMLInputElement).checked).toBe(true);
    fireEvent.click(watch);
    expect(props.onWatchOff).toHaveBeenCalledOnce();
    expect(props.onWatchOn).not.toHaveBeenCalled();
  });

  it('turning it on from off calls onWatchOn', () => {
    for (const kind of ['off', 'needsPermission'] as const) {
      const props = show({ watch: { kind } });
      const watch = screen.getByRole('switch', { name: 'Workouts on your Watch' });
      expect((watch as HTMLInputElement).checked).toBe(false);
      fireEvent.click(watch);
      expect(props.onWatchOn).toHaveBeenCalledOnce();
      expect(props.onWatchOff).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('a denied watch says where to allow it', () => {
    for (const watch of [
      { kind: 'denied' },
      { kind: 'synced', result: { at: '2026-12-15T08:00:00Z', error: 'notAuthorized' } },
    ] as const) {
      show({ watch });
      expect(screen.queryByRole('switch')).toBeNull();
      screen.getByText(
        "Plan Says Run isn't allowed to add workouts to your Watch. Allow it in the Watch app: Apps › Workout › Connected Apps.",
      );
      cleanup();
    }
  });

  it('says when no Apple Watch is paired', () => {
    show({
      watch: { kind: 'synced', result: { at: '2026-12-15T08:00:00Z', error: 'unsupported' } },
    });
    expect(screen.queryByRole('switch')).toBeNull();
    screen.getByText("Couldn't reach an Apple Watch. Check that one is paired.");
  });

  it('has no switch without a paired Apple Watch', () => {
    for (const watch of [
      { kind: 'noWatch' },
      { kind: 'needsPermission', noWatch: true },
    ] as const) {
      show({ watch });
      expect(screen.queryByRole('switch')).toBeNull();
      screen.getByText('No Apple Watch is paired with this iPhone.');
      cleanup();
    }
  });

  it('says when removing workouts failed', () => {
    const failed = "Couldn't remove workouts from your Watch. Plan Says Run will try again.";
    show({ watch: { kind: 'off' }, clearFailed: true });
    screen.getByRole('switch', { name: 'Workouts on your Watch', description: failed });
    cleanup();
    show({ watch: { kind: 'denied' }, clearFailed: true });
    expect(screen.queryByRole('switch')).toBeNull();
    const refused = screen.getByText(
      /^Plan Says Run isn't allowed to add workouts.* Connected Apps\.$/,
    );
    expect(refused.parentElement?.textContent).toBe(`${refused.textContent} ${failed}`);
    expect(screen.getByText(failed)).not.toBe(refused);
  });

  it('has the calendar only on the iPhone, in Watch and Health', () => {
    show({ calendar: calendarSwitch() });
    const row = screen.getByRole('switch', { name: 'Calendar' });
    expect(row.closest('.group')?.querySelector('h2')?.textContent).toBe('Watch and Health');
    cleanup();
    show();
    screen.getByText('Watch and Health');
    expect(screen.queryByText('Calendar')).toBeNull();
    cleanup();
    show({ native: false });
    expect(screen.queryByText('Calendar')).toBeNull();
  });

  it('turns the calendar on and off, and says what each does', () => {
    const off = calendarSwitch();
    show({ calendar: off });
    const row = calendarRow(
      'Plan Says Run adds a calendar of its own for your sessions and leaves your other calendars alone. It goes to a calendar account, such as iCloud, and includes the time and distance of your finished runs.',
    );
    expect(row.checked).toBe(false);
    fireEvent.click(row);
    expect(off.turnOn).toHaveBeenCalledOnce();
    expect(off.turnOff).not.toHaveBeenCalled();
    cleanup();

    const on = calendarSwitch({ on: true, state: 'on' });
    show({ calendar: on });
    const turnedOn = calendarRow(
      'Plan Says Run keeps your sessions up to date in a calendar of its own. Turning this off removes them, and the calendar too unless it has events of your own.',
    );
    expect(turnedOn.checked).toBe(true);
    fireEvent.click(turnedOn);
    expect(on.turnOff).toHaveBeenCalledOnce();
    expect(on.turnOn).not.toHaveBeenCalled();
  });

  const NOT_REMOVED =
    "Couldn't remove your sessions from the calendar. Plan Says Run will try again. Check that it has full access in iOS Settings › Apps › Plan Says Run › Calendars.";
  const OFF_NOT_KEPT =
    "Couldn't save your choice. The calendar may come back when you open Plan Says Run again. If it does, turn this off again.";
  it.each<[Partial<CalendarSwitch>, string]>([
    [
      { on: true, state: 'denied' },
      "Plan Says Run can't update the calendar without full access. Allow it in iOS Settings › Apps › Plan Says Run › Calendars.",
    ],
    [
      { on: true, state: 'noAccount' },
      'No account on this iPhone accepts a new calendar. Check in iOS Settings that iCloud Calendar is turned on.',
    ],
    [
      { on: true, state: 'failed' },
      "Couldn't update the calendar. Plan Says Run will try again the next time you open it.",
    ],
    [
      { on: true, state: 'unreadable', unread: 'plan' },
      "Your saved plan couldn't be read, so the calendar isn't being updated. Start a new plan to update it again.",
    ],
    [
      { on: true, state: 'unreadable', unread: 'startTimes' },
      "Your saved start times couldn't be read, so the calendar isn't being updated. Set them again in your plan to update it.",
    ],
    [
      { on: true, state: 'unreadable', unread: 'records' },
      "Some of your saved training couldn't be read, so the calendar isn't being updated. Close Plan Says Run and open it again. If that doesn't help, restoring an exported file may.",
    ],
    [
      { on: true, state: 'gone' },
      "Plan Says Run can't find its calendar, so your sessions aren't being updated there. If you deleted it and want it back, turn this off and on again.",
    ],
    [{ removeFailed: true }, NOT_REMOVED],
    [
      { notKept: 'on' },
      "Couldn't save your choice, so this stays off. Try turning it on again later.",
    ],
    [{ notKept: 'off' }, OFF_NOT_KEPT],
    [{ removeFailed: true, notKept: 'off' }, `${NOT_REMOVED} ${OFF_NOT_KEPT}`],
  ])('keeps the calendar switch where it stands and says what is wrong: %j', (state, said) => {
    const calendar = calendarSwitch(state);
    show({ calendar });
    const row = calendarRow(said);
    expect(row.checked).toBe(calendar.on);
    fireEvent.click(row);
    expect(calendar.on ? calendar.turnOff : calendar.turnOn).toHaveBeenCalledOnce();
  });

  it('hides Apple Health when Health is unavailable or not read yet', () => {
    show({ health: { access: 'unavailable', readBackAsked: undefined, onAllow: vi.fn() } });
    expect(screen.queryByText('Apple Health')).toBeNull();
    cleanup();
    show({ health: { access: undefined, readBackAsked: undefined, onAllow: vi.fn() } });
    expect(screen.queryByText('Apple Health')).toBeNull();
  });

  it('asks Health when it was never asked', () => {
    const onAllow = vi.fn();
    show({ health: { access: 'notAsked', readBackAsked: false, onAllow } });
    fireEvent.click(screen.getByRole('button', { name: 'Apple Health Allow' }));
    expect(onAllow).toHaveBeenCalledOnce();
  });

  it('explains Health access once asked', () => {
    show({ health: { access: 'asked', readBackAsked: true, onAllow: vi.fn() } });
    fireEvent.click(screen.getByRole('button', { name: 'Apple Health Asked' }));
    const sheet = screen.getByRole('dialog', { name: 'Apple Health' });
    within(sheet).getByText(
      'Plan Says Run reads your finished runs from Apple Health to log them in your plan.',
    );
    within(sheet).getByText('It also reads your past runs for Activity.');
    within(sheet).getByText(
      "iOS doesn't tell apps whether you allowed this. To check or change it, go to iOS Settings › Apps › Health › Data Access & Devices › Plan Says Run.",
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves out Activity when its history was not asked', () => {
    show({ health: { access: 'notAsked', readBackAsked: true, onAllow: vi.fn() } });
    fireEvent.click(screen.getByRole('button', { name: 'Apple Health Asked' }));
    expect(screen.queryByText('It also reads your past runs for Activity.')).toBeNull();
  });

  it('picking Dark calls onTheme("dark") and the pressed button follows theme', () => {
    const props = show({ theme: 'light' });
    expect(pressed('Theme')).toEqual([
      ['System', 'false'],
      ['Light', 'true'],
      ['Dark', 'false'],
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    expect(props.onTheme).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(props.onTheme).toHaveBeenCalledExactlyOnceWith('dark');
  });

  it('shows Units first under You', () => {
    show({ unit: 'mi' });
    const you = within(screen.getByRole('region', { name: 'You' }));
    expect(you.getAllByRole('button').slice(0, 2)).toEqual(
      within(you.getByRole('group', { name: 'Units' })).getAllByRole('button'),
    );
    expect(pressed('Units')).toEqual([
      ['km', 'false'],
      ['miles', 'true'],
    ]);
  });

  it('picking miles calls onUnit, and picking km again does not', () => {
    const props = show();
    fireEvent.click(screen.getByRole('button', { name: 'km' }));
    expect(props.onUnit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'miles' }));
    expect(props.onUnit).toHaveBeenCalledExactlyOnceWith('mi');
  });

  it('without a plan, changing units opens no sheet and shows no still-in-km row', () => {
    const props = show({ plan: undefined });
    expect(screen.queryByRole('button', { name: /Your plan is still in/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'miles' }));
    expect(props.onUnit).toHaveBeenCalledExactlyOnceWith('mi');
    expect(screen.queryByRole('dialog', { name: 'Plan in miles too?' })).toBeNull();
  });

  it('says when the plan is still in the other unit', () => {
    show({ unit: 'mi' });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in km Change' }));
    screen.getByRole('dialog', { name: 'Plan in miles too?' });
    cleanup();
    show({ plan: milesPlan() });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in miles Change' }));
    screen.getByRole('dialog', { name: 'Plan in kilometres too?' });
  });

  it('says why a plan with a repeated week keeps its units', () => {
    const plan = repeatedWeekPlan();
    const { propose, proposed } = proposing(plan, plan.request.startDate);
    show({ plan, today: plan.request.startDate, unit: 'mi', propose });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in km Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    expect(screen.getByRole('alert').textContent).toBe(
      "Your plan has a repeated week, so its units can't be changed.",
    );
    expect(proposed).not.toHaveBeenCalled();
  });

  it('links to the source code', () => {
    show();
    const link = screen.getByRole('link', { name: 'Source code and licence MPL-2.0' });
    expect(link.getAttribute('href')).toBe('https://github.com/akosbeke/plan-says-run');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it('shows the version in the footer', () => {
    show({ version: '0.1.0' });
    screen.getByText('Plan Says Run 0.1.0 · open source · no tracking');
  });
});

describe('Settings server row', () => {
  const connected = (status: SyncStatus | undefined, address = 'https://run.example.com') =>
    ({
      sync: {
        connection: () => ({ address, account: 'Ana' }),
        syncNow: vi.fn(),
        waiting: () => 0,
        retire: vi.fn(),
      },
      status,
      connect: vi.fn(),
      disconnect: vi.fn(),
      flow: vi.fn(),
    }) as unknown as Props['server'];
  const row = () => screen.getByRole('link', { name: /^Your server/ });

  it('links to the server page and says Not connected without a dot', () => {
    show();
    expect(row().getAttribute('href')).toBe('#/settings/server?date=2026-12-15');
    screen.getByRole('link', { name: 'Your server Not connected' });
    expect(row().querySelector('.status-dot')).toBeNull();
  });

  it('says beside the calendar switch, while off and connected, not to use both calendars', () => {
    const both =
      "Use this or your server's calendar link, not both, or you see each session twice.";
    const server = connected({ kind: 'upToDate', at: '2026-12-15T08:00:00Z' });
    const described = () => {
      const id = screen.getByRole('switch', { name: 'Calendar' }).getAttribute('aria-describedby');
      return document.getElementById(id ?? '')?.textContent ?? '';
    };
    show({ server, calendar: calendarSwitch() });
    expect(described()).toMatch(/^Plan Says Run adds a calendar of its own/);
    expect(described().endsWith(` ${both}`)).toBe(true);
    for (const props of [
      { calendar: calendarSwitch() },
      { server, calendar: calendarSwitch({ on: true, state: 'on' }) },
      { server, calendar: calendarSwitch({ on: true, state: 'denied' }) },
      { server, calendar: calendarSwitch({ removeFailed: true }) },
      { server, calendar: calendarSwitch({ notKept: 'on' }) },
    ]) {
      cleanup();
      show(props);
      expect(described()).not.toBe('');
      expect(described()).not.toContain(both);
    }
  });

  it('says Up to date with a green dot hidden from screen readers', () => {
    show({ server: connected({ kind: 'upToDate', at: '2026-12-15T08:00:00Z' }) });
    screen.getByRole('link', { name: 'Your server Up to date' });
    const dot = row().querySelector('.status-dot');
    expect(dot?.getAttribute('data-tone')).toBe('good');
    expect(dot?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows a waiting state with an amber dot and its title', () => {
    show({ server: connected({ kind: 'waiting', count: 2, offline: false }) });
    screen.getByRole('link', { name: 'Your server 2 changes waiting' });
    expect(row().querySelector('.status-dot')?.getAttribute('data-tone')).toBe('warn');
    cleanup();
    show({ server: connected({ kind: 'updateApp' }) });
    screen.getByRole('link', { name: 'Your server Update Plan Says Run' });
    expect(row().querySelector('.status-dot')?.getAttribute('data-tone')).toBe('warn');
  });

  it.each<[SyncStatus, string]>([
    [{ kind: 'recheck', change: { op: 'recordRuns' }, behind: 1 }, 'Your server 2 changes waiting'],
    [{ kind: 'updateServer', count: 1 }, 'Your server Update your Plan Says Run server'],
    [{ kind: 'tooLarge' }, "Your server Can't sync a change"],
    [{ kind: 'broken', reason: 'invalid' }, "Your server Can't sync"],
    [{ kind: 'stopped' }, "Your server Can't sync"],
    [
      {
        kind: 'choose',
        phone: {} as Extract<SyncStatus, { kind: 'choose' }>['phone'],
        server: {} as Extract<SyncStatus, { kind: 'choose' }>['server'],
      },
      'Your server Which training to keep?',
    ],
  ])('shows %j with an amber dot', (status, name) => {
    show({ server: connected(status) });
    screen.getByRole('link', { name });
    expect(row().querySelector('.status-dot')?.getAttribute('data-tone')).toBe('warn');
  });

  it('shows an offline wait with an amber dot', () => {
    show({ server: connected({ kind: 'waiting', count: 0, offline: true }) });
    screen.getByRole('link', { name: 'Your server No changes waiting' });
    expect(row().querySelector('.status-dot')?.getAttribute('data-tone')).toBe('warn');
  });

  it('shows a disconnected server as such, without a dot', () => {
    show({
      server: connected({ kind: 'disconnected', address: 'https://run.example.com' }),
    });
    screen.getByRole('link', { name: 'Your server Disconnected' });
    expect(row().querySelector('.status-dot')).toBeNull();
  });
});

describe('Settings data row', () => {
  it('links to the data page', () => {
    show();
    expect(screen.getByRole('link', { name: 'Your data' }).getAttribute('href')).toBe(
      '#/settings/data?date=2026-12-15',
    );
  });
});

it('shows the group it is given first', () => {
  show({ demo: <p>The demo group</p> });
  expect(screen.getByText('The demo group').nextElementSibling).toBe(
    screen.getByRole('region', { name: 'You' }),
  );
});
