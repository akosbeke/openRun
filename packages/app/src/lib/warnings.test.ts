import { explain } from '@openrun/engine';
import type { Reason } from '@openrun/engine';
import { fixturePlans } from '../test/plans';
import { warningTexts } from './warnings';

const downgraded = (week: number, intensity: 'light' | 'moderate'): Reason => ({
  code: 'STRENGTH_DOWNGRADED',
  params: { week, from: { type: 'lower', intensity }, to: { type: 'core', intensity: 'light' } },
});
const fit = (week: number): Reason => ({
  code: 'QUALITY_FIT_TO_WEEK',
  params: { week, from: 1, to: 0 },
});

describe('warningTexts', () => {
  it('lists weeks of a repeating warning in one line', () => {
    const texts = warningTexts(
      [4, 8, 12, 14, 16, 17, 18].map((w) => downgraded(w, 'light')),
      'km',
    );
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Weeks 4, 8, 12, 14 and 16–18: a light lower-body/);
  });

  it('keeps warnings that differ apart', () => {
    const texts = warningTexts(
      [downgraded(6, 'moderate'), downgraded(4, 'light'), downgraded(10, 'moderate')],
      'km',
    );
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatch(/^Weeks 6 and 10: a moderate/);
    expect(texts[1]).toMatch(/^Week 4: a light/);
  });

  it('joins two weeks in a row with and, three or more with a dash', () => {
    expect(warningTexts([downgraded(4, 'light'), downgraded(5, 'light')], 'km')[0]).toMatch(
      /^Weeks 4 and 5: /,
    );
    expect(
      warningTexts(
        [4, 5, 6].map((w) => downgraded(w, 'light')),
        'km',
      )[0],
    ).toMatch(/^Weeks 4–6: /);
    expect(
      warningTexts(
        [4, 5, 9].map((w) => downgraded(w, 'light')),
        'km',
      )[0],
    ).toMatch(/^Weeks 4, 5 and 9: /);
  });

  it('sorts weeks, counts a week once and accepts week 0', () => {
    const texts = warningTexts(
      [3, 0, 1, 3].map((w) => downgraded(w, 'light')),
      'km',
    );
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/^Weeks 0, 1 and 3: /);
  });

  it('turns a sentence about one week into one about several', () => {
    expect(warningTexts([fit(2), fit(3)], 'km')).toEqual([
      'Weeks 2 and 3 are too small for 1 hard sessions, even shortened, so they have 0; the rest are easy runs.',
    ]);
    const runs = (week: number): Reason => ({
      code: 'RUNS_REDUCED',
      params: { week, from: 4, to: 3 },
    });
    expect(warningTexts([runs(2), runs(3)], 'km')).toEqual([
      'Weeks 2 and 3 are too small for 4 runs of a useful length, so they have 3.',
    ]);
    const trial = (week: number): Reason => ({ code: 'TIME_TRIAL_SKIPPED', params: { week } });
    expect(warningTexts([trial(2), trial(3)], 'km')).toEqual([
      'Weeks 2 and 3 are too small for a 5K time trial, so the plan leaves it out. Your paces stay as they are.',
    ]);
    const dropped = (week: number): Reason => ({
      code: 'STRENGTH_DROPPED',
      params: { week, type: 'core' },
    });
    expect(warningTexts([dropped(2), dropped(3)], 'km')[0]).toMatch(
      /^Weeks 2 and 3: core strength was left out/,
    );
    const reduced = (week: number): Reason => ({
      code: 'QUALITY_REDUCED',
      params: { week, from: 2, to: 1 },
    });
    expect(warningTexts([reduced(2), reduced(3)], 'km')[0]).toMatch(
      /^Weeks 2 and 3: instead of 2 hard sessions/,
    );
  });

  it('writes a single week and a warning without a week as explain does', () => {
    const plain: Reason = { code: 'INJURY_GROWTH_REDUCED', params: undefined };
    expect(warningTexts([fit(2), plain], 'km')).toEqual([
      explain(fit(2), 'km'),
      explain(plain, 'km'),
    ]);
  });

  it('does not group a warning with a week whose text has no week', () => {
    const away: Reason = { code: 'AWAY_EASY', params: { week: 2 } };
    const other: Reason = { code: 'AWAY_EASY', params: { week: 3 } };
    expect(warningTexts([away, other], 'km')).toEqual([explain(away, 'km'), explain(other, 'km')]);
  });

  it('puts a group where its first warning stood', () => {
    const plain: Reason = { code: 'INJURY_GROWTH_REDUCED', params: undefined };
    const texts = warningTexts([plain, fit(2), downgraded(1, 'light'), fit(3)], 'km');
    expect(texts[0]).toBe(explain(plain, 'km'));
    expect(texts[1]).toMatch(/^Weeks 2 and 3 are too small/);
    expect(texts[2]).toMatch(/^Week 1: /);
  });

  it.each(Object.entries(fixturePlans))(
    'leaves no two texts equal apart from their week in %s',
    (_id, plan) => {
      const texts = warningTexts(plan.warnings, 'km');
      const stripped = texts.map((t) =>
        t
          .replace(/^Weeks? [\d,–and ]+?(?=:| are | is )/, '')
          .replace(/^ are /, ' is ')
          .replace('so they have', 'so it has'),
      );
      expect(new Set(stripped).size).toBe(stripped.length);
    },
  );
});
