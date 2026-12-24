import { textFor } from '@plansays/text';
import { logSession } from '@plansays/engine';
import type { IsoDate, Plan, RaceResult, RunSession, Session } from '@plansays/engine';
import { describe, expect, it } from 'vitest';
import { fixturePlans, withActivity, withTuneUp } from '../test/plans';
import { addDays, planRange } from './dates';
import {
  barHeight,
  barLook,
  dayLabel,
  dayTitle,
  mainSession,
  restLine,
  sessionSeconds,
  sessionState,
  startTimeText,
} from './dayState';
import type { DayContext } from './dayState';

const text = textFor('en');

const plan = fixturePlans.benchmark;
const sessions = plan.weeks.flatMap((w) => w.sessions);
const run = sessions.find((s): s is RunSession => s.kind === 'run' && s.effort <= 3);
const hardRun = sessions.find((s): s is RunSession => s.kind === 'run' && s.effort >= 4);
const race = sessions.find((s) => s.kind === 'race');
const strength = sessions.find((s) => s.kind === 'strength');
if (!run || !hardRun || race?.kind !== 'race' || !strength)
  throw new Error('fixture lacks a session kind');

const ctx = (today: IsoDate, over: Partial<DayContext> = {}): DayContext => ({
  plan,
  today,
  pendingIds: [],
  ...over,
});
const logged = (p: Plan, s: RunSession, status: 'done' | 'skipped'): Plan =>
  logSession(
    p,
    {
      sessionId: s.id,
      date: s.date,
      status,
      ...(status === 'done' ? { effort: 3 } : { skipReason: 'ill' as const }),
    },
    s.date,
  );
const tuned = withTuneUp(plan, { date: '2026-12-19', distanceM: 5000, name: 'Parkrun' });
const tuneUp = tuned.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'tuneUp');
if (tuneUp?.kind !== 'tuneUp') throw new Error('no tune-up');
const result: RaceResult = { distanceM: 10_000, timeS: 3000, date: race.date };

// A hard hike on the Sunday rest day of week 4
const HIKE_DAY = '2026-12-20';
const hiked = withActivity(plan, { date: HIKE_DAY, type: 'hike', minutes: 180, effort: 5 });
const hike = hiked.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'activity');
if (hike?.kind !== 'activity') throw new Error('no planned hike');

const runOf = (p: Plan, templateId: RunSession['templateId']): RunSession => {
  const found = p.weeks
    .flatMap((w) => w.sessions)
    .find((s) => s.kind === 'run' && s.templateId === templateId);
  if (found?.kind !== 'run') throw new Error(`no ${templateId} run`);
  return found;
};

describe('sessionState', () => {
  it('is done for a run logged done', () => {
    const p = logged(plan, run, 'done');
    expect(sessionState(run, ctx(run.date, { plan: p }))).toBe('done');
  });

  it('is skipped for a run logged skipped', () => {
    const p = logged(plan, run, 'skipped');
    expect(sessionState(run, ctx(run.date, { plan: p }))).toBe('skipped');
  });

  it('is waiting for a past run whose treadmill speeds are pending', () => {
    expect(sessionState(run, ctx(addDays(run.date, 1), { pendingIds: [run.id] }))).toBe('waiting');
  });

  it('is waiting for a run today whose treadmill speeds are pending', () => {
    expect(sessionState(run, ctx(run.date, { pendingIds: [run.id] }))).toBe('waiting');
  });

  it('is missed for a past run with no log', () => {
    expect(sessionState(run, ctx(addDays(run.date, 1)))).toBe('missed');
  });

  it('is today for a run today and upcoming for a run later', () => {
    expect(sessionState(run, ctx(run.date))).toBe('today');
    expect(sessionState(run, ctx(addDays(run.date, -1)))).toBe('upcoming');
  });

  it('is past for a race with no result and done with one', () => {
    const after = addDays(race.date, 1);
    expect(sessionState(race, ctx(after))).toBe('past');
    expect(sessionState(race, ctx(after, { goalResult: result }))).toBe('done');
  });

  it('is past for a tune-up before today', () => {
    expect(sessionState(tuneUp, ctx(addDays(tuneUp.date, 1), { plan: tuned }))).toBe('past');
  });

  it('is past for strength before today', () => {
    expect(sessionState(strength, ctx(addDays(strength.date, 1)))).toBe('past');
  });
});

