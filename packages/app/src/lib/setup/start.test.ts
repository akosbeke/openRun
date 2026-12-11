import { generatePlan } from '@openrun/engine';
import type { SetupDraft } from './draft';
import { draftToRequest } from './draft';
import { startOptions } from './start';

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
  it('lists today, tomorrow and next Monday with the engine plan length', () => {
    const today = '2026-12-10';
    const options = startOptions(base, today);
    expect(options.map((o) => [o.label, o.date])).toEqual([
      ['Today', '2026-12-10'],
      ['Tomorrow', '2026-12-11'],
      ['Next Monday', '2026-12-14'],
    ]);
    for (const o of options) {
      expect(o).toMatchObject({ ok: true, weeks: weeksFor(base, o.date) });
    }
  });

  it('keeps Today and moves Next Monday a week on when today is a Monday', () => {
    const options = startOptions(base, '2026-12-14');
    expect(options.map((o) => [o.label, o.date])).toEqual([
      ['Today', '2026-12-14'],
      ['Tomorrow', '2026-12-15'],
      ['Next Monday', '2026-12-21'],
    ]);
  });

  it('tells the user to pick a later race date when the race is too close', () => {
    const d = { ...base, race: { ...base.race, date: '2026-12-20' } } as SetupDraft;
    const options = startOptions(d, '2026-12-10');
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
    const options = startOptions(d, '2026-12-10');
    expect(options).toHaveLength(4);
    const extra = options[3];
    expect(extra).toMatchObject({ label: 'Earliest sensible start', ok: true });
    for (const o of options.slice(0, 3)) {
      expect(o.ok).toBe(false);
      if (!o.ok)
        expect(o.message).toMatch(
          /^Race is too far away: earliest sensible start is \w{3} \d+ \w{3}\.$/,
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
    const options = startOptions(d, '2026-12-10');
    for (const o of options) {
      expect(o).toMatchObject({ ok: true, weeks: weeksFor(d, o.date) });
    }
  });
});

describe('startOptions with a race in the past', () => {
  it('tells the user to pick a later race date on every row', () => {
    const d = { ...base, race: { ...base.race, date: '2026-11-01' } } as SetupDraft;
    const options = startOptions(d, '2026-12-10');
    expect(options).toHaveLength(3);
    for (const o of options) {
      expect(o.ok).toBe(false);
      if (!o.ok) expect(o.message).toMatch(/Pick a later race date/);
    }
  });
});
