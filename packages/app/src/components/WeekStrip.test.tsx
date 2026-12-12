import { logSession } from '@openrun/engine';
import type { Plan, RunSession } from '@openrun/engine';
import { render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { fixturePlans } from '../test/plans';
import { WeekStrip } from './WeekStrip';

const plan = fixturePlans.benchmark;
const [first, second] = plan.weeks
  .flatMap((w) => w.sessions)
  .filter((s): s is RunSession => s.kind === 'run');
if (!first || !second || first.date === second.date) throw new Error('expected two run days');

const logged = (): Plan => {
  const done = logSession(
    plan,
    { sessionId: first.id, date: first.date, status: 'done', where: 'outdoors' },
    first.date,
  );
  return logSession(
    done,
    { sessionId: second.id, date: second.date, status: 'skipped', skipReason: 'ill' },
    second.date,
  );
};

const day = (session: RunSession) => {
  const strip = screen.getByRole('group', { name: 'Week' });
  const label = new Date(`${session.date}T00:00:00Z`).getUTCDate().toString();
  const button = within(strip)
    .getAllByRole('button')
    .find((b) => b.querySelector('.weekstrip-number')?.textContent === label);
  if (!button) throw new Error('day not found');
  return within(button);
};

describe('WeekStrip', () => {
  it('marks a done day and a skipped day', () => {
    render(<WeekStrip plan={logged()} date={first.date} onPick={vi.fn()} />);
    expect(day(first).getByLabelText('done')).toBeTruthy();
    expect(day(second).getByLabelText('skipped')).toBeTruthy();
  });

  it('shows no mark on a day that is not logged', () => {
    render(<WeekStrip plan={plan} date={first.date} onPick={vi.fn()} />);
    expect(screen.queryByLabelText('done')).toBeNull();
    expect(screen.queryByLabelText('skipped')).toBeNull();
  });
});
