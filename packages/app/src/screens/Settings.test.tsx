import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import { fixturePlans, milesPlan, repeatedWeekPlan } from '../test/plans';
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
    version: '0.1.0',
    ...overrides,
  };
  render(<Settings {...props} />);
  return props;
};

describe('Settings', () => {
  it('goes back to Today', () => {
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Settings');
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      '#/today?date=2026-12-15',
    );
  });

  it('shows max heart rate and where it comes from', () => {
    show();
    const zones = screen.getByRole('link', { name: /^Heart rate zones/ });
    expect(zones.getAttribute('href')).toBe('#/zones?date=2026-12-15');
    expect(zones.textContent).toContain('Max 198 · by age');
    screen.getByText('Max 198 · by age');
  });

  it('says when max heart rate was set by the runner or is not set', () => {
    show({
      zones: { maxHr: 192, maxHrFrom: 'set', limitsFrom: 'max', limits: [114, 133, 153, 172] },
    });
    screen.getByText('Max 192 · set by you');
    cleanup();
    show({ zones: undefined });
    screen.getByText('Not set');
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
        "openRun isn't allowed to add workouts to your watch. Allow it in the Watch app: Apps › Workout › Connected Apps.",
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

  it('says when removing workouts failed', () => {
    show({ watch: { kind: 'off' }, clearFailed: true });
    screen.getByText("Couldn't remove workouts from your watch. openRun will try again.");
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
      'openRun reads your finished runs from Apple Health to log them in your plan.',
    );
    within(sheet).getByText('It also reads your past runs for Progress.');
    within(sheet).getByText(
      "iOS doesn't tell apps whether you allowed this. To check or change it, go to iOS Settings › Apps › Health › Data Access & Devices › openRun.",
    );
    fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves out Progress when its history was not asked', () => {
    show({ health: { access: 'notAsked', readBackAsked: true, onAllow: vi.fn() } });
    fireEvent.click(screen.getByRole('button', { name: 'Apple Health Asked' }));
    expect(screen.queryByText('It also reads your past runs for Progress.')).toBeNull();
  });

  it('picking Dark calls onTheme("dark") and the checked radio follows theme', () => {
    const props = show({ theme: 'light' });
    const group = screen.getByRole('radiogroup', { name: 'Theme' });
    const radio = (name: string) => within(group).getByRole('radio', { name }) as HTMLInputElement;
    expect(radio('Light').checked).toBe(true);
    expect(radio('System').checked).toBe(false);
    fireEvent.click(radio('Dark'));
    expect(props.onTheme).toHaveBeenCalledWith('dark');
  });

  it('shows Units first under You', () => {
    show({ unit: 'mi' });
    const you = screen.getByRole('heading', { name: 'You' }).parentElement as HTMLElement;
    expect(you.children[1]?.textContent).toBe('Unitskmmiles');
    const units = within(screen.getByRole('radiogroup', { name: 'Units' }));
    expect((units.getByRole('radio', { name: 'miles' }) as HTMLInputElement).checked).toBe(true);
    expect((units.getByRole('radio', { name: 'km' }) as HTMLInputElement).checked).toBe(false);
  });

  it('picking miles calls onUnit', () => {
    const props = show();
    fireEvent.click(screen.getByRole('radio', { name: 'miles' }));
    expect(props.onUnit).toHaveBeenCalledWith('mi');
  });

  it('says when the plan is still in the other unit', () => {
    show({ unit: 'mi' });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in km · Change' }));
    screen.getByRole('dialog', { name: 'Plan in miles too?' });
    cleanup();
    show({ plan: milesPlan() });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in miles · Change' }));
    screen.getByRole('dialog', { name: 'Plan in kilometres too?' });
  });

  it('says why a plan with a repeated week keeps its units', () => {
    const plan = repeatedWeekPlan();
    const props = show({ plan, today: plan.request.startDate, unit: 'mi' });
    fireEvent.click(screen.getByRole('button', { name: 'Your plan is still in km · Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview change' }));
    expect(screen.getByRole('alert').textContent).toBe(
      'A repeated week in your plan cannot change its units.',
    );
    expect(props.propose).not.toHaveBeenCalled();
  });

  it('links to the source code', () => {
    show();
    const link = screen.getByRole('link', { name: /^Source code and licence/ });
    expect(link.textContent).toContain('MPL-2.0');
    expect(link.getAttribute('href')).toBe('https://github.com/akosbeke/openRun');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it('shows the version in the footer', () => {
    show({ version: '0.1.0' });
    screen.getByText('openRun 0.1.0 · open source · no tracking');
  });
});

describe('Settings data export', () => {
  const labels = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

  it('puts Your data between Appearance and About, on the web too', () => {
    show({ native: false });
    expect(labels()).toEqual(['You', 'Appearance', 'Your data', 'About']);
    cleanup();
    show({ native: true });
    expect(labels()).toEqual(['You', 'Watch & Health', 'Appearance', 'Your data', 'About']);
  });
});