describe('sessionState of a planned activity', () => {
  it('is done once an activity of its type is logged that day, else planned or past', () => {
    const on = (today: IsoDate, logged: { date: IsoDate; type: 'hike' | 'walk' }[] = []) =>
      sessionState(
        hike,
        ctx(today, {
          plan: hiked,
          activities: logged.map(({ date, type }) => ({
            id: `${type}-${date}`,
            source: { bundleId: 'com.apple.health.test' },
            start: `${date}T08:00:00.000Z`,
            end: `${date}T11:00:00.000Z`,
            date,
            type,
            durationS: 10800,
          })),
        }),
      );
    expect(on(HIKE_DAY)).toBe('today');
    expect(on('2026-12-19')).toBe('upcoming');
    expect(on('2026-12-21')).toBe('past');
    expect(on(HIKE_DAY, [{ date: HIKE_DAY, type: 'walk' }])).toBe('today');
    expect(on(HIKE_DAY, [{ date: '2026-12-19', type: 'hike' }])).toBe('today');
    expect(on(HIKE_DAY, [{ date: HIKE_DAY, type: 'hike' }])).toBe('done');
  });
});

describe('barLook', () => {
  it('shows full colour for done, waiting, past and today', () => {
    for (const s of ['done', 'waiting', 'past', 'today'] as const) expect(barLook(s)).toBe('full');
  });

  it('dims upcoming and outlines skipped and missed', () => {
    expect(barLook('upcoming')).toBe('dim');
    expect(barLook('skipped')).toBe('outline');
    expect(barLook('missed')).toBe('outline');
  });
});

describe('barHeight', () => {
  it('is 56 for the longest session of an hour or more', () => {
    expect(barHeight(5400, 5400)).toBe(56);
    expect(barHeight(3600, 3600)).toBe(56);
  });

  it('scales against at least 60 minutes', () => {
    expect(barHeight(1800, 1800)).toBe(28);
  });

  it('has a minimum of 10', () => {
    expect(barHeight(60, 7200)).toBe(10);
  });
});

describe('sessionSeconds', () => {
  it('uses duration for a run, target time for a race and minutes for strength', () => {
    expect(sessionSeconds(run)).toBe(run.estimatedDurationS);
    expect(sessionSeconds(race)).toBe(race.targetTimeS);
    if (strength.kind !== 'strength') throw new Error('strength');
    expect(sessionSeconds(strength)).toBe(strength.minutes * 60);
  });
});

describe('dayTitle', () => {
  it('names today, yesterday, tomorrow and otherwise the weekday', () => {
    expect(dayTitle('2026-11-26', '2026-11-26', text)).toBe('Today');
    expect(dayTitle('2026-11-25', '2026-11-26', text)).toBe('Yesterday');
    expect(dayTitle('2026-11-27', '2026-11-26', text)).toBe('Tomorrow');
    expect(dayTitle('2026-11-28', '2026-11-26', text)).toBe('Saturday');
  });
});

