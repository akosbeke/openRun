import { describe, expect, it } from 'vitest';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import {
  ESTIMATE_DISTANCES_M,
  checkFitnessLog,
  fitnessEntry,
  raceEstimates,
} from './fitnesslog.js';
import { generatePlan } from './generate.js';
import { MAX_FITNESS_ENTRIES } from './tables.js';
import type { FitnessEntry } from './fitnesslog.js';
import type { PlanRequest, RaceResult } from './types.js';
import { predictRaceTimeS } from './vdot.js';

const result: RaceResult = {
  distanceM: 10000,
  timeS: 3171,
  date: '2026-11-14',
  source: 'timeTrial',
};

function racePlan(results: RaceResult[]) {
  const req = benchmarkRequest();
  return generatePlan({ ...req, fitness: { ...req.fitness, results } } as PlanRequest);
}

describe('raceEstimates', () => {
  it('gives the Daniels times for VDOT 38.2', () => {
    const estimates = raceEstimates(38.2);
    expect(estimates.map((e) => e.distanceM)).toEqual(ESTIMATE_DISTANCES_M);
    expect(estimates.map((e) => e.timeS)).toEqual(
      ESTIMATE_DISTANCES_M.map((d) => predictRaceTimeS(38.2, d)),
    );
    expect(estimates.map((e) => Math.round(e.timeS))).toEqual([1504, 3121, 6920, 14309]);
  });
});

describe('fitnessEntry', () => {
  const cause = { kind: 'plan', planKind: 'race' } as const;

  it("takes the plan's VDOT and basis", () => {
    const plan = racePlan([result]);
    const entry = fitnessEntry(plan, '2026-11-23', cause);
    expect(entry).toEqual({ date: '2026-11-23', vdot: plan.profile.vdot, cause, basis: result });
  });

  it('leaves out the basis when the fitness was estimated', () => {
    const plan = racePlan([]);
    const entry = fitnessEntry(plan, '2026-11-23', cause);
    expect(entry?.vdot).toBe(plan.profile.vdot);
    expect(entry).not.toHaveProperty('basis');
  });

  it('returns undefined for a run/walk plan', () => {
    const plan = generatePlan(RUNNERS['runWalkFirstTimer'] as PlanRequest);
    expect(fitnessEntry(plan, '2026-11-23', cause)).toBeUndefined();
  });
});

describe('checkFitnessLog', () => {
  const log: FitnessEntry[] = [
    { date: '2026-11-01', vdot: 38, cause: { kind: 'plan', planKind: 'race' }, seeded: true },
    {
      date: '2026-11-10',
      vdot: 38.5,
      cause: { kind: 'change', note: { kind: 'pacesFromTraining' }, changeId: 'c1' },
      basis: result,
    },
    { date: '2026-11-20', vdot: 39, cause: { kind: 'raceResult' }, basis: result },
  ];
  const first = (patch: Record<string, unknown>) => [{ ...log[0], ...patch }];

  function rejects(v: unknown, field: string) {
    try {
      checkFitnessLog(v);
    } catch (e) {
      expect(e).toBeInstanceOf(InvalidRequestError);
      expect((e as InvalidRequestError).field).toMatch(
        new RegExp(`^${field.replace(/[[\].]/g, '\\$&')}`),
      );
      return;
    }
    throw new Error('expected the log to be rejected');
  }

  it('accepts a valid log', () => {
    expect(checkFitnessLog(structuredClone(log))).toEqual(log);
  });

  it('rejects a log that is not an array', () => rejects({}, 'fitness'));
  it('rejects a bad date', () => rejects(first({ date: '2026-13-01' }), 'fitness[0].date'));
  it('rejects a VDOT out of range', () => rejects(first({ vdot: 120 }), 'fitness[0].vdot'));
  it('rejects an unknown cause kind', () =>
    rejects(first({ cause: { kind: 'magic' } }), 'fitness[0].cause.kind'));
  it('rejects a change without a note, or with one of an unknown kind', () => {
    rejects(first({ cause: { kind: 'change', changeId: 'c1' } }), 'fitness[0].cause.note');
    rejects(
      first({ cause: { kind: 'change', note: { kind: 'magic' }, changeId: 'c1' } }),
      'fitness[0].cause.note.kind',
    );
  });
  it('rejects a change that still has a label', () => {
    const cause = { kind: 'change', note: { kind: 'easeBackIn' }, label: 'Eased', changeId: 'c1' };
    rejects(first({ cause }), 'fitness[0].cause.label');
  });
  it('rejects a bad basis', () =>
    rejects(first({ basis: { ...result, timeS: -1 } }), 'fitness[0].basis.timeS'));
  it('rejects an unknown key', () => rejects(first({ extra: 1 }), 'fitness[0].extra'));
  it('rejects seeded set to false', () => rejects(first({ seeded: false }), 'fitness[0].seeded'));
  it('rejects dates out of order', () =>
    rejects([log[1], { ...log[0], date: '2026-11-09' }], 'fitness[1].date'));
  it('accepts entries on the same date', () => {
    const sameDay = [log[0], { ...log[2], date: log[0]?.date }];
    expect(checkFitnessLog(sameDay)).toHaveLength(2);
  });
  it('rejects a duplicate change id', () =>
    rejects([log[1], { ...log[1], date: '2026-11-12' }], 'fitness[1].cause.changeId'));
  it('rejects seeded on a cause other than plan', () =>
    rejects([{ ...log[2], seeded: true }], 'fitness[0].seeded'));
  it('rejects a race result without a basis', () =>
    rejects([{ ...log[2], basis: undefined }], 'fitness[0].basis'));
  it('accepts a full log and rejects one entry more', () => {
    const entry = log[0];
    expect(checkFitnessLog(Array(MAX_FITNESS_ENTRIES).fill(entry))).toHaveLength(
      MAX_FITNESS_ENTRIES,
    );
    rejects(Array(MAX_FITNESS_ENTRIES + 1).fill(entry), 'fitness');
  });
});
