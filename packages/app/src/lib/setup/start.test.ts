import { PlanTooShortError, generatePlan } from '@plansays/engine';
import type * as Engine from '@plansays/engine';
import type { PlanRequest } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { vi } from 'vitest';
import type { SetupDraft } from './draft';
import { draftToRequest } from './draft';
import { startOptions } from './start';

const text = textFor('en');

const engine = vi.hoisted(() => ({
  fail: undefined as ((r: PlanRequest) => Error | undefined) | undefined,
}));
vi.mock('@plansays/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof Engine>();
  return {
    ...actual,
    generatePlan: (r: PlanRequest) => {
      const e = engine.fail?.(r);
      if (e) throw e;
      return actual.generatePlan(r);
    },
  };
});

afterEach(() => {
  engine.fail = undefined;
});

const base: SetupDraft = {
  v: 1,
  mode: 'new',
  kind: 'race',
  race: { date: '2027-03-04', distance: '10k', elevation: 'flat' },
  you: { level: 4, injuryHistory: false, age: 35 },
  week: { runsPerWeek: 4, availableDays: ['mon', 'tue', 'thu', 'sat'], longRunDay: 'mon' },
  fitness: {
    result: { distanceM: 10000, timeS: 3120, date: '2026-11-15' },
    weeklyVolumeKm: 34,
    longestRunKm: 11,
  },
};

const weeksFor = (d: SetupDraft, startDate: string): number =>
  generatePlan(
    draftToRequest({
      ...d,
      startDate,
      strength: { mode: 'off' },
      style: { volume: 'steady', difficulty: 'comfortable' },
    }),
  ).weeks.length;

describe('startOptions', () => {
  it('a plan lined up next starts tomorrow at the earliest', () => {
    const options = startOptions({ ...base, mode: 'next' }, '2026-12-10', 'km', text);
    expect(options.map((o) => o.choice)).toEqual(['tomorrow', 'nextMonday']);
    expect(options.every((o) => o.date > '2026-12-10')).toBe(true);
  });

  it('lists today, tomorrow and next Monday with the engine plan length', () => {
    const today = '2026-12-10';
    const options = startOptions(base, today, 'km', text);
    expect(options.map((o) => [o.choice, o.date])).toEqual([
      ['today', '2026-12-10'],
      ['tomorrow', '2026-12-11'],
      ['nextMonday', '2026-12-14'],
    ]);
    for (const o of options) {
      expect(o).toMatchObject({ ok: true, weeks: weeksFor(base, o.date) });
    }
  });

  it('keeps Today and moves Next Monday a week on when today is a Monday', () => {
    const options = startOptions(base, '2026-12-14', 'km', text);
    expect(options.map((o) => [o.choice, o.date])).toEqual([
      ['today', '2026-12-14'],
      ['tomorrow', '2026-12-15'],
      ['nextMonday', '2026-12-21'],
    ]);
  });

  it('tells the user to pick a later race date when the race is too close', () => {
    const d = { ...base, race: { ...base.race, date: '2026-12-20' } } as SetupDraft;
    const options = startOptions(d, '2026-12-10', 'km', text);
    expect(options).toHaveLength(3);
    for (const o of options) {
      expect(o.ok).toBe(false);
      if (!o.ok) {
        expect(o.message).toMatch(/needs at least \d+ weeks/);
        expect(o.message).toMatch(/Pick a later race date/);
      }
    }
  });

  it('names the earliest start on each row and adds one extra row when the race is too far', () => {
    const d = { ...base, race: { ...base.race, date: '2028-01-01' } } as SetupDraft;
    const options = startOptions(d, '2026-12-10', 'km', text);
    expect(options).toHaveLength(4);
    const extra = options[3];
    expect(extra).toMatchObject({ choice: 'earliest', ok: true });
    for (const o of options.slice(0, 3)) {
      expect(o.ok).toBe(false);
      if (!o.ok)
        expect(o.message).toMatch(
          /^The race is too far away\. The earliest start that makes sense is \w{3} \d+ \w{3} \d{4}\.$/,
        );
    }
    if (extra?.ok !== true) throw new Error('expected an ok extra row');
    expect(extra.weeks).toBe(weeksFor(d, extra.date));
  });

  it('gives the engine week count for an open-ended base plan', () => {
    const d: SetupDraft = {
      ...base,
      kind: 'base',
      base: { ceilingKm: 40, weeks: 'open' },
    };
    const options = startOptions(d, '2026-12-10', 'km', text);
    for (const o of options) {
      expect(o).toMatchObject({ ok: true, weeks: weeksFor(d, o.date) });
    }
  });
});

describe('startOptions with later answers already given', () => {
  it('ignores a strength answer the engine would reject', () => {
    const d: SetupDraft = {
      ...base,
      strength: {
        mode: 'checklist',
        sessionsPerWeek: 2,
        availableDays: [],
        legDay: 'withHardRuns',
        focus: 'running',
        minutes: 30,
        equipment: 'gym',
      },
    };
    const options = startOptions(d, '2026-12-10', 'km', text);
    expect(options).toHaveLength(3);
    for (const o of options) {
      expect(o).toMatchObject({ ok: true, weeks: weeksFor(base, o.date) });
    }
  });
});

describe('startOptions error messages', () => {
  it('explains other request errors in a plain sentence without field names', () => {
    const d: SetupDraft = { ...base, week: { ...base.week, longRunDay: 'sun' } };
    const options = startOptions(d, '2026-12-10', 'km', text);
    for (const o of options) {
      expect(o).toMatchObject({
        ok: false,
        message: 'Your long run has to be on one of the days you can run.',
      });
    }
  });

  it('gives a limit in the app unit', () => {
    const d: SetupDraft = { ...base, fitness: { ...base.fitness, weeklyVolumeKm: 301 } };
    const message = (unit: 'km' | 'mi') => startOptions(d, '2026-12-10', unit, text)[0];
    expect(message('km')).toMatchObject({ message: 'Enter a weekly distance of up to 300 km.' });
    expect(message('mi')).toMatchObject({ message: 'Enter a weekly distance of up to 186 mi.' });
  });

  it('builds each option in the app unit, as the plan will be', () => {
    const units: (string | undefined)[] = [];
    engine.fail = (r) => {
      units.push(r.unit);
      return undefined;
    };
    startOptions(base, '2026-12-10', 'mi', text);
    expect(units).toEqual(['mi', 'mi', 'mi']);
  });

  it('shows the earliest sensible start as unavailable when the engine rejects it too', () => {
    const d = { ...base, race: { ...base.race, date: '2028-01-01' } } as SetupDraft;
    const suggested = startOptions(d, '2026-12-10', 'km', text)[3]?.date;
    engine.fail = (r) => (r.startDate === suggested ? new PlanTooShortError(11, 12) : undefined);
    const extra = startOptions(d, '2026-12-10', 'km', text)[3];
    expect(extra).toMatchObject({ choice: 'earliest', ok: false });
  });
});

describe('startOptions with a race in the past', () => {
  it('tells the user to pick a later race date on every row', () => {
    const d = { ...base, race: { ...base.race, date: '2026-11-01' } } as SetupDraft;
    const options = startOptions(d, '2026-12-10', 'km', text);
    expect(options).toHaveLength(3);
    for (const o of options) {
      expect(o.ok).toBe(false);
      if (!o.ok) expect(o.message).toMatch(/Pick a later race date/);
    }
  });
});
