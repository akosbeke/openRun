import type { Session } from '@plansays/engine';
import { expect, it } from 'vitest';
import { fixturePlans } from '../test/plans';
import { nameClass } from './ownWords';

const sessions = fixturePlans.benchmark.weeks.flatMap((w) => w.sessions);
const pick = (kind: Session['kind']): Session => {
  const found = sessions.find((s) => s.kind === kind);
  if (!found) throw new Error(`No ${kind} in the plan`);
  return found;
};

it('tells the names of the app from those the runner typed', () => {
  const run = pick('run');
  const unnamed = Object.fromEntries(
    Object.entries(pick('race')).filter(([key]) => key !== 'name'),
  ) as unknown as Session;
  const named = { ...unnamed, name: 'Szigetszentmiklósi Félmaratonfesztivál' };
  expect(nameClass('row', run)).toBe('row own-words');
  expect(nameClass('row', unnamed)).toBe('row own-words');
  expect(nameClass('row', named)).toBe('row');
  expect(nameClass('row', run, named)).toBe('row');
});
