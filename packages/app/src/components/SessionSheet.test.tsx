import { fireEvent, render, screen, within } from '@testing-library/react';
import type { IsoDate, Plan } from '@openrun/engine';
import { vi } from 'vitest';
import { findSession } from '../lib/dates';
import { fixturePlans } from '../test/plans';
import { SessionSheet } from './SessionSheet';

const { benchmark } = fixturePlans;
const TODAY = '2026-12-11';

const show = (id: string, today: IsoDate = TODAY, until?: IsoDate, plan: Plan = benchmark) => {
  const session = findSession(plan, id);
  if (session?.kind !== 'run' && session?.kind !== 'strength') {
    throw new Error(`expected a run or strength session ${id}`);
  }
  const onMove = vi.fn();
  const onShorten = vi.fn();
  render(
    <SessionSheet
      plan={plan}
      session={session}
      today={today}
      {...(until !== undefined && { until })}
      onMove={onMove}
      onShorten={onShorten}
      onClose={vi.fn()}
    />,
  );
  return { onMove, onShorten };
};

const options = () =>
  within(screen.getByRole('dialog', { name: 'Change this session' })).getAllByRole('button', {
    name: /^(?!Dismiss)/,
  }) as HTMLButtonElement[];
const rows = () => options().map((b) => [b.textContent, b.disabled]);

describe('SessionSheet', () => {
  it('offers Move and Shorten for an easy run', () => {
    const { onMove, onShorten } = show('2026-12-15-run-1');
    expect(screen.getByRole('heading', { name: 'Change this session' })).toBeTruthy();
    expect(rows()).toEqual([
      ['Move to another day Within this week ', false],
      ['Shorten Same session, less time ', false],
    ]);
    const [move, shorten] = options();
    if (!move || !shorten) throw new Error('expected two rows');
    fireEvent.click(move);
    expect(onMove).toHaveBeenCalledOnce();
    fireEvent.click(shorten);
    expect(onShorten).toHaveBeenCalledOnce();
  });

  it('says a time trial cannot be shortened', () => {
    show('2026-12-17-run-1');
    expect(rows()).toEqual([
      ['Move to another day Within this week ', false],
      ["Shorten A time trial can't be shortened ", true],
    ]);
  });

  it('says a run/walk at one repeat is as short as it goes', () => {
    show('2026-12-22-run-1', TODAY, undefined, fixturePlans.beginner5k);
    expect(rows()).toContainEqual(['Shorten Already as short as it goes ', true]);
  });

  it('offers no Shorten for strength', () => {
    show('2026-12-16-strength-1');
    expect(rows()).toEqual([['Move to another day Within this week ', false]]);
  });

  it('says when the week has no free day to move to', () => {
    show('2026-12-12-run-1', '2026-12-12', '2026-12-12');
    expect(rows()).toEqual([
      ['Move to another day No free day this week ', true],
      ['Shorten Same session, less time ', false],
    ]);
  });
});
