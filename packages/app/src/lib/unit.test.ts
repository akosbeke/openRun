import { changeUnit, generatePlan, logSession } from '@openrun/engine';
import type { IsoDate, Plan } from '@openrun/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';

const region = vi.hoisted(() => vi.fn());
vi.mock('@openrun/capacitor-watch', () => ({ AppSettings: { region } }));
const native = vi.hoisted(() => ({ on: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.on } }));

import { fixturePlans, repeatedWeekPlan } from '../test/plans';
import {
  UNIT_KEY,
  deviceUnit,
  fromKm,
  loadUnit,
  planCanFollow,
  saveUnit,
  toKm,
  unitForRegion,
  unitMondays,
} from './unit';

afterEach(() => {
  native.on = false;
  region.mockReset();
  vi.restoreAllMocks();
});

const memoryStorage = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v);
      return true;
    },
  };
};

it('has no unit until one is chosen', () => {
  expect(loadUnit(memoryStorage())).toBeUndefined();
});

it('ignores a stored unit it does not know', () => {
  expect(loadUnit(memoryStorage({ [UNIT_KEY]: 'furlong' }))).toBeUndefined();
});

it.each(['km', 'mi'] as const)('keeps the choice of %s', (unit) => {
  const storage = memoryStorage();
  expect(saveUnit(storage, unit)).toBe(true);
  expect(loadUnit(storage)).toBe(unit);
});

it('says when the choice could not be kept', () => {
  expect(saveUnit({ setItem: () => false }, 'mi')).toBe(false);
});

it.each(['US', 'GB', 'LR', 'MM'])('suggests miles in %s', (region) => {
  expect(unitForRegion(region)).toBe('mi');
});

it('suggests km elsewhere and when the region is unknown', () => {
  expect(unitForRegion('DE')).toBe('km');
  expect(unitForRegion(undefined)).toBe('km');
});

it('stores a typed distance as exact km and shows it back as typed', () => {
  expect(toKm(20, 'mi')).toBe(32.18688);
  expect(toKm(20, 'km')).toBe(20);
  expect(fromKm(toKm(20, 'mi'), 'mi')).toBe(20);
  expect(fromKm(toKm(26.2, 'mi'), 'mi')).toBe(26.2);
  expect(fromKm(7.5, 'km')).toBe(7.5);
});

it('rounds a converted distance to two decimals', () => {
  expect(fromKm(32.18688, 'km')).toBe(32.19);
  expect(fromKm(10, 'mi')).toBe(6.21);
});

describe('deviceUnit', () => {
  const browser = (language: string) =>
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(language);

  it('follows the region of the phone, not its language', async () => {
    native.on = true;
    browser('en-US');
    region.mockResolvedValue({ region: 'DE' });
    expect(await deviceUnit()).toBe('km');
    region.mockResolvedValue({ region: 'US' });
    browser('de-DE');
    expect(await deviceUnit()).toBe('mi');
  });

  it('is km when the phone has no region', async () => {
    native.on = true;
    region.mockResolvedValue({});
    expect(await deviceUnit()).toBe('km');
  });

  it('is km when the phone cannot tell, and logs why', async () => {
    native.on = true;
    const failure = new Error('nope');
    region.mockRejectedValue(failure);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await deviceUnit()).toBe('km');
    expect(error).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('follows the region of the browser language without asking the plugin', async () => {
    browser('en-GB');
    expect(await deviceUnit()).toBe('mi');
    browser('en-IE');
    expect(await deviceUnit()).toBe('km');
    browser('en');
    expect(await deviceUnit()).toBe('km');
    expect(region).not.toHaveBeenCalled();
  });
});

const TODAY = '2026-12-11';
const { benchmark } = fixturePlans;

const logFirstRun = (plan: Plan, from: IsoDate): Plan => {
  const run = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date >= from);
  if (run === undefined) throw new Error('no run');
  return logSession(
    plan,
    { sessionId: run.id, date: run.date, status: 'done', effort: 3 },
    run.date,
  );
};

describe('unitMondays', () => {
  it('lists the Mondays from today on', () => {
    expect(unitMondays(benchmark, TODAY, [])).toEqual([
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
    ]);
  });

  it('leaves out a Monday whose week holds a logged run', () => {
    expect(unitMondays(logFirstRun(benchmark, '2026-12-14'), '2026-12-14', [])[0]).toBe(
      '2026-12-21',
    );
  });

  it('leaves out every Monday up to a later logged week', () => {
    expect(unitMondays(logFirstRun(benchmark, '2026-12-21'), '2026-12-14', [])[0]).toBe(
      '2026-12-28',
    );
  });

  it('leaves out every Monday up to the planned day of a treadmill run waiting for its speeds', () => {
    expect(unitMondays(benchmark, '2026-12-14', ['2026-12-15-run-1'])[0]).toBe('2026-12-21');
    expect(unitMondays(benchmark, '2026-12-14', ['2026-12-21-run-1'])[0]).toBe('2026-12-28');
    expect(unitMondays(benchmark, '2026-12-14', ['2026-12-12-run-1'])[0]).toBe('2026-12-14');
  });
});

describe('planCanFollow', () => {
  it('is true for a plan by distance in the other unit', () => {
    expect(planCanFollow(benchmark, 'mi', TODAY, [])).toBe(true);
    expect(planCanFollow(benchmark, 'km', TODAY, [])).toBe(false);
  });

  it('is false for a plan by time', () => {
    const walk = fixturePlans.runWalkFirstTimer;
    expect(planCanFollow(walk, 'mi', walk.request.startDate, [])).toBe(false);
  });

  it('is false once no Monday is left', () => {
    expect(planCanFollow(benchmark, 'mi', '2027-01-18', [])).toBe(true);
    expect(planCanFollow(benchmark, 'mi', '2027-01-19', [])).toBe(false);
  });

  it('is false when the last week left holds a logged run', () => {
    expect(planCanFollow(logFirstRun(benchmark, '2027-01-18'), 'mi', '2027-01-18', [])).toBe(false);
  });

  it('is false when the last week left holds a treadmill run waiting for its speeds', () => {
    expect(planCanFollow(benchmark, 'mi', '2027-01-18', ['2027-01-18-run-1'])).toBe(false);
  });

  it('is true for a plan with a repeated week, so the sheet can say why it cannot change', () => {
    const repeated = repeatedWeekPlan();
    expect(planCanFollow(repeated, 'mi', repeated.request.startDate, [])).toBe(true);
  });

  it('is false when only the race is left', () => {
    const { request } = benchmark;
    if (request.kind !== 'race') throw new Error('benchmark is a race');
    const plan = generatePlan({ ...request, race: { ...request.race, date: '2027-01-25' } });
    const runs = plan.weeks.at(-1)?.sessions.filter((s) => s.kind !== 'strength');
    expect(runs?.map((s) => s.kind)).toEqual(['race']);
    expect(planCanFollow(plan, 'mi', '2027-01-18', [])).toBe(true);
    expect(planCanFollow(plan, 'mi', '2027-01-19', [])).toBe(false);
  });

  it('after a switch from a later Monday, only the way back is left', () => {
    const { proposed } = changeUnit(benchmark, { from: '2026-12-28', unit: 'mi' }, TODAY);
    expect(planCanFollow(proposed, 'mi', TODAY, [])).toBe(false);
    expect(planCanFollow(proposed, 'km', TODAY, [])).toBe(true);
  });

  it('lets an engine bug through', () => {
    const broken = { ...benchmark, profile: undefined } as unknown as Plan;
    expect(() => planCanFollow(broken, 'mi', TODAY, [])).toThrow(TypeError);
  });
});
