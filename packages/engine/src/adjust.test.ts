import { InvalidRequestError } from './errors.js';
import {
  applyRealign,
  easeOff,
  easedStrength,
  goAway,
  realignReach,
  rebuiltWeek,
  toEasy,
  withoutPaceTargets,
} from './adjust.js';
import type { EaseWindow, Trip } from './adjust.js';
import { checkPlan } from './checks.js';
import { addDays } from './dates.js';
import { strengthChecklist } from './checklist.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { getTemplate } from './library.js';
import { easeBackIn } from './missed.js';
import { moveSession, recalibrate } from './operations.js';
import { buildRunSession } from './steps.js';
import { MIN_EASY_RUN_S, RETURN_RAMP, TRIP_MAX_DAYS } from './tables.js';
import type {
  IsoDate,
  Plan,
  PlanRequest,
  Reason,
  RunSession,
  Session,
  StrengthSession,
  TuneUpSession,
  Week,
} from './types.js';

const plan = generatePlan(benchmarkRequest());
const reason: Reason = { code: 'EASING', params: { week: 3 } };

const tuneUp: TuneUpSession = {
  kind: 'tuneUp',
  id: '2026-12-26-tuneUp-1',
  date: '2026-12-26',
  name: 'Parkrun',
  distanceM: 5000,
  targetTimeS: 1500,
  goal: false,
  effort: 5,
  why: [],
};
const tunedPlan: Plan = {
  ...plan,
  weeks: plan.weeks.map((w) =>
    w.sessions.some((s) => s.date === tuneUp.date)
      ? rebuiltWeek(w, [...w.sessions.filter((s) => s.date !== tuneUp.date), tuneUp], 'tuneUp')
      : w,
  ),
};

const runs = plan.weeks.flatMap((w) => w.sessions.filter((s): s is RunSession => s.kind === 'run'));
const find = (id: string): RunSession => {
  const s = runs.find((r) => r.templateId === id);
  if (!s) throw new Error(`fixture plan has no ${id}`);
  return s;
};

describe('toEasy', () => {
  it('turns intervals into an easy run of the given length', () => {
    const hard = runs.find((r) => r.quality && !r.templateId.startsWith('long'));
    if (!hard) throw new Error('no hard run');
    const easy = toEasy(plan, hard, 2400, reason);
    expect(easy.templateId).toBe('easy');
    expect(easy.quality).toBe(false);
    expect(Math.abs(easy.estimatedDurationS - 2400)).toBeLessThan(150);
    expect(easy.why).toContainEqual(reason);
    expect(easy.id).toBe(hard.id);
  });

  it('makes a long run a plain easy run when asked', () => {
    const long = find('long-progressive');
    expect(toEasy(plan, long, 2400, reason).templateId).toBe('long-easy');
    expect(toEasy(plan, long, 2400, reason, { plain: true }).templateId).toBe('easy');
  });

  it('keeps a tune-up reason on the run it rebuilds, but not the tune-up itself', () => {
    const after: Reason = { code: 'TUNE_UP_AFTER', params: { week: 3 } };
    const onTuneUp: Reason = { code: 'TUNE_UP', params: { week: 3 } };
    const hard = runs.find((r) => r.quality && !r.templateId.startsWith('long')) as RunSession;
    const out = toEasy(plan, { ...hard, why: [after, onTuneUp] }, 2400, reason);
    expect(out.why).toContainEqual(after);
    expect(out.why).not.toContainEqual(onTuneUp);
  });

  it('turns a long run with a fast finish into long-easy', () => {
    const long = runs.find((r) => r.templateId.startsWith('long') && r.templateId !== 'long-easy');
    if (!long) throw new Error('no varied long run');
    expect(toEasy(plan, long, 4000, reason).templateId).toBe('long-easy');
  });

  it('never goes below the easy minimum', () => {
    const easy = toEasy(plan, find('easy'), 60, reason);
    expect(easy.estimatedDurationS).toBeGreaterThanOrEqual(
      MIN_EASY_RUN_S[plan.request.runner.level] - 150,
    );
  });

  it('keeps distances consistent on a distance-planned plan', () => {
    const easy = toEasy(plan, find('easy'), 2400, reason);
    expect(easy.estimatedDistanceM).toBeGreaterThan(0);
  });

  it('keeps earlier adjustment reasons and does not repeat one', () => {
    const easing: Reason = { code: 'EASING', params: { week: 3 } };
    const back: Reason = { code: 'RETURN', params: { week: 3 } };
    const codes = (s: RunSession) => s.why.map((r) => r.code);
    const once = toEasy(plan, find('easy'), 2400, easing);
    const twice = toEasy(plan, once, 2400, back);
    expect(codes(twice)).toEqual(['SESSION_PURPOSE', 'EASING', 'RETURN']);
    expect(codes(toEasy(plan, twice, 2400, easing))).toEqual(codes(twice));
  });

  it('turns a recovery-plan run into a recovery run', () => {
    const { runner, fitness, style, strength } = benchmarkRequest();
    const recovery = generatePlan({
      runner,
      fitness,
      style,
      strength,
      kind: 'recovery',
      startDate: '2027-01-25',
      recoveringFrom: { distance: 'marathon', date: '2027-01-24' },
    });
    const run = recovery.weeks.flatMap((w) => w.sessions).find((s) => s.kind === 'run');
    if (run?.kind !== 'run') throw new Error('no recovery run');
    expect(toEasy(recovery, run, 1800, reason).templateId).toBe('recovery-run');
  });

  it('throws for a session that is not in the plan', () => {
    const ghost = { ...find('easy'), id: '2020-01-01-run-1' };
    expect(() => toEasy(plan, ghost, 2400, reason)).toThrow(InvalidRequestError);
  });

  it('keeps the id of a second-slot run', () => {
    const easy = find('easy');
    const slot2 = { ...easy, id: easy.id.replace(/-1$/, '-2') };
    const weeks = plan.weeks.map((w) =>
      w.sessions.includes(easy)
        ? { ...w, sessions: w.sessions.map((s) => (s === easy ? slot2 : s)) }
        : w,
    );
    expect(toEasy({ ...plan, weeks }, slot2, 2400, reason).id).toBe(slot2.id);
  });

  it('keeps movedFrom', () => {
    const moved = { ...find('easy'), movedFrom: '2026-11-20' as const };
    expect(toEasy(plan, moved, 2400, reason).movedFrom).toBe('2026-11-20');
  });
});

