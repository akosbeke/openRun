import type { PlanRequest } from '@openrun/engine';
import { RUNNERS } from '../../../../engine/src/fixtures/runners.js';
import { textFor } from '../../text.js';

const { data } = textFor('en');

it.each([
  [0, 'Synced just now', 'changed just now'],
  [5, 'Synced 5 minutes ago', 'changed 5 minutes ago'],
  [60, 'Synced 1 hour ago', 'changed 1 hour ago'],
])('says what happened %s minutes ago', (minutes, synced, changed) => {
  expect(data.lastSynced(minutes)).toBe(synced);
  expect(data.lastChanged(minutes)).toBe(changed);
});

it('says which plan a held start would put on the server', () => {
  const race = RUNNERS.benchmark as Extract<PlanRequest, { kind: 'race' }>;
  const named = { ...race, race: { ...race.race, name: 'Park run' } };
  const base = RUNNERS.baseOpenEnded as PlanRequest;
  expect(data.recheckStart(named, 'km')).toBe(
    'This starts Park run in place of the plan on your server.',
  );
  expect(data.recheckStart(base, 'km')).toBe(
    'This starts Base plan in place of the plan on your server.',
  );
});
