import { describe, expect, it } from 'vitest';
import { applyRealign, easeOff, goAway } from './adjust.js';
import { addDays } from './dates.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { generatePlan } from './generate.js';
import { logSession } from './log.js';
import { lastDay } from './operations.js';
import { dismissSkipSuggestion, skipSuggestion } from './skip.js';
import type { IsoDate, Plan, PlanRequest, SkipReason } from './types.js';

const plan = generatePlan(benchmarkRequest());
// Week 3 runs: Mon 7, Tue 8, Thu 10, Sat 12 December
const MON = '2026-12-07';
const TUE = '2026-12-08';
const THU = '2026-12-10';

const runOn = (p: Plan, date: IsoDate): string => {
  const run = p.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run' && s.date === date);
  if (!run) throw new Error(`fixture plan has no run on ${date}`);
  return run.id;
};
const skip = (p: Plan, date: IsoDate, reason: SkipReason, today: IsoDate): Plan =>
  logSession(p, { sessionId: runOn(p, date), date, status: 'skipped', skipReason: reason }, today);
const done = (p: Plan, date: IsoDate, today: IsoDate): Plan =>
  logSession(
    p,
    { sessionId: runOn(p, date), date, status: 'done', where: 'outdoors', effort: 5 },
    today,
  );

describe('skipSuggestion', () => {
  it('an ill skip of today’s run suggests three days off from tomorrow', () => {
    expect(skipSuggestion(skip(plan, THU, 'ill', THU), THU)).toEqual({
      sessionId: runOn(plan, THU),
      reason: 'ill',
      kind: 'away',
      trip: { start: addDays(THU, 1), end: addDays(THU, 3), running: 'none' },
    });
  });

  it('an injured skip of yesterday’s run suggests three days off from today', () => {
    expect(skipSuggestion(skip(plan, MON, 'injured', TUE), TUE)).toEqual({
      sessionId: runOn(plan, MON),
      reason: 'injured',
      kind: 'away',
      trip: { start: TUE, end: addDays(TUE, 2), running: 'none' },
    });
  });

  it('a tired or sore skip of yesterday’s run suggests easing off for five days from today', () => {
    expect(skipSuggestion(skip(plan, MON, 'tiredOrSore', TUE), TUE)).toEqual({
      sessionId: runOn(plan, MON),
      reason: 'tiredOrSore',
      kind: 'easing',
      window: { start: TUE, days: 5 },
    });
  });

  it('a skip for no time or another reason suggests nothing', () => {
    expect(skipSuggestion(skip(plan, THU, 'noTime', THU), THU)).toBeUndefined();
    expect(skipSuggestion(skip(plan, THU, 'other', THU), THU)).toBeUndefined();
  });

  it('a skip suggests for two days after it, not three', () => {
    const skipped = skip(plan, MON, 'ill', MON);
    expect(skipSuggestion(skipped, addDays(MON, 2))?.kind).toBe('away');
    expect(skipSuggestion(skipped, addDays(MON, 3))).toBeUndefined();
  });

  it('a later no-time skip leaves an earlier ill skip suggesting', () => {
    const today = addDays(TUE, 1);
    const skipped = skip(skip(plan, MON, 'ill', today), TUE, 'noTime', today);
    expect(skipSuggestion(skipped, today)).toMatchObject({
      sessionId: runOn(plan, MON),
      reason: 'ill',
      trip: { start: today },
    });
  });

  it('a run logged done after the skip hides the suggestion', () => {
    expect(skipSuggestion(done(skip(plan, MON, 'ill', TUE), TUE, TUE), TUE)).toBeUndefined();
  });

  it('re-logging the skip for no time hides the suggestion', () => {
    expect(skipSuggestion(skip(skip(plan, MON, 'ill', TUE), MON, 'noTime', TUE), TUE)).toBe(
      undefined,
    );
  });

  it('a dismissed skip stays hidden until its reason changes', () => {
    const dismissed = dismissSkipSuggestion(skip(plan, MON, 'tiredOrSore', TUE), TUE);
    expect(dismissed.skipDismissed).toEqual({ sessionId: runOn(plan, MON), reason: 'tiredOrSore' });
    expect(skipSuggestion(dismissed, TUE)).toBeUndefined();
    expect(skipSuggestion(skip(dismissed, MON, 'ill', TUE), TUE)?.kind).toBe('away');
  });

  it('a dismissed skip does not bring an older body skip back when it is re-logged for no time', () => {
    const today = addDays(TUE, 1);
    const skipped = skip(skip(plan, MON, 'ill', today), TUE, 'ill', today);
    const dismissed = dismissSkipSuggestion(skipped, today);
    expect(dismissed.skipDismissed?.sessionId).toBe(runOn(plan, TUE));
    expect(skipSuggestion(skip(dismissed, TUE, 'noTime', today), today)).toBeUndefined();
  });

  it('a newer body skip suggests again after an older one was dismissed', () => {
    const dismissed = dismissSkipSuggestion(skip(plan, TUE, 'tiredOrSore', THU), THU);
    expect(skipSuggestion(skip(dismissed, THU, 'ill', THU), THU)).toMatchObject({
      sessionId: runOn(plan, THU),
      kind: 'away',
    });
  });

  it('an easing recorded over today but ending before the prefill start hides the suggestion', () => {
    const eased = easeOff(plan, { start: TUE, days: 3 }, TUE).proposed;
    expect(skipSuggestion(skip(eased, THU, 'ill', THU), THU)).toBeUndefined();
  });

  it('a realign ramp covering today hides the suggestion', () => {
    const skipped = skip(plan, MON, 'injured', TUE);
    const realign = { kind: 'realign', from: TUE, daysOff: 6 } as const;
    expect(skipSuggestion(skipped, TUE)).toBeDefined();
    const realigned = { ...applyRealign(skipped, realign), adjustments: [realign] };
    expect(skipSuggestion(realigned, TUE)).toBeUndefined();
  });

  it('applying the suggested trip hides the suggestion, and undo brings it back', () => {
    const skipped = skip(plan, MON, 'injured', TUE);
    const suggestion = skipSuggestion(skipped, TUE);
    if (suggestion?.kind !== 'away') throw new Error('expected an away suggestion');
    const applied = goAway(skipped, suggestion.trip, TUE).proposed;
    expect(skipSuggestion(applied, TUE)).toBeUndefined();
    expect(skipSuggestion(skipped, TUE)).toEqual(suggestion);
  });

  it('applying the trip suggested by an ill skip of today’s run hides the suggestion', () => {
    const skipped = skip(plan, THU, 'ill', THU);
    const suggestion = skipSuggestion(skipped, THU);
    if (suggestion?.kind !== 'away') throw new Error('expected an away suggestion');
    expect(skipSuggestion(goAway(skipped, suggestion.trip, THU).proposed, THU)).toBeUndefined();
  });

  it('applying the easing suggested by a tired or sore skip of today’s run hides the suggestion', () => {
    const skipped = skip(plan, THU, 'tiredOrSore', THU);
    const suggestion = skipSuggestion(skipped, THU);
    if (suggestion?.kind !== 'easing') throw new Error('expected an easing suggestion');
    expect(skipSuggestion(easeOff(skipped, suggestion.window, THU).proposed, THU)).toBeUndefined();
  });

  it('an ill skip whose trip would include race day suggests nothing', () => {
    const race = plan.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'race')?.date;
    if (!race) throw new Error('fixture plan has no race session');
    const lastRun = addDays(race, -3);
    expect(skipSuggestion(skip(plan, lastRun, 'ill', lastRun), lastRun)).toBeUndefined();
  });

  it('an ill skip whose trip would start after the plan suggests nothing', () => {
    const bench = benchmarkRequest();
    const request: PlanRequest = {
      kind: 'base',
      startDate: bench.startDate,
      runner: { ...bench.runner, availableDays: ['tue', 'thu', 'sat', 'sun'], longRunDay: 'sun' },
      fitness: bench.fitness,
      style: bench.style,
      strength: bench.strength,
      base: { ceilingKm: 40, weeks: 8 },
    };
    const base = generatePlan(request);
    const last = lastDay(base);
    expect(skipSuggestion(skip(base, last, 'ill', last), last)).toBeUndefined();
  });
});

describe('skipSuggestion input', () => {
  it('rejects an invalid today', () => {
    expect(() => skipSuggestion(plan, undefined as unknown as IsoDate)).toThrow(
      InvalidRequestError,
    );
  });
});

describe('dismissSkipSuggestion', () => {
  it('throws when there is no suggestion to dismiss', () => {
    expect(() => dismissSkipSuggestion(skip(plan, THU, 'noTime', THU), THU)).toThrow(
      InvalidRequestError,
    );
  });
});