describe('withoutPaceTargets', () => {
  it('keeps effort and removes paces', () => {
    const hard = runs.find((r) => r.quality);
    if (!hard) throw new Error('no hard run');
    expect(JSON.stringify(hard)).toContain('"pace"');
    const out = withoutPaceTargets(hard);
    expect(JSON.stringify(out)).not.toMatch(/"pace(Ceiling)?"/);
    expect(out.effort).toBe(hard.effort);
    expect(out.blocks[0]?.steps[0]?.target.effort).toBe(hard.blocks[0]?.steps[0]?.target.effort);
  });
});

describe('easedStrength', () => {
  const strength = (type: StrengthSession['type'], intensity: StrengthSession['intensity']) =>
    ({
      kind: 'strength',
      id: '2026-12-09-strength-1',
      date: '2026-12-09',
      type,
      intensity,
      minutes: 60,
      slot: 'B',
      why: [],
      movedFrom: '2026-12-08',
    }) satisfies StrengthSession;

  it('turns heavy lower strength into light core and moderate upper into light upper', () => {
    const lower = easedStrength(strength('lower', 'heavy'), reason);
    expect([lower.type, lower.intensity]).toEqual(['core', 'light']);
    expect(lower.why).toEqual([reason]);
    expect(lower.movedFrom).toBe('2026-12-08');
    const upper = easedStrength(strength('upper', 'moderate'), reason);
    expect([upper.type, upper.intensity]).toEqual(['upper', 'light']);
  });

  it('shortens a lower session turned into core and keeps the length of an eased upper one', () => {
    const lower = easedStrength(strength('lower', 'heavy'), reason);
    expect([lower.minutes, lower.slot]).toEqual([20, 'B']);
    const upper = easedStrength(strength('upper', 'heavy'), reason);
    expect([upper.minutes, upper.slot]).toEqual([60, 'B']);
  });

  it('keeps earlier adjustment reasons and does not repeat one', () => {
    const back: Reason = { code: 'RETURN', params: { week: 3 } };
    const once = easedStrength(easedStrength(strength('upper', 'heavy'), back), reason);
    expect(once.why).toEqual([back, reason]);
    expect(easedStrength(once, reason).why).toEqual([back, reason]);
  });

  it.each([
    ['lower', 'heavy', 'core'],
    ['full', 'moderate', 'core'],
    ['core', 'moderate', 'core'],
    ['upper', 'heavy', 'upper'],
  ] as const)('eases %s %s to light %s', (type, intensity, want) => {
    const out = easedStrength(strength(type, intensity), reason);
    expect([out.type, out.intensity]).toEqual([want, 'light']);
  });
});

describe('rebuiltWeek', () => {
  const week = (adjustment?: Week['adjustment']): Week => {
    const w = plan.weeks[2] as Week;
    return adjustment ? { ...w, adjustment } : w;
  };

  it('sorts sessions by date, run before strength', () => {
    const w = plan.weeks.find((x) => x.sessions.some((s) => s.kind === 'strength')) as Week;
    const out = rebuiltWeek(w, [...w.sessions].reverse(), undefined);
    expect(out.sessions.map((s) => s.id)).toEqual(w.sessions.map((s) => s.id));
  });

  it('puts a run before strength on the same date', () => {
    const w = plan.weeks.find((x) =>
      x.sessions.some(
        (s) =>
          s.kind === 'strength' && x.sessions.some((r) => r.kind === 'run' && r.date === s.date),
      ),
    ) as Week;
    const strength = w.sessions.find(
      (s) => s.kind === 'strength' && w.sessions.some((r) => r.kind === 'run' && r.date === s.date),
    ) as Session;
    const run = w.sessions.find((r) => r.kind === 'run' && r.date === strength.date) as Session;
    const out = rebuiltWeek(w, [strength, run], undefined);
    expect(out.sessions.map((s) => s.kind)).toEqual(['run', 'strength']);
  });

  it('subtracts a removed run from the duration and distance totals', () => {
    const w = plan.weeks[2] as Week;
    const run = w.sessions.find((s): s is RunSession => s.kind === 'run') as RunSession;
    const out = rebuiltWeek(
      w,
      w.sessions.filter((s) => s !== run),
      undefined,
    );
    expect(w.plannedDistanceM).toBeDefined();
    expect(out.plannedDurationS).toBe(w.plannedDurationS - run.estimatedDurationS);
    expect(out.plannedDistanceM).toBe(
      (w.plannedDistanceM as number) - (run.estimatedDistanceM as number),
    );
  });

  it('keeps the stronger marker', () => {
    const w = week();
    expect(rebuiltWeek(week('return'), [...w.sessions], 'away').adjustment).toBe('away');
    expect(rebuiltWeek(week('away'), [...w.sessions], 'easing').adjustment).toBe('away');
    expect(rebuiltWeek(w, [...w.sessions], undefined).adjustment).toBeUndefined();
  });

  it('ranks a tune-up above return and below easing', () => {
    const w = week();
    expect(rebuiltWeek(week('return'), [...w.sessions], 'tuneUp').adjustment).toBe('tuneUp');
    expect(rebuiltWeek(week('tuneUp'), [...w.sessions], 'easing').adjustment).toBe('easing');
    expect(rebuiltWeek(week('tuneUp'), [...w.sessions], 'return').adjustment).toBe('tuneUp');
  });
});

