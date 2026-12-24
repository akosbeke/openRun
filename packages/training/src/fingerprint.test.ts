import type { Plan } from '@plansays/engine';
import { emptyDocument } from './document.js';
import type { TrainingDocument } from './document.js';
import { fingerprint, fnv1a64 } from './fingerprint.js';
import { newChainState } from './plan.js';
import type { ChainState } from './plan.js';
import { fixturePlans } from './plans.test-helpers.js';

const chain = newChainState(fixturePlans.benchmark, 'p1');
const doc: TrainingDocument = { ...emptyDocument, chain, unit: 'km' };

// The same value with every object's keys inserted in reverse order
const reordered = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(reordered);
  if (typeof v !== 'object' || v === null) return v;
  return Object.fromEntries(
    Object.entries(v)
      .reverse()
      .map(([k, x]) => [k, reordered(x)]),
  );
};

describe('fnv1a64', () => {
  it('matches the published test vectors', () => {
    expect(fnv1a64('')).toBe('cbf29ce484222325');
    expect(fnv1a64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
  });

  it('hashes the UTF-8 bytes', () => {
    // 'é' is C3 A9 in UTF-8; its one UTF-16 unit, E9, would hash to af64644c8602d3a4
    expect(fnv1a64('é')).toBe('0ac21707b7181e01');
    expect(fnv1a64('日本')).toBe('121d7e35a6d3ce91');
  });
});

describe('fingerprint', () => {
  it('is 16 lowercase hex characters', () => {
    expect(fingerprint(doc)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('is a fixed value for the empty document', () => {
    expect(fingerprint(emptyDocument)).toBe(fnv1a64('null'));
    expect(fingerprint(emptyDocument)).toBe('5b9bc4ba528108e4');
  });

  it('does not depend on the order keys were inserted in', () => {
    const keys = reordered(chain) as ChainState;
    expect(JSON.stringify(keys)).not.toBe(JSON.stringify(chain));
    expect(fingerprint({ ...doc, chain: keys })).toBe(fingerprint(doc));
  });

  it('leaves out an undefined field', () => {
    const withUndefined = { ...chain, raceId: undefined } as unknown as ChainState;
    expect(fingerprint({ ...doc, chain: withUndefined })).toBe(fingerprint(doc));
  });

  it('covers only the plan state', () => {
    const other: TrainingDocument = {
      ...doc,
      runs: [{ id: 'r1' } as TrainingDocument['runs'][number]],
      activities: [{ id: 'a1' } as TrainingDocument['activities'][number]],
      fitness: [{ date: '2026-12-01' } as TrainingDocument['fitness'][number]],
      pastPlans: [{ id: 'p0' } as TrainingDocument['pastPlans'][number]],
      unit: 'mi',
      hr: { maxHr: 190 },
      startTimes: { '2026-12-14-run-1': '18:00' },
    };
    expect(fingerprint(other)).toBe(fingerprint(doc));
  });

  it.each(['current', 'next', 'history'] as const)(
    'ignores the engine version of the %s plan, and nothing else of it',
    (place) => {
      const plan = fixturePlans.benchmark;
      const having = (changed: Partial<Plan>): TrainingDocument => {
        const planAt = (p: typeof place) => (p === place ? { ...plan, ...changed } : plan);
        const at = '2026-12-01T08:00:00.000Z';
        const note = { kind: 'easeBackIn' } as const;
        const history = [{ id: 'e1', note, appliedAt: at, before: planAt('history') }];
        const next = { plan: planAt('next'), lined: false, id: 'p2' };
        return { ...doc, chain: { ...chain, current: { plan: planAt('current'), history }, next } };
      };
      expect(fingerprint(having({ engineVersion: '99.0.0' }))).toBe(fingerprint(having({})));
      expect(fingerprint(having({ weeks: plan.weeks.slice(1) }))).not.toBe(fingerprint(having({})));
    },
  );

  // Two versions can give one fault different codes; the plans are the same
  it('ignores why a plan could not be made', () => {
    const having = (more: Partial<ChainState>) =>
      fingerprint({ ...doc, chain: { ...chain, ...more } });
    expect(having({ nextError: { code: 'general' } })).toBe(fingerprint(doc));
    expect(having({ extendError: { code: 'no-paces' } })).toBe(fingerprint(doc));
    expect(having({ goalDismissed: true })).not.toBe(fingerprint(doc));
  });

  it('changes when a session of the current plan moves a day', () => {
    const plan = fixturePlans.benchmark;
    const [week, ...rest] = plan.weeks;
    if (week === undefined) throw new Error('no week');
    const [session, ...others] = week.sessions;
    if (session === undefined) throw new Error('no session');
    const moved = {
      ...plan,
      weeks: [{ ...week, sessions: [{ ...session, date: '2026-11-29' }, ...others] }, ...rest],
    };
    expect(session.date).not.toBe('2026-11-29');
    expect(fingerprint({ ...doc, chain: newChainState(moved, 'p1') })).not.toBe(fingerprint(doc));
  });
});
