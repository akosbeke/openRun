import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { GarminState, GarminSync } from '../lib/intervals/useIntervalsSync';
import { garminSync } from '../test/garminSync';
import { SettingsGarmin } from './SettingsGarmin';

const show = (overrides: Partial<GarminSync> = {}) => {
  const garmin = garminSync(overrides);
  const { container } = render(<SettingsGarmin date="2026-12-15" garmin={garmin} />);
  return { garmin, container };
};
const on = (over: Partial<Extract<GarminState, { kind: 'on' }>> = {}): GarminState => ({
  kind: 'on',
  sent: 6,
  refused: 0,
  unsent: 0,
  wrote: false,
  checking: false,
  watch: 'on',
  noThreshold: false,
  ...over,
});
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

afterEach(cleanup);

describe('SettingsGarmin before connecting', () => {
  it('is titled Garmin, COROS and Suunto and goes back to Settings', () => {
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Garmin, COROS and Suunto');
    expect(screen.getByRole('link', { name: 'Back to Settings' }).getAttribute('href')).toBe(
      '#/settings?date=2026-12-15',
    );
  });

  it('checks at once when it opens, and not at every change', () => {
    const { garmin } = show();
    expect(garmin.check).toHaveBeenCalledOnce();
    cleanup();
    const check = garmin.check;
    const { rerender } = render(
      <SettingsGarmin date="2026-12-15" garmin={garminSync({ check })} />,
    );
    rerender(<SettingsGarmin date="2026-12-15" garmin={garminSync({ check, name: 'Anna' })} />);
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('says what is sent and connects', () => {
    const { garmin } = show();
    expect(screen.getByText(/^Your planned runs go to intervals\.icu, a free/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^2\. Connect intervals\.icu/ }));
    expect(garmin.connect).toHaveBeenCalledOnce();
  });

  it('first leads to where a watch is linked at intervals.icu', () => {
    show();
    const link = screen.getByRole('link', { name: /^1\. Link your watch at intervals\.icu/ });
    expect(link.getAttribute('href')).toBe('https://intervals.icu/settings/connections');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('waits while it connects', () => {
    show({ connecting: true });
    expect(button('Connecting…').disabled).toBe(true);
  });

  it.each<[Partial<GarminSync>, string]>([
    [{ problem: 'noSignIn' }, "The sign-in didn't finish. Try again."],
    [{ removal: 'pending' }, 'Removing your runs from intervals.icu…'],
    [
      { removal: 'left' },
      'Runs of the next 14 days may still be in intervals.icu. You can delete them there.',
    ],
    [
      { removal: 'offline' },
      "Couldn't remove your runs from intervals.icu. Plan Says Run will try again the next time you open it.",
    ],
  ])('says how the last connect or disconnect went: %o', (over, said) => {
    show(over);
    expect(screen.getByText(said)).toBeTruthy();
  });
});

describe('SettingsGarmin while connected', () => {
  it.each<[GarminState, string, string | undefined, string | undefined]>([
    [on(), 'Up to date', '6 runs sent', 'good'],
    [on({ sent: 0 }), 'Up to date', 'No runs in the next 14 days', 'good'],
    [{ kind: 'updating' }, 'Updating…', undefined, undefined],
    [on({ checking: true }), '6 runs sent', 'Checking whether they reach your watch…', undefined],
    [
      on({ unsent: 1 }),
      "1 run couldn't be sent",
      'The other runs are up to date. Plan Says Run will try again the next time you open it.',
      'warn',
    ],
    [
      { kind: 'failed' },
      "Couldn't update your runs",
      'Plan Says Run will try again the next time you open it.',
      'warn',
    ],
    [
      on({ watch: 'uploadOff' }),
      'Upload is turned off',
      'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for your watch.',
      'warn',
    ],
    [
      on({ watch: 'unknown' }),
      '6 runs sent',
      "Plan Says Run can't check whether they reach your watch.",
      'warn',
    ],
    [
      on({ watch: 'none', refused: 1, noThreshold: true }),
      'No watch connected',
      'In intervals.icu, under "Settings", "Connections", tick "Upload planned workouts" for Garmin, COROS or Suunto and allow it.',
      'warn',
    ],
    [
      on({ refused: 2 }),
      "2 runs didn't reach your watch",
      'Garmin, COROS or Suunto refused them. The other runs are up to date.',
      'warn',
    ],
    [
      { kind: 'offline' },
      "Can't reach intervals.icu",
      'Plan Says Run will try again the next time you open it.',
      'warn',
    ],
    [
      { kind: 'ended' },
      'Access ended',
      "Your runs aren't being updated. Connect again to go on.",
      'off',
    ],
  ])('says how it stands: %o', (state, title, sub, tone) => {
    const { container } = show({ name: 'Anna', state });
    expect(screen.getByText('Connected as Anna')).toBeTruthy();
    expect(screen.getByText(title)).toBeTruthy();
    if (sub !== undefined) expect(screen.getByText(sub)).toBeTruthy();
    expect(container.querySelector('.status-dot')?.getAttribute('data-tone') ?? undefined).toBe(
      tone,
    );
  });

  it.each([
    [{ watch: 'none' }, 'https://intervals.icu/settings/connections'],
    [{ watch: 'uploadOff' }, 'https://intervals.icu/settings/connections'],
    [{ noThreshold: true }, 'https://intervals.icu/settings'],
  ] as const)(
    'leads to the settings of intervals.icu for what is changed there: %o',
    (over, address) => {
      show({ name: 'Anna', state: on(over) });
      const link = screen.getByRole('link', { name: 'Open intervals.icu settings' });
      expect(link.getAttribute('href')).toBe(address);
      expect(link.getAttribute('target')).toBe('_blank');
    },
  );

  it('connects again after the access ended', () => {
    const { garmin } = show({ name: 'Anna', state: { kind: 'ended' } });
    fireEvent.click(button('Connect again'));
    expect(garmin.connect).toHaveBeenCalledOnce();
  });

  it('says what a disconnect removes before it does', () => {
    const { garmin } = show({ name: 'Anna', state: on() });
    fireEvent.click(button('Disconnect'));
    expect(garmin.disconnect).not.toHaveBeenCalled();
    const sheet = screen.getByRole('dialog', { name: 'Disconnect intervals.icu?' });
    expect(sheet.textContent).toContain('Workouts it did not add stay.');
    const confirm = [...sheet.querySelectorAll('button')].find(
      (b) => b.textContent === 'Disconnect',
    );
    if (!confirm) throw new Error('no button to confirm');
    fireEvent.click(confirm);
    expect(garmin.disconnect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers to connect again first when the access ended, as the runs would stay', () => {
    const { garmin } = show({ name: 'Anna', state: { kind: 'ended' } });
    fireEvent.click(button('Disconnect'));
    expect(screen.getByRole('dialog').textContent).toContain('To have them removed');
    fireEvent.click(button('Disconnect anyway'));
    expect(garmin.disconnect).toHaveBeenCalledOnce();
    expect(garmin.connect).not.toHaveBeenCalled();
  });
});