describe('goAway', () => {
  // Benchmark plan: weeks start on Monday 2026-11-23; week 4 (12-14) is a cutback, week 9
  // (2027-01-18) is the taper and race week
  const today = '2026-12-01';
  const sessionsOn = (p: Plan, date: IsoDate): Session[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const runOn = (p: Plan, date: IsoDate): RunSession => {
    const run = sessionsOn(p, date).find((s): s is RunSession => s.kind === 'run');
    if (!run) throw new Error(`no run on ${date}`);
    return run;
  };
  const weekAt = (p: Plan, index: number): Week => {
    const w = p.weeks.find((x) => x.index === index);
    if (!w) throw new Error(`no week ${index}`);
    return w;
  };
  const near = (actual: number, want: number) => expect(Math.abs(actual - want)).toBeLessThan(150);
  const away = (start: IsoDate, end: IsoDate, running: Trip['running'] = 'none') =>
    goAway(plan, { start, end, running }, today).proposed;

  it('refuses a trip with an unknown field as an invalid request', () => {
    const trip = { start: '2026-12-24', end: '2026-12-28', running: 'none', note: 'x' };
    expect(() => goAway(plan, trip as never, today)).toThrow(
      expect.objectContaining({ name: 'InvalidRequestError', field: 'trip.note' }),
    );
  });

  it('records the trip, and a second trip appends', () => {
    const first: Trip = { start: '2026-12-22', end: '2026-12-24', running: 'none' };
    const second: Trip = { start: '2027-01-05', end: '2027-01-06', running: 'easy' };
    const once = goAway(plan, first, today).proposed;
    expect(once.adjustments).toEqual([{ kind: 'away', trip: first }]);
    expect(goAway(once, second, today).proposed.adjustments).toEqual([
      { kind: 'away', trip: first },
      { kind: 'away', trip: second },
    ]);
  });

  it('refuses a trip that includes a tune-up race', () => {
    expect(() =>
      goAway(tunedPlan, { start: '2026-12-24', end: '2026-12-28', running: 'none' }, today),
    ).toThrow(
      expect.objectContaining({ field: 'trip', message: 'must not include a tune-up race' }),
    );
  });

  it('a break removes every run and strength session in the trip and marks those weeks away', () => {
    const { proposed, diff, warnings } = goAway(
      plan,
      { start: '2026-12-22', end: '2026-12-24', running: 'none' },
      today,
    );
    for (const date of ['2026-12-22', '2026-12-23', '2026-12-24']) {
      expect(sessionsOn(proposed, date)).toEqual([]);
    }
    expect(runOn(proposed, '2026-12-21')).toEqual(runOn(plan, '2026-12-21'));
    expect(runOn(proposed, '2026-12-26')).toEqual(runOn(plan, '2026-12-26'));
    expect(weekAt(proposed, 5).adjustment).toBe('away');
    expect(weekAt(proposed, 6).adjustment).toBeUndefined();
    expect(diff.days.map((d) => d.date)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24']);
    expect(warnings).toEqual([]);
  });

  it('easy running caps runs at 45 minutes, cuts the long run to two thirds, and removes strength', () => {
    const proposed = away('2026-12-21', '2026-12-27', 'easy');
    const why: Reason = { code: 'AWAY_EASY', params: { week: 5 } };
    const long = runOn(proposed, '2026-12-21');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, (2 / 3) * runOn(plan, '2026-12-21').estimatedDurationS);
    for (const date of ['2026-12-22', '2026-12-24', '2026-12-26']) {
      const run = runOn(proposed, date);
      expect(run.templateId).toBe('easy');
      expect(run.estimatedDurationS).toBeLessThanOrEqual(2700 + 150);
      expect(run.why).toContainEqual(why);
    }
    expect(runOn(proposed, '2026-12-24').quality).toBe(false);
    expect(weekAt(proposed, 5).sessions.filter((s) => s.kind === 'strength')).toEqual([]);
    expect(weekAt(proposed, 5).adjustment).toBe('away');
  });

  it('a trip over rest days only leaves the week unmarked and unchanged', () => {
    // Friday 12-25 is a rest day in week 5
    expect(weekAt(away('2026-12-25', '2026-12-25'), 5)).toEqual(weekAt(plan, 5));
  });

  it('a 4-day break changes nothing after the trip', () => {
    const proposed = away('2026-12-21', '2026-12-24');
    const after = (p: Plan) =>
      p.weeks.flatMap((w) => w.sessions).filter((s) => s.date > '2026-12-24');
    expect(after(proposed)).toEqual(after(plan));
    expect(weekAt(proposed, 6).adjustment).toBeUndefined();
  });

  it('a 7-day break cuts the next 7 days to 80%, eases hard sessions on the first two days, and keeps later hard sessions', () => {
    // Fri 12-18 to Thu 12-24; the ramp runs Fri 12-25 to Thu 12-31
    const proposed = away('2026-12-18', '2026-12-24');
    const back = (week: number): Reason => ({ code: 'RETURN', params: { week } });
    const tempo = runOn(proposed, '2026-12-26');
    expect(tempo.templateId).toBe('easy');
    near(tempo.estimatedDurationS, 0.8 * runOn(plan, '2026-12-26').estimatedDurationS);
    expect(tempo.why).toContainEqual(back(5));
    const long = runOn(proposed, '2026-12-28');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, 0.8 * runOn(plan, '2026-12-28').estimatedDurationS);
    expect(long.why).toContainEqual(back(6));
    near(
      runOn(proposed, '2026-12-29').estimatedDurationS,
      0.8 * runOn(plan, '2026-12-29').estimatedDurationS,
    );
    expect(sessionsOn(proposed, '2026-12-31')).toEqual(sessionsOn(plan, '2026-12-31'));
    expect(sessionsOn(proposed, '2027-01-02')).toEqual(sessionsOn(plan, '2027-01-02'));
    expect([4, 5, 6].map((i) => weekAt(proposed, i).adjustment)).toEqual([
      'away',
      'away',
      'return',
    ]);
    expect(weekAt(proposed, 7).adjustment).toBeUndefined();
  });

  it('a 14-day break makes the next 7 days easy at 70% and the 7 after that 85%', () => {
    const proposed = away('2026-12-14', '2026-12-27');
    const intervals = runOn(proposed, '2026-12-31');
    expect([intervals.templateId, intervals.quality]).toEqual(['easy', false]);
    near(intervals.estimatedDurationS, 0.7 * runOn(plan, '2026-12-31').estimatedDurationS);
    near(
      runOn(proposed, '2026-12-28').estimatedDurationS,
      0.7 * runOn(plan, '2026-12-28').estimatedDurationS,
    );
    const long = runOn(proposed, '2027-01-04');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, 0.85 * runOn(plan, '2027-01-04').estimatedDurationS);
    near(
      runOn(proposed, '2027-01-05').estimatedDurationS,
      0.85 * runOn(plan, '2027-01-05').estimatedDurationS,
    );
    expect(runOn(proposed, '2027-01-07')).toEqual(runOn(plan, '2027-01-07'));
    expect(runOn(proposed, '2027-01-09')).toEqual(runOn(plan, '2027-01-09'));
    expect([6, 7].map((i) => weekAt(proposed, i).adjustment)).toEqual(['return', 'return']);
    expect(weekAt(proposed, 8)).toEqual(weekAt(plan, 8));
  });

  it('an easy-running trip of 12 days counts as 6 days off', () => {
    // Mon 12-14 to Fri 12-25: 80% band, so the tempo on Sat 12-26 eases and Thu 12-31 stays
    const proposed = away('2026-12-14', '2026-12-25', 'easy');
    const tempo = runOn(proposed, '2026-12-26');
    expect(tempo.templateId).toBe('easy');
    near(tempo.estimatedDurationS, 0.8 * runOn(plan, '2026-12-26').estimatedDurationS);
    near(
      runOn(proposed, '2026-12-28').estimatedDurationS,
      0.8 * runOn(plan, '2026-12-28').estimatedDurationS,
    );
    expect(runOn(proposed, '2026-12-31')).toEqual(runOn(plan, '2026-12-31'));
    expect(weekAt(proposed, 7).adjustment).toBeUndefined();
  });

  it('a trip ending on Sunday ramps the following week', () => {
    const proposed = away('2026-12-21', '2026-12-27');
    expect(weekAt(proposed, 5).adjustment).toBe('away');
    expect(weekAt(proposed, 6).adjustment).toBe('return');
    near(
      runOn(proposed, '2026-12-28').estimatedDurationS,
      0.8 * runOn(plan, '2026-12-28').estimatedDurationS,
    );
    near(
      runOn(proposed, '2027-01-02').estimatedDurationS,
      0.8 * runOn(plan, '2027-01-02').estimatedDurationS,
    );
  });

  it('ramp days skip taper weeks and race week', () => {
    const proposed = away('2027-01-04', '2027-01-17');
    expect(weekAt(proposed, 9)).toEqual(weekAt(plan, 9));
  });

  it('on ramp days where the run was eased, lower strength becomes light core', () => {
    // Wed 12-16 to Tue 12-22: Thu 12-24 is the second day back, so its hard run eases
    const proposed = away('2026-12-16', '2026-12-22');
    const strength = sessionsOn(proposed, '2026-12-24').find(
      (s): s is StrengthSession => s.kind === 'strength',
    );
    expect([strength?.type, strength?.intensity]).toEqual(['core', 'light']);
    expect(strength?.why).toEqual([{ code: 'RETURN', params: { week: 5 } }]);
    // Wed 12-23, the first day back, has strength but no run, so its strength stays
    expect(sessionsOn(proposed, '2026-12-23')).toEqual(sessionsOn(plan, '2026-12-23'));
  });

  it('a run/walk plan: a break removes sessions; easy running and the ramp leave run/walk sessions untouched', () => {
    const runWalk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    const trip = (running: Trip['running']): Trip => ({
      start: '2026-12-21',
      end: '2027-01-03',
      running,
    });
    const tripWeeks = (p: Plan) => p.weeks.filter((w) => w.index === 2 || w.index === 3);
    const broken = goAway(runWalk, trip('none'), today).proposed;
    expect(tripWeeks(broken).flatMap((w) => w.sessions)).toEqual([]);
    expect(weekAt(broken, 4)).toEqual(weekAt(runWalk, 4));
    const easy = goAway(runWalk, trip('easy'), today).proposed;
    expect(tripWeeks(easy).map((w) => w.sessions)).toEqual(
      tripWeeks(runWalk).map((w) => w.sessions),
    );
    // Nothing changed, so nothing is marked
    expect(tripWeeks(easy).map((w) => w.adjustment)).toEqual([undefined, undefined]);
  });

  it("a trip past the plan's end is clipped", () => {
    // The open-ended base plan's last day is Sunday 2027-03-07
    const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
    const { proposed } = goAway(
      base,
      { start: '2027-03-01', end: '2027-03-12', running: 'none' },
      today,
    );
    expect(weekAt(proposed, 12).sessions).toEqual([]);
    expect(weekAt(proposed, 12).adjustment).toBe('away');
    expect(proposed.weeks).toHaveLength(base.weeks.length);
  });

  it('a 7-day break mid-build on the benchmark plan passes checkPlan', () => {
    const proposed = away('2026-12-21', '2026-12-27');
    expect(() => checkPlan(proposed)).not.toThrow();
    // Week 7 compares against week 3, the last unadjusted loaded week
    expect(weekAt(proposed, 7).adjustment).toBeUndefined();
    expect(weekAt(proposed, 7)).toEqual(weekAt(plan, 7));
  });

  it('a break over every week before the taper of a short plan passes checkPlan', () => {
    const short = generatePlan({
      ...benchmarkRequest(),
      race: { date: '2026-12-20', distance: '5k', elevation: 'flat' },
    } as PlanRequest);
    const { proposed } = goAway(
      short,
      { start: '2026-11-23', end: '2026-12-13', running: 'none' },
      '2026-11-23',
    );
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(weekAt(proposed, 4)).toEqual(weekAt(short, 4));
  });

  // Every trip either gives a proposal or is refused as a bad request, never an engine fault
  const outcome = (run: () => unknown): string => {
    try {
      run();
      return 'ok';
    } catch (e) {
      if (e instanceof InvalidRequestError) return 'invalid';
      return e instanceof Error ? e.message : String(e);
    }
  };

  it.each(['benchmark', 'marathon315'])(
    'every trip start and length on the %s plan gives a proposal or a request error',
    (name) => {
      const p = generatePlan(RUNNERS[name] as PlanRequest);
      const first = (p.weeks[0] as Week).startDate;
      const last = addDays((p.weeks.at(-1) as Week).startDate, 6);
      const faults: string[] = [];
      for (let start = first; start <= last; start = addDays(start, 1)) {
        for (const days of [1, 4, 5, 9, 10, 14, 20, 28]) {
          for (const running of ['none', 'easy'] as const) {
            const trip = { start, end: addDays(start, days - 1), running };
            const result = outcome(() => goAway(p, trip, first));
            if (result !== 'ok' && result !== 'invalid') {
              faults.push(`${start} ${days} ${running}: ${result}`);
            }
          }
        }
      }
      expect(faults).toEqual([]);
    },
    // Several hundred full plan checks; slower CI runners exceed the 5 s default
    30_000,
  );

  it('a break just before the taper passes checkPlan', () => {
    const proposed = away('2026-12-12', '2026-12-21');
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('a second trip on a plan with a trip passes checkPlan', () => {
    const once = away('2026-12-12', '2026-12-21');
    const { proposed } = goAway(
      once,
      { start: '2026-12-28', end: '2027-01-03', running: 'easy' },
      today,
    );
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('recalibrating after a trip passes checkPlan', () => {
    const beginner = generatePlan(RUNNERS.beginner5k as PlanRequest);
    const { proposed: tripped } = goAway(
      beginner,
      { start: '2027-01-31', end: '2027-02-04', running: 'none' },
      '2026-12-14',
    );
    const { proposed } = recalibrate(
      tripped,
      { distanceM: 5000, timeS: 1500, date: '2026-12-14' },
      '2027-02-08',
    );
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('has a return ramp band for every trip length', () => {
    expect(RETURN_RAMP.at(-1)?.maxDaysOff).toBeGreaterThanOrEqual(TRIP_MAX_DAYS);
  });

  describe('rejects', () => {
    const field = (trip: unknown, at: IsoDate = today): string => {
      try {
        goAway(plan, trip as Trip, at);
      } catch (e) {
        if (e instanceof InvalidRequestError) return e.field;
        throw e;
      }
      throw new Error('did not throw');
    };
    const trip = (start: string, end: string): unknown => ({ start, end, running: 'none' });

    it.each([
      ['a malformed start', trip('2026-12-32', '2026-12-24'), 'trip.start'],
      ['a malformed end', trip('2026-12-21', 'soon'), 'trip.end'],
      ['a start after the end', trip('2026-12-24', '2026-12-21'), 'trip'],
      ['a start before today', trip('2026-11-30', '2026-12-02'), 'trip.start'],
      ['29 days', trip('2026-12-01', '2026-12-29'), 'trip.end'],
      ['race day', trip('2027-01-20', '2027-01-25'), 'trip'],
      ['a start after the plan', trip('2027-01-25', '2027-01-27'), 'trip.start'],
      [
        'an unknown running choice',
        { ...(trip('2026-12-21', '2026-12-22') as Trip), running: 'some' },
        'trip.running',
      ],
      ['a trip that is not an object', null, 'trip'],
    ])('%s', (_, input, want) => {
      expect(field(input)).toBe(want);
    });

    it('a start before the plan', () => {
      expect(field(trip('2026-11-20', '2026-11-24'), '2026-11-01')).toBe('trip.start');
    });

    it('a malformed today', () => {
      expect(field(trip('2026-12-21', '2026-12-22'), 'today' as IsoDate)).toBe('today');
    });
  });
});

describe('easeOff', () => {
  // Benchmark plan: week 5 runs Mon 2026-12-21 (long) to Sat 12-26; the race is Sun 2027-01-24
  const today = '2026-12-01';
  const sessionsOn = (p: Plan, date: IsoDate): Session[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const runOn = (p: Plan, date: IsoDate): RunSession => {
    const run = sessionsOn(p, date).find((s): s is RunSession => s.kind === 'run');
    if (!run) throw new Error(`no run on ${date}`);
    return run;
  };
  const weekAt = (p: Plan, index: number): Week => {
    const w = p.weeks.find((x) => x.index === index);
    if (!w) throw new Error(`no week ${index}`);
    return w;
  };
  const near = (actual: number, want: number) => expect(Math.abs(actual - want)).toBeLessThan(150);
  const ease = (start: IsoDate, days: number, from: Plan = plan) =>
    easeOff(from, { start, days }, today).proposed;
  const paceless = (s: RunSession): boolean =>
    [s.warmup, s.cooldown, ...s.blocks.flatMap((b) => b.steps)].every(
      (st) =>
        st === undefined || (st.target.pace === undefined && st.target.paceCeiling === undefined),
    );
  const week5: Reason = { code: 'EASING', params: { week: 5 } };

  it('gives two cores of an eased week different slots and different exercise lists', () => {
    const base = benchmarkRequest();
    const three = generatePlan({
      ...base,
      strength: {
        ...base.strength,
        sessionsPerWeek: 3,
        availableDays: ['mon', 'wed', 'thu', 'sat'],
      },
    });
    const source = three.weeks.find((w) => {
      if (w.startDate < today) return false;
      const types = w.sessions.flatMap((s) => (s.kind === 'strength' ? [s.type] : []));
      return types.includes('lower') && types.includes('core');
    }) as Week;
    const proposed = ease(source.startDate, 7, three);
    const eased = weekAt(proposed, source.index);
    const cores = eased.sessions.filter(
      (s): s is StrengthSession => s.kind === 'strength' && s.type === 'core',
    );
    expect(cores.map((s) => s.slot)).toEqual(['A', 'B']);
    const [first, second] = cores.map((s) => strengthChecklist(proposed, s.id)[0]?.exerciseId);
    expect(first).not.toBe(second);
  });

  it('refuses a window with an unknown field as an invalid request', () => {
    const window = { start: '2026-12-21', days: 3, note: 'x' };
    expect(() => easeOff(plan, window as never, today)).toThrow(
      expect.objectContaining({ name: 'InvalidRequestError', field: 'window.note' }),
    );
  });

  it('records the window', () => {
    const window: EaseWindow = { start: '2026-12-21', days: 3 };
    expect(easeOff(plan, window, today).proposed.adjustments).toEqual([{ kind: 'easing', window }]);
  });

  it('leaves a tune-up race inside the window untouched', () => {
    const { proposed } = easeOff(tunedPlan, { start: '2026-12-21', days: 7 }, today);
    expect(sessionsOn(proposed, tuneUp.date).find((s) => s.kind === 'tuneUp')).toEqual(tuneUp);
  });

  it('hard sessions become easy at 80% and the long run long-easy at 75%', () => {
    const proposed = ease('2026-12-21', 7);
    const long = runOn(proposed, '2026-12-21');
    expect(long.templateId).toBe('long-easy');
    near(long.estimatedDurationS, 0.75 * runOn(plan, '2026-12-21').estimatedDurationS);
    for (const date of ['2026-12-24', '2026-12-26']) {
      const run = runOn(proposed, date);
      expect(run.templateId).toBe('easy');
      expect(run.quality).toBe(false);
      near(run.estimatedDurationS, 0.8 * runOn(plan, date).estimatedDurationS);
    }
  });

  it('every run in the window loses its pace targets and keeps effort', () => {
    const proposed = ease('2026-12-21', 7);
    for (const date of ['2026-12-21', '2026-12-22', '2026-12-24', '2026-12-26']) {
      const run = runOn(proposed, date);
      expect(paceless(run)).toBe(true);
      expect(run.why).toContainEqual(week5);
    }
    const before = runOn(plan, '2026-12-22');
    const after = runOn(proposed, '2026-12-22');
    expect(after.blocks.map((b) => b.steps.map((st) => st.target.effort))).toEqual(
      before.blocks.map((b) => b.steps.map((st) => st.target.effort)),
    );
    expect(after.estimatedDurationS).toBe(before.estimatedDurationS);
    expect(after.why.filter((r) => r.code === 'EASING')).toHaveLength(1);
  });

  it('easy runs with strides become plain easy runs', () => {
    const date = '2026-12-22';
    const original = runOn(plan, date);
    const strides = buildRunSession({
      template: getTemplate('easy-strides'),
      date,
      slot: Number(original.id.slice(original.id.lastIndexOf('-') + 1)),
      targetS: original.estimatedDurationS,
      progress: 0,
      isCutback: false,
      profile: plan.profile,
      why: [],
      unit: 'km',
    });
    const withStrides: Plan = {
      ...plan,
      weeks: plan.weeks.map((w) =>
        w.index === 5
          ? rebuiltWeek(
              w,
              w.sessions.map((s) => (s.id === original.id ? strides : s)),
              undefined,
            )
          : w,
      ),
    };
    expect(runOn(withStrides, date).templateId).toBe('easy-strides');
    const run = runOn(ease('2026-12-21', 7, withStrides), date);
    expect(run.templateId).toBe('easy');
    expect(paceless(run)).toBe(true);
    expect(run.why).toContainEqual(week5);
  });

  it('strength is eased', () => {
    const proposed = ease('2026-12-21', 7);
    const strength = sessionsOn(proposed, '2026-12-24').find(
      (s): s is StrengthSession => s.kind === 'strength',
    );
    expect([strength?.type, strength?.intensity]).toEqual(['core', 'light']);
    expect(strength?.why).toEqual([week5]);
    const upper = sessionsOn(proposed, '2026-12-23').find(
      (s): s is StrengthSession => s.kind === 'strength',
    );
    expect([upper?.type, upper?.intensity]).toEqual(['upper', 'light']);
  });

  it('days outside the window are untouched', () => {
    const proposed = ease('2026-12-22', 3);
    expect(sessionsOn(proposed, '2026-12-21')).toEqual(sessionsOn(plan, '2026-12-21'));
    expect(sessionsOn(proposed, '2026-12-26')).toEqual(sessionsOn(plan, '2026-12-26'));
  });

  it('race day in the window is left untouched', () => {
    const proposed = ease('2027-01-20', 5);
    expect(sessionsOn(proposed, '2027-01-24')).toEqual(sessionsOn(plan, '2027-01-24'));
    expect(paceless(runOn(proposed, '2027-01-21'))).toBe(true);
  });

  it('race day in the middle of a window is left unchanged and the plan passes checkPlan', () => {
    const proposed = ease('2027-01-23', 3);
    expect(sessionsOn(proposed, '2027-01-24')).toEqual(sessionsOn(plan, '2027-01-24'));
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('weeks holding window days are marked easing, but away weeks stay away', () => {
    const proposed = ease('2026-12-24', 7);
    expect([5, 6].map((i) => weekAt(proposed, i).adjustment)).toEqual(['easing', 'easing']);
    expect(weekAt(proposed, 4).adjustment).toBeUndefined();
    expect(weekAt(proposed, 7).adjustment).toBeUndefined();
    const awayPlan = goAway(
      plan,
      { start: '2026-12-21', end: '2026-12-27', running: 'easy' },
      today,
    ).proposed;
    expect(weekAt(ease('2026-12-24', 3, awayPlan), 5).adjustment).toBe('away');
  });

  it('easing over a return ramp compounds and never drops below the easy minimum', () => {
    // A 14-day break ending Sunday 12-20 ramps Mon 12-21 to Sun 12-27 at 70%
    const ramped = goAway(
      plan,
      { start: '2026-12-07', end: '2026-12-20', running: 'none' },
      today,
    ).proposed;
    const proposed = ease('2026-12-21', 7, ramped);
    const long = runOn(proposed, '2026-12-21');
    near(long.estimatedDurationS, 0.75 * runOn(ramped, '2026-12-21').estimatedDurationS);
    expect(long.why).toContainEqual({ code: 'RETURN', params: { week: 5 } });
    expect(long.why).toContainEqual(week5);
    const floor = MIN_EASY_RUN_S[plan.request.runner.level];
    for (const run of weekAt(proposed, 5).sessions.filter((s) => s.kind === 'run')) {
      expect(run.estimatedDurationS).toBeGreaterThanOrEqual(floor);
    }
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('a window over rest days only of a week leaves that week unmarked and unchanged', () => {
    // Sunday 12-27 is a rest day in week 5; Monday and Tuesday of week 6 hold runs
    const proposed = ease('2026-12-27', 3);
    expect(weekAt(proposed, 5)).toEqual(weekAt(plan, 5));
    expect(weekAt(proposed, 6).adjustment).toBe('easing');
  });

  it("a window running past the plan's end adds no weeks and marks the last week easing", () => {
    const base = generatePlan(RUNNERS.baseOpenEnded as PlanRequest);
    const { proposed } = easeOff(base, { start: '2027-03-05', days: 14 }, today);
    expect(proposed.weeks).toHaveLength(base.weeks.length);
    expect(weekAt(proposed, 12).adjustment).toBe('easing');
  });

  it('passes checkPlan and reports no new warnings on the benchmark plan', () => {
    const { proposed, warnings } = easeOff(plan, { start: '2026-12-21', days: 7 }, today);
    expect(() => checkPlan(proposed)).not.toThrow();
    expect(warnings).toEqual([]);
  });

  describe('rejects', () => {
    const field = (window: unknown, at: IsoDate = today): string => {
      try {
        easeOff(plan, window as EaseWindow, at);
      } catch (e) {
        if (e instanceof InvalidRequestError) return e.field;
        throw e;
      }
      throw new Error('did not throw');
    };

    it.each([
      ['2 days', { start: '2026-12-21', days: 2 }, 'window.days'],
      ['15 days', { start: '2026-12-21', days: 15 }, 'window.days'],
      ['3.5 days', { start: '2026-12-21', days: 3.5 }, 'window.days'],
      ['a malformed start', { start: '2026-12-32', days: 3 }, 'window.start'],
      ['a start before today', { start: '2026-11-30', days: 3 }, 'window.start'],
      ['a start after the plan', { start: '2027-01-25', days: 3 }, 'window.start'],
      ['a window that is not an object', null, 'window'],
    ])('%s', (_, input, want) => {
      expect(field(input)).toBe(want);
    });

    it('a start before the plan', () => {
      expect(field({ start: '2026-11-20', days: 3 }, '2026-11-01')).toBe('window.start');
    });
  });
});

describe('applyRealign', () => {
  // Benchmark plan: week 7 starts Mon 2027-01-04, week 8 (01-11) is a cutback, week 9 (01-18) is
  // the taper and race week
  const sessionsOn = (p: Plan, date: IsoDate): Session[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.date === date);
  const runOn = (p: Plan, date: IsoDate): RunSession => {
    const run = sessionsOn(p, date).find((s): s is RunSession => s.kind === 'run');
    if (!run) throw new Error(`no run on ${date}`);
    return run;
  };
  const weekAt = (p: Plan, index: number): Week => {
    const w = p.weeks.find((x) => x.index === index);
    if (!w) throw new Error(`no week ${index}`);
    return w;
  };
  const before = (p: Plan, from: IsoDate): Session[] =>
    p.weeks.flatMap((w) => w.sessions).filter((s) => s.date < from);
  const scaled = (p: Plan, date: IsoDate, factor: number) =>
    expect(
      Math.abs(runOn(p, date).estimatedDurationS - factor * runOn(plan, date).estimatedDurationS),
    ).toBeLessThan(150);

  it('after 10 days off, eases every run of the first 7 days to 70% and keeps hard runs at 85% after', () => {
    // From Wed 01-06: days 1-7 run to Tue 01-12, days 8-14 to Tue 01-19
    const from = '2027-01-06';
    const proposed = applyRealign(plan, { from, daysOff: 10 });
    expect(before(proposed, from)).toEqual(before(plan, from));
    for (const date of ['2027-01-07', '2027-01-09', '2027-01-11', '2027-01-12']) {
      expect(runOn(proposed, date).quality).toBe(false);
      expect(runOn(proposed, date).why).toContainEqual({
        code: 'RETURN',
        params: { week: date < '2027-01-11' ? 7 : 8 },
      });
      scaled(proposed, date, 0.7);
    }
    expect(runOn(proposed, '2027-01-14')).toEqual(runOn(plan, '2027-01-14'));
    scaled(proposed, '2027-01-16', 0.85);
    expect(weekAt(proposed, 7).adjustment).toBe('return');
    expect(weekAt(proposed, 8).adjustment).toBe('return');
    expect(weekAt(proposed, 9)).toEqual(weekAt(plan, 9));
    const strength = sessionsOn(proposed, '2027-01-07').find(
      (s): s is StrengthSession => s.kind === 'strength',
    );
    expect([strength?.type, strength?.intensity]).toEqual(['core', 'light']);
    expect(() => checkPlan(proposed)).not.toThrow();
  });

  it('after 6 days off, scales one week to 80% and eases hard runs on the first two days only', () => {
    // From Fri 12-25: the tempo on Sat 12-26 is day 2, the intervals on Thu 12-31 day 7
    const from = '2026-12-25';
    const proposed = applyRealign(plan, { from, daysOff: 6 });
    expect(before(proposed, from)).toEqual(before(plan, from));
    expect(runOn(proposed, '2026-12-26').templateId).toBe('easy');
    for (const date of ['2026-12-26', '2026-12-28', '2026-12-29']) scaled(proposed, date, 0.8);
    expect(runOn(proposed, '2026-12-31')).toEqual(runOn(plan, '2026-12-31'));
    expect(sessionsOn(proposed, '2027-01-02')).toEqual(sessionsOn(plan, '2027-01-02'));
    expect([5, 6].map((i) => weekAt(proposed, i).adjustment)).toEqual(['return', 'return']);
    expect(weekAt(proposed, 7)).toEqual(weekAt(plan, 7));
  });

  it('changes only the days `within` accepts', () => {
    const proposed = applyRealign(
      plan,
      { from: '2027-01-06', daysOff: 10 },
      (d) => d >= '2027-01-11',
    );
    expect(weekAt(proposed, 7)).toEqual(weekAt(plan, 7));
    expect(weekAt(proposed, 8).adjustment).toBe('return');
  });

  it('reaches to the last ramp day', () => {
    expect(realignReach(plan, { from: '2027-01-06', daysOff: 10 })).toBe('2027-01-19');
    expect(realignReach(plan, { from: '2026-12-25', daysOff: 6 })).toBe('2026-12-31');
  });
});

describe('a session that crossed a week', () => {
  const today = '2026-12-01';
  const moved = (from: IsoDate, kind: Session['kind'], to: IsoDate): Plan => {
    const session = plan.weeks
      .flatMap((w) => w.sessions)
      .find((s) => s.date === from && s.kind === kind);
    if (!session) throw new Error(`no ${kind} on ${from}`);
    return moveSession(plan, session.id, to).proposed;
  };
  const marks = (p: Plan) =>
    Object.fromEntries(p.weeks.flatMap((w) => (w.adjustment ? [[w.index, w.adjustment]] : [])));
  const week = (p: Plan, index: number): Week => p.weeks.find((w) => w.index === index) as Week;
  // Week 3's long run on the Sunday of week 2
  const longOnSunday = moved('2026-12-07', 'run', '2026-12-06');

  it.each(['none', 'easy'] as const)(
    'a trip that removes or eases a moved run marks both weeks (running: %s)',
    (running) => {
      const trip: Trip = { start: '2026-12-06', end: '2026-12-06', running };
      const { proposed } = goAway(longOnSunday, trip, today);
      expect(marks(proposed)).toEqual({ 2: 'away', 3: 'away' });
      expect(week(proposed, 3)).toEqual({ ...week(longOnSunday, 3), adjustment: 'away' });
    },
  );

  it('a trip in the week after marks the week the run was planned in', () => {
    const later = moved('2026-12-05', 'run', '2026-12-11');
    const trip: Trip = { start: '2026-12-11', end: '2026-12-11', running: 'none' };
    expect(marks(goAway(later, trip, today).proposed)).toEqual({ 2: 'away', 3: 'away' });
  });

  it('a trip that leaves the moved run alone marks only its own weeks', () => {
    const trip: Trip = { start: '2026-12-03', end: '2026-12-04', running: 'none' };
    expect(marks(goAway(longOnSunday, trip, today).proposed)).toEqual({ 2: 'away' });
  });

  it('a trip that leaves a moved strength session alone marks only its own weeks', () => {
    const strength = moved('2026-12-09', 'strength', '2026-12-06');
    const trip: Trip = { start: '2026-12-03', end: '2026-12-04', running: 'none' };
    expect(marks(goAway(strength, trip, today).proposed)).toEqual({ 2: 'away' });
  });

  it('the return after a trip marks the planned week as a return, not as away', () => {
    const trip: Trip = { start: '2026-11-30', end: '2026-12-04', running: 'none' };
    const { proposed } = goAway(longOnSunday, trip, '2026-11-30');
    expect(marks(proposed)).toEqual({ 2: 'away', 3: 'return' });
  });

  it('an easing that eases a moved run marks both weeks', () => {
    const { proposed } = easeOff(longOnSunday, { start: '2026-12-04', days: 3 }, today);
    expect(marks(proposed)).toEqual({ 2: 'easing', 3: 'easing' });
  });

  it('easing back in marks both weeks of a moved run', () => {
    const later = moved('2026-12-05', 'run', '2026-12-11');
    const { proposed } = easeBackIn(later, '2026-12-10');
    expect(marks(proposed)).toMatchObject({ 2: 'return', 3: 'return' });
  });

  it('keeps a stronger mark of the planned week', () => {
    const trip: Trip = { start: '2026-12-10', end: '2026-12-10', running: 'none' };
    const away = goAway(longOnSunday, trip, today).proposed;
    expect(marks(away)).toEqual({ 3: 'away' });
    const { proposed } = easeOff(away, { start: '2026-12-04', days: 3 }, today);
    expect(marks(proposed)).toEqual({ 2: 'easing', 3: 'away' });
  });
});