describe('restLine', () => {
  const rest = (s: Session, today: IsoDate) => restLine(addDays(s.date, 1), ctx(today), text);

  it('says the hard day pays off after a done run of effort 4 or 5', () => {
    const p = logged(plan, hardRun, 'done');
    const day = addDays(hardRun.date, 1);
    expect(restLine(day, ctx(day, { plan: p }), text)).toBe(
      'Yesterday was hard. Today is when it pays off.',
    );
  });

  it('says it after a race', () => {
    expect(rest(race, addDays(race.date, 1))).toBe(
      'Yesterday was hard. Today is when it pays off.',
    );
  });

  it('says it after a tune-up', () => {
    const day = addDays(tuneUp.date, 1);
    expect(restLine(day, ctx(day, { plan: tuned }), text)).toBe(
      'Yesterday was hard. Today is when it pays off.',
    );
  });

  it('says nothing planned after an easy run', () => {
    const p = logged(plan, run, 'done');
    const day = addDays(run.date, 1);
    expect(restLine(day, ctx(day, { plan: p }), text)).toBe('Nothing planned today.');
  });

  it('says nothing planned after a done easy run with strides', () => {
    const base = fixturePlans.baseOpenEnded;
    const strides = runOf(base, 'easy-strides');
    const day = addDays(strides.date, 1);
    expect(restLine(day, ctx(day, { plan: logged(base, strides, 'done') }), text)).toBe(
      'Nothing planned today.',
    );
  });

  it('says nothing planned after a missed hard run', () => {
    const day = addDays(hardRun.date, 1);
    expect(restLine(day, ctx(day), text)).toBe('Nothing planned today.');
  });

  it('says nothing planned after nothing', () => {
    expect(restLine('2020-01-02', ctx('2020-01-02'), text)).toBe('Nothing planned today.');
  });

  it('says nothing planned for a past day, even after a hard one', () => {
    const p = logged(plan, hardRun, 'done');
    const day = addDays(hardRun.date, 1);
    expect(restLine(day, ctx(addDays(day, 1), { plan: p }), text)).toBe('Nothing planned.');
  });

  it('says nothing planned for a day after today', () => {
    const p = logged(plan, hardRun, 'done');
    const day = addDays(hardRun.date, 1);
    expect(restLine(day, ctx(hardRun.date, { plan: p }), text)).toBe('Nothing planned.');
  });
});

describe('dayLabel', () => {
  it('names the date, then each session with its size and state', () => {
    const p = logged(plan, run, 'done');
    const label = dayLabel(run.date, [run], ctx(run.date, { plan: p }), 'km', text);
    expect(label).toBe(
      `${text.format.date(run.date, 'full')}, ${text.runName(run.nameId)} ${text.plan.session.size(run, 'km')}, done`,
    );
  });

  it('joins several sessions with a comma and says nothing of a past strength state', () => {
    const label = dayLabel(
      run.date,
      [run, strength],
      ctx(addDays(strength.date > run.date ? strength.date : run.date, 1), {
        plan: logged(plan, run, 'done'),
      }),
      'km',
      text,
    );
    expect(label).toBe(
      `${text.format.date(run.date, 'full')}, ${text.runName(run.nameId)} ${text.plan.session.size(run, 'km')}, done, Strength ${strength.minutes} min`,
    );
  });

  it('a day with only a hike is not shown as rest', () => {
    const c = ctx('2026-12-11', { plan: hiked });
    const day = [hike];
    expect(mainSession(day)).toBe(hike);
    expect(dayLabel(HIKE_DAY, day, c, 'km', text)).toBe(
      `${text.format.date(HIKE_DAY, 'full')}, Hike 3 h, planned`,
    );
  });

  it('keeps the run main on a day that also has a planned activity', () => {
    const p = withActivity(plan, { date: '2026-12-19', type: 'yoga', minutes: 30 }, '2026-12-11');
    const day = p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === '2026-12-19');
    expect(day.map((s) => s.kind)).toEqual(['run', 'activity']);
    expect(mainSession(day)?.kind).toBe('run');
  });

  it('says rest for a day with no session', () => {
    expect(dayLabel('2026-11-27', [], ctx('2026-11-27'), 'km', text)).toBe(
      'Friday 27 November, rest',
    );
  });

  it('says a day outside the plan is outside it, not rest', () => {
    const { start, end } = planRange(plan);
    for (const date of [addDays(start, -1), addDays(end, 1)]) {
      expect(dayLabel(date, [], ctx(start), 'km', text)).toBe(
        `${text.format.date(date, 'full')}, outside this plan`,
      );
    }
    for (const date of [start, end]) {
      expect(dayLabel(date, [], ctx(start), 'km', text)).toMatch(/, rest$/);
    }
  });

  it('says the days a follower takes from the last week are outside the plan', () => {
    const { start } = planRange(plan);
    const cut = ctx(start, { end: addDays(start, 2) });
    expect(dayLabel(addDays(start, 2), [], cut, 'km', text)).toMatch(/, rest$/);
    expect(dayLabel(addDays(start, 3), [], cut, 'km', text)).toMatch(/, outside this plan$/);
  });

  it('uses the words skipped, recorded, missed and planned', () => {
    const at = (c: DayContext) => dayLabel(run.date, [run], c, 'km', text);
    expect(at(ctx(run.date, { plan: logged(plan, run, 'skipped') }))).toMatch(/, skipped$/);
    expect(at(ctx(run.date, { pendingIds: [run.id] }))).toMatch(/, recorded$/);
    expect(at(ctx(addDays(run.date, 1)))).toMatch(/, missed$/);
    expect(at(ctx(run.date))).toMatch(/, planned$/);
    expect(at(ctx(addDays(run.date, -1)))).toMatch(/, planned$/);
  });
});

