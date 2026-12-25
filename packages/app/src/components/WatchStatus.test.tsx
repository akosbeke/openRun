import { fireEvent, render, screen } from '@testing-library/react';
import type { RunSession } from '@plansays/engine';
import { vi } from 'vitest';
import type { SyncResult, WatchState } from '../lib/watch/sync';
import { fixturePlans } from '../test/plans';
import { WatchStatus } from './WatchStatus';

const TODAY = '2026-12-11';
const AT = '2026-12-11T08:00:00.000Z';

const runs = fixturePlans.benchmark.weeks
  .flatMap((w) => [...w.sessions])
  .filter((s): s is RunSession => s.kind === 'run');
const inWindow = runs.find((r) => r.date >= TODAY && r.date <= '2026-12-17');
const beyond = runs.find((r) => r.date > '2026-12-17');
const past = runs.find((r) => r.date < TODAY);
if (!inWindow || !beyond || !past)
  throw new Error('expected runs in, beyond and before the window');

const synced = (result: SyncResult): WatchState => ({ kind: 'synced', result });

const show = (state: WatchState, session: RunSession = inWindow) => {
  const onTurnOn = vi.fn();
  const { container } = render(
    <WatchStatus state={state} session={session} today={TODAY} onTurnOn={onTurnOn} />,
  );
  return { container, onTurnOn };
};

describe('WatchStatus', () => {
  it('says the run was sent to the watch', () => {
    show(synced({ at: AT, sessionIds: [inWindow.id] }));
    expect(screen.getByText('Sent to your Apple Watch')).toBeTruthy();
    expect(document.querySelector('.row-check')).toBeTruthy();
  });

  it.each([
    ['another run was sent', synced({ at: AT, sessionIds: [beyond.id] }), inWindow],
    ['the run is beyond the window', synced({ at: AT, sessionIds: [] }), beyond],
    [
      'the phone dropped the run',
      synced({ at: AT, sessionIds: [], missing: [inWindow.id] }),
      inWindow,
    ],
    ['sending failed', synced({ at: AT, error: 'failed' }), inWindow],
    ['access is denied', { kind: 'denied' }, inWindow],
    ['sync is off', { kind: 'off' }, inWindow],
  ] as const)('shows no check when %s', (_, state, session) => {
    const { container } = show(state, session);
    expect(container.textContent).not.toBe('');
    expect(container.querySelector('.row-check')).toBeNull();
  });

  it('says a run beyond the window goes to the watch in the week before', () => {
    show(synced({ at: AT, sessionIds: [] }), beyond);
    expect(screen.getByText('Goes to your Watch in the week before')).toBeTruthy();
  });

  it('asks to open Plan Says Run for a run in the window that was not sent', () => {
    show(synced({ at: AT, sessionIds: [] }));
    expect(screen.getByText('Open Plan Says Run to send it to your Watch.')).toBeTruthy();
  });

  it('says only the run the phone dropped could not be sent', () => {
    const other = runs.find((r) => r.date >= TODAY && r.id !== inWindow.id) as RunSession;
    const state = synced({ at: AT, sessionIds: [other.id], missing: [inWindow.id] });
    show(state);
    expect(
      screen.getByText(
        "Couldn't send to your Watch. Plan Says Run will try again the next time you open it.",
      ),
    ).toBeTruthy();
    show(state, other);
    expect(screen.getByText('Sent to your Apple Watch')).toBeTruthy();
  });

  it('offers to turn sync on when it is off', () => {
    const { onTurnOn } = show({ kind: 'off' });
    expect(screen.getByText('Apple Watch sync is off.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(onTurnOn).toHaveBeenCalledOnce();
  });

  it('points to the Watch app when access is denied', () => {
    show({ kind: 'denied' });
    expect(
      screen.getByText('Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.'),
    ).toBeTruthy();
  });

  it('shows the denied line for a notAuthorized error', () => {
    show(synced({ at: AT, error: 'notAuthorized' }));
    expect(
      screen.getByText('Allow Plan Says Run in the Watch app: Apps › Workout › Connected Apps.'),
    ).toBeTruthy();
  });

  it('says no watch could be reached when unsupported', () => {
    show(synced({ at: AT, error: 'unsupported' }));
    expect(
      screen.getByText("Couldn't reach an Apple Watch. Check that one is paired."),
    ).toBeTruthy();
  });

  it.each(['invalidWorkout', 'failed'] as const)('shows the generic line for %s', (error) => {
    show(synced({ at: AT, error }));
    expect(
      screen.getByText(
        "Couldn't send to your Watch. Plan Says Run will try again the next time you open it.",
      ),
    ).toBeTruthy();
  });

  it('shows nothing when idle', () => {
    expect(show({ kind: 'idle' }).container.textContent).toBe('');
  });

  it('shows nothing for a run that is already past', () => {
    expect(show({ kind: 'denied' }, past).container.textContent).toBe('');
  });
});