describe('startTimeText', () => {
  const startTimes = { [run.id]: '07:05' };

  it('is the time set for the session, as the language writes it', () => {
    expect(startTimeText(run, ctx(run.date, { startTimes }), text)).toBe('07:05');
    expect(startTimeText(run, ctx(run.date, { startTimes }), textFor('hu'))).toBe('7:05');
  });

  it('is nothing without a time, and for a session that is logged', () => {
    expect(startTimeText(run, ctx(run.date), text)).toBeUndefined();
    expect(startTimeText(strength, ctx(run.date, { startTimes }), text)).toBeUndefined();
    for (const status of ['done', 'skipped'] as const) {
      const c = ctx(run.date, { plan: logged(plan, run, status), startTimes });
      expect(startTimeText(run, c, text), status).toBeUndefined();
    }
  });

  it('is nothing once a recording or a result says when it happened', () => {
    const done = {
      id: 'a1',
      source: { bundleId: 'com.apple.health.test' },
      start: `${HIKE_DAY}T07:00:00.000Z`,
      end: `${HIKE_DAY}T10:00:00.000Z`,
      date: HIKE_DAY,
      type: 'hike',
      durationS: 10800,
    } as const;
    const times = { ...startTimes, [hike.id]: '20:00', [race.id]: '09:30' };
    const cases: [string, Session, DayContext][] = [
      ['waiting', run, ctx(run.date, { pendingIds: [run.id], startTimes: times })],
      ['activity', hike, ctx(HIKE_DAY, { plan: hiked, activities: [done], startTimes: times })],
      ['race', race, ctx(race.date, { goalResult: result, startTimes: times })],
    ];
    for (const [name, session, c] of cases) {
      expect(startTimeText(session, c, text), name).toBeUndefined();
      expect(dayLabel(session.date, [session], c, 'km', text), name).not.toMatch(/\d\d:\d\d/);
    }
  });

  it('stays on a missed session and one of a past day', () => {
    const times = { ...startTimes, [strength.id]: '19:30' };
    const missed = ctx(addDays(run.date, 1), { startTimes: times });
    expect(startTimeText(run, missed, text)).toBe('07:05');
    const past = ctx(addDays(strength.date, 1), { startTimes: times });
    expect(startTimeText(strength, past, text)).toBe('19:30');
  });

  it('is in the label of its day', () => {
    const c = ctx(run.date, { startTimes });
    expect(dayLabel(run.date, [run], c, 'km', text)).toMatch(/, 07:05, planned$/);
  });
});
