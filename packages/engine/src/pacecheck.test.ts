import { describe, expect, it } from 'vitest';
import { atAltitude, clearHotDay, hotDay } from './conditions.js';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, logSession, pacedReps } from './log.js';
import { recalibrate } from './operations.js';
import { dismissPaceSuggestion, judgeSession, paceCheck } from './pacecheck.js';
import type { IsoDate, Plan, PlanRequest, RunSession, SessionLog } from './types.js';
import { undoPlan } from './undo.js';
import { predictRaceTimeS, vdotFromResult } from './vdot.js';

const band = { minKph: 12.6, maxKph: 13.2 };
const reps = (...kph: number[]) => kph.map((k) => ({ kph: k, band }));

describe('judgeSession', () => {
  it('a rep 0.05 above the band is in band, 0.1 above is fast', () => {
    expect(judgeSession(reps(13.2), 6, 'quality', 'treadmill')).toBe('onTarget');
    expect(judgeSession(reps(13.3, 13.3), 6, 'quality', 'treadmill')).toBe('runningFast');
  });

  it('allows for rounding to 0.1 mph only when the speeds were typed in mph', () => {
    const fast = reps(13.27, 13.27);
    expect(judgeSession(fast, 6, 'quality', 'treadmill')).toBe('runningFast');
    expect(judgeSession(fast, 6, 'quality', 'treadmill', 'mi')).toBe('onTarget');
    const slow = reps(12.53, 12.53);
    expect(judgeSession(slow, 6, 'quality', 'treadmill')).toBe('struggling');
    expect(judgeSession(slow, 6, 'quality', 'treadmill', 'mi')).toBe('onTarget');
    expect(judgeSession(reps(13.3, 13.3), 6, 'quality', 'treadmill', 'mi')).toBe('runningFast');
  });

  it('judges a rep 0.09 below the band slow when typed in mph', () => {
    expect(judgeSession(reps(12.51), 6, 'quality', 'treadmill', 'mi')).toBe('struggling');
  });

  it('outdoors a rep 0.3 above the band is in band, 0.4 above is fast', () => {
    expect(judgeSession(reps(13.5, 13.5), 6, 'quality', 'outdoors')).toBe('onTarget');
    expect(judgeSession(reps(13.6, 13.6), 6, 'quality', 'outdoors')).toBe('runningFast');
    expect(judgeSession(reps(12.3, 12.3, 12.3), 6, 'quality', 'outdoors')).toBe('onTarget');
    expect(judgeSession(reps(12.2, 12.2, 12.2), 6, 'quality', 'outdoors')).toBe('struggling');
  });

  it('without an effort the verdict uses speeds alone', () => {
    expect(judgeSession(reps(12.9), undefined, 'quality', 'outdoors')).toBe('onTarget');
    expect(judgeSession(reps(13.6, 13.6), undefined, 'quality', 'outdoors')).toBe('runningFast');
    expect(judgeSession(reps(12.2, 12.2, 12.2), undefined, 'quality', 'outdoors')).toBe(
      'struggling',
    );
  });

  it('a third of reps slow is struggling', () => {
    expect(judgeSession(reps(12.9, 12.9, 12.4), 6, 'quality', 'treadmill')).toBe('struggling');
  });

  it('easy effort with every rep in band is running fast', () => {
    expect(judgeSession(reps(12.9), 5, 'quality', 'treadmill')).toBe('runningFast');
    expect(judgeSession(reps(12.9), 5, 'long', 'treadmill')).toBe('onTarget');
    expect(judgeSession(reps(12.9), 4, 'long', 'treadmill')).toBe('runningFast');
  });

  it('hard effort is struggling even when reps hold', () => {
    expect(judgeSession(reps(12.9), 9, 'quality', 'treadmill')).toBe('struggling');
    expect(judgeSession(reps(12.9), 8, 'long', 'treadmill')).toBe('struggling');
    expect(judgeSession(reps(12.9), 8, 'quality', 'treadmill')).toBe('onTarget');
  });

  it('a slow rep blocks running fast', () => {
    expect(judgeSession(reps(13.3, 13.3, 12.4, 13.3), 3, 'quality', 'treadmill')).toBe('onTarget');
  });
});

const plan = generatePlan(benchmarkRequest());
const runsOf = (p: Plan): RunSession[] =>
  p.weeks.flatMap((w) => w.sessions).filter((s): s is RunSession => s.kind === 'run');
const counted = (p: Plan): RunSession[] => runsOf(p).filter(countsForPaceCheck);

const treadmill = (s: RunSession, effort: number): SessionLog => ({
  sessionId: s.id,
  date: s.date,
  status: 'done',
  where: 'treadmill',
  effort,
  repKph: pacedReps(s, 'km').map((r) => r.plannedKph),
});

// Logs the first counted sessions of `p` on a treadmill, one per effort, at the planned speeds
function logged(p: Plan, efforts: readonly number[]): { plan: Plan; today: IsoDate } {
  const runs = counted(p).slice(0, efforts.length);
  const today = runs[runs.length - 1]?.date ?? p.request.startDate;
  const out = runs.reduce((acc, s, i) => logSession(acc, treadmill(s, efforts[i] ?? 0), today), p);
  return { plan: out, today };
}

describe('paceCheck', () => {
  it('untouched reps at effort 6 are on target with no suggestion', () => {
    const { plan: p, today } = logged(plan, [6, 6, 6]);
    const check = paceCheck(p, today);
    expect(check?.status).toBe('onTarget');
    expect(check?.suggestion).toBeUndefined();
    expect(check?.sessions).toHaveLength(3);
    expect(check?.sinceDate).toBe('2026-11-15');
  });

  it('judges speeds typed in mph with the mph tolerance', () => {
    const run = counted(plan)[0] as RunSession;
    // The 0.1 mph step just under the band: 0.067 km/h too slow
    const repKph = pacedReps(run, 'mi').map(
      (r) => (Math.floor((r.band.minKph / 1.609344) * 10) / 10) * 1.609344,
    );
    const under = (pacedReps(run, 'mi')[0]?.band.minKph ?? 0) - (repKph[0] ?? 0);
    expect(under).toBeGreaterThan(0.055);
    expect(under).toBeLessThan(0.0805);
    const p = logSession(plan, { ...treadmill(run, 6), repKph, repUnit: 'mi' }, run.date);
    expect(paceCheck(p, run.date)?.sessions[0]?.verdict).toBe('onTarget');
  });

  it('judges each log of a window in km and miles with its own tolerance', () => {
    const [inKm, inMiles] = ['cruise-1k', 'tempo-continuous'].map((id) =>
      counted(plan).find((s) => s.templateId === id),
    ) as [RunSession, RunSession];
    const at = (s: RunSession, kph: number) => pacedReps(s, 'km').map(() => kph);
    // 11.8 km/h is 0.072 over the band and 6.8 mph 0.067 under it: out in km, in with mph
    const band = { minKph: expect.closeTo(11.0104, 3), maxKph: expect.closeTo(11.7278, 3) };
    expect([inKm, inMiles].map((s) => pacedReps(s, 'km')[0]?.band)).toEqual([band, band]);
    const entries: SessionLog[] = [
      { ...treadmill(inKm, 6), repKph: at(inKm, 11.8) },
      { ...treadmill(inMiles, 6), repKph: at(inMiles, 6.8 * 1.609344), repUnit: 'mi' },
    ];
    const p = entries.reduce((acc, e) => logSession(acc, e, inMiles.date), plan);
    const verdicts = paceCheck(p, inMiles.date)?.sessions.map((s) => s.verdict);
    expect(verdicts).toEqual(['runningFast', 'onTarget']);
  });

  it('two easy sessions of the last three suggest +0.5 VDOT', () => {
    const { plan: p, today } = logged(plan, [4, 4, 6]);
    const check = paceCheck(p, today);
    const s = check?.suggestion;
    expect(check?.status).toBe('runningFast');
    expect(s?.direction).toBe('up');
    expect(s?.fromVdot).toBe(plan.profile.vdot);
    expect(Math.abs((s?.toVdot ?? 0) - ((s?.fromVdot ?? 0) + 0.5))).toBeLessThan(0.05);
    expect(s?.result.source).toBe('training');
    expect(s?.result.date).toBe(today);
    expect(s?.result.distanceM).toBe(10000);
    expect(Number.isInteger(s?.result.timeS)).toBe(true);
    expect(s?.toVdot).toBe(vdotFromResult(10000, s?.result.timeS ?? 0));
    expect(s?.sessionIds).toEqual(
      counted(plan)
        .slice(0, 2)
        .map((r) => r.id),
    );
  });

  it('two struggling sessions suggest -0.5 VDOT', () => {
    const { plan: p, today } = logged(plan, [10, 6, 10]);
    const check = paceCheck(p, today);
    expect(check?.status).toBe('struggling');
    expect(check?.suggestion?.direction).toBe('down');
    const s = check?.suggestion;
    expect(Math.abs((s?.toVdot ?? 0) - ((s?.fromVdot ?? 0) - 0.5))).toBeLessThan(0.05);
  });

  it('judges slow reps as struggling', () => {
    const [first, second] = counted(plan) as [RunSession, RunSession];
    const slow = (s: RunSession): SessionLog => ({
      ...treadmill(s, 6),
      repKph: pacedReps(s, 'km').map((r) => Math.floor((r.band.minKph - 0.3) * 10) / 10),
    });
    const p = logSession(logSession(plan, slow(first), second.date), slow(second), second.date);
    const check = paceCheck(p, second.date);
    expect(check?.sessions.map((s) => s.verdict)).toEqual(['struggling', 'struggling']);
    expect(check?.status).toBe('struggling');
  });

  it('the window keeps only the last three counted treadmill logs', () => {
    const { plan: p, today } = logged(plan, [10, 10, 4, 4, 4]);
    const check = paceCheck(p, today);
    expect(check?.sessions).toHaveLength(5);
    expect(check?.status).toBe('runningFast');
    expect(check?.suggestion?.direction).toBe('up');
  });

  it('the window follows log dates, not the stored order', () => {
    const { plan: p, today } = logged(plan, [10, 10, 4, 4, 4]);
    const unsorted: Plan = { ...p, log: [...(p.log ?? [])].reverse() };
    expect(paceCheck(unsorted, today)).toEqual(paceCheck(p, today));
  });

  it('reports a rep summary, kind and effort per session', () => {
    const { plan: p, today } = logged(plan, [6]);
    const [s] = counted(plan) as [RunSession];
    const planned = pacedReps(s, 'km');
    expect(paceCheck(p, today)?.sessions).toEqual([
      {
        sessionId: s.id,
        date: s.date,
        nameId: s.nameId,
        kind: 'speed',
        effort: 6,
        reps: {
          fastestKph: Math.max(...planned.map((r) => r.plannedKph)),
          slowestKph: Math.min(...planned.map((r) => r.plannedKph)),
          bands: planned.map((r) => r.band),
        },
        verdict: 'onTarget',
      },
    ]);
    const long = counted(plan).find((r) => r.templateId === 'long-progressive') as RunSession;
    const withLong = logSession(plan, treadmill(long, 6), long.date);
    expect(paceCheck(withLong, long.date)?.sessions[0]?.kind).toBe('long');
  });

  it('outdoor logs without rep speeds are listed, never judged', () => {
    const [first] = counted(plan) as [RunSession];
    const easy = runsOf(plan).find((s) => s.templateId === 'easy') as RunSession;
    const today = first.date > easy.date ? first.date : easy.date;
    const outdoor: SessionLog = {
      sessionId: first.id,
      date: first.date,
      status: 'done',
      where: 'outdoors',
      effort: 4,
    };
    const p = logSession(
      logSession(plan, outdoor, today),
      { sessionId: easy.id, date: easy.date, status: 'done', where: 'outdoors' },
      today,
    );
    const check = paceCheck(p, today);
    expect(check?.sessions).toEqual([
      { sessionId: first.id, date: first.date, nameId: first.nameId, kind: 'speed', effort: 4 },
    ]);
    expect(check?.status).toBe('noData');
    expect(check?.suggestion).toBeUndefined();
  });

  const outdoors = (s: RunSession, offsetKph: number, effort?: number): SessionLog => ({
    sessionId: s.id,
    date: s.date,
    status: 'done',
    where: 'outdoors',
    ...(effort !== undefined && { effort }),
    repKph: pacedReps(s, 'km').map((r) => Math.round((r.plannedKph + offsetKph) * 10) / 10),
  });

  it('outdoor logs with rep speeds are judged and share the window with treadmill logs', () => {
    const [a, b, c, d] = counted(plan) as [RunSession, RunSession, RunSession, RunSession];
    const three = [treadmill(a, 6), treadmill(b, 6), outdoors(c, 0)].reduce(
      (acc, l) => logSession(acc, l, c.date),
      plan,
    );
    const check = paceCheck(three, c.date);
    expect(check?.sessions.map((s) => s.verdict)).toEqual(['onTarget', 'onTarget', 'onTarget']);
    expect(check?.status).toBe('onTarget');
    const four = paceCheck(logSession(three, treadmill(d, 6), d.date), d.date);
    expect(four?.sessions).toHaveLength(4);
    expect(four?.sessions.map((s) => s.sessionId)).toContain(a.id);
  });

  it('two fast outdoor sessions without effort suggest +0.5 VDOT', () => {
    const [a, b] = counted(plan) as [RunSession, RunSession];
    const p = logSession(logSession(plan, outdoors(a, 1), b.date), outdoors(b, 1), b.date);
    expect(paceCheck(p, b.date)?.suggestion?.direction).toBe('up');
  });

  it('adding a hard effort later turns a fast outdoor session into struggling', () => {
    const [a] = counted(plan) as [RunSession];
    const fast = logSession(plan, outdoors(a, 1), a.date);
    expect(paceCheck(fast, a.date)?.sessions[0]?.verdict).toBe('runningFast');
    const hard = logSession(fast, outdoors(a, 1, 9), a.date);
    expect(paceCheck(hard, a.date)?.sessions[0]?.verdict).toBe('struggling');
  });

  it('skipped logs are not listed', () => {
    const [first] = counted(plan) as [RunSession];
    const skipped: SessionLog = {
      sessionId: first.id,
      date: first.date,
      status: 'skipped',
      skipReason: 'ill',
    };
    const check = paceCheck(logSession(plan, skipped, first.date), first.date);
    expect(check?.sessions).toEqual([]);
    expect(check?.status).toBe('noData');
  });

  it('logs on or before the basis date are not counted', () => {
    const { plan: p } = logged(plan, [4, 4, 4]);
    const [, second, third] = counted(plan) as [RunSession, RunSession, RunSession];
    const today = '2026-12-12';
    const result = { distanceM: 10000, timeS: 3120, date: second.date };
    const moved = recalibrate(p, result, today).proposed;
    const check = paceCheck(moved, today);
    expect(check?.sinceDate).toBe(second.date);
    expect(check?.sessions.map((s) => s.sessionId)).toEqual([third.id]);
    expect(check?.status).toBe('onTarget');
  });

  it('accepting resets the window', () => {
    const { plan: p, today } = logged(plan, [4, 4, 6]);
    const suggestion = paceCheck(p, today)?.suggestion;
    if (!suggestion) throw new Error('expected a suggestion');
    const accepted = recalibrate(p, suggestion.result, today).proposed;
    expect(accepted.profile.vdot).toBe(suggestion.toVdot);
    const check = paceCheck(accepted, today);
    expect(check?.status).toBe('noData');
    expect(check?.sinceDate).toBe(today);
    expect(check?.suggestion).toBeUndefined();
  });

  it('a dismissed suggestion stays hidden until a newer log', () => {
    const { plan: p, today } = logged(plan, [4, 4, 6]);
    const dismissed = dismissPaceSuggestion(p, today);
    expect(dismissed.paceDismissed).toEqual({
      sessionId: counted(plan)[2]?.id,
      direction: 'up',
    });
    const check = paceCheck(dismissed, today);
    expect(check?.status).toBe('runningFast');
    expect(check?.suggestion).toBeUndefined();
    const next = counted(plan)[3] as RunSession;
    const later = logSession(dismissed, treadmill(next, 4), next.date);
    expect(paceCheck(later, next.date)?.suggestion?.direction).toBe('up');
  });

  it('a dismissal hides only its own direction', () => {
    const [a, b] = counted(plan) as [RunSession, RunSession];
    const fast = logSession(logSession(plan, outdoors(a, 1), b.date), outdoors(b, 1), b.date);
    const dismissed = dismissPaceSuggestion(fast, b.date);
    expect(paceCheck(dismissed, b.date)?.suggestion).toBeUndefined();
    const hard = logSession(
      logSession(dismissed, outdoors(a, 1, 9), b.date),
      outdoors(b, 1, 9),
      b.date,
    );
    expect(paceCheck(hard, b.date)?.suggestion?.direction).toBe('down');
  });

  it('dismissing without a suggestion is rejected', () => {
    const { plan: p, today } = logged(plan, [6, 6, 6]);
    const e = (() => {
      try {
        dismissPaceSuggestion(p, today);
      } catch (err) {
        return err;
      }
      throw new Error('expected a throw');
    })();
    expect(e).toBeInstanceOf(InvalidRequestError);
    expect((e as InvalidRequestError).field).toBe('plan');
  });

  it('run/walk plans have no pace check', () => {
    const runWalk = generatePlan(RUNNERS.runWalkFirstTimer as PlanRequest);
    expect(paceCheck(runWalk, runWalk.request.startDate)).toBeUndefined();
  });

  it('the suggestion is clamped to VDOT_RANGE', () => {
    const req = benchmarkRequest();
    const timeS = Math.round(predictRaceTimeS(15.2, 10000));
    const slow = generatePlan({
      ...req,
      fitness: { ...req.fitness, results: [{ distanceM: 10000, timeS, date: '2026-11-15' }] },
    });
    const { plan: p, today } = logged(slow, [10, 10]);
    const s = paceCheck(p, today)?.suggestion;
    if (!s) throw new Error('expected a suggestion');
    expect(s.direction).toBe('down');
    expect(s.toVdot).toBeGreaterThanOrEqual(15);
    expect(s.toVdot).toBeLessThan(s.fromVdot);
    expect(s.toVdot).toBe(vdotFromResult(10000, s.result.timeS));
    expect(() => recalibrate(p, s.result, today)).not.toThrow();
  });
});

describe('paceCheck in heat and at altitude', () => {
  const [cruise, fartlek, reps200] = counted(plan) as [RunSession, RunSession, RunSession];
  const start = plan.request.startDate;
  const hot = [cruise, fartlek].reduce(
    (p, s) => hotDay(p, { date: s.date, celsius: 27 }, start).proposed,
    plan,
  );
  const runOn = (p: Plan, s: RunSession): RunSession =>
    runsOf(p).find((r) => r.id === s.id) as RunSession;

  it('leaves runs in scope out of the evidence', () => {
    const p = [
      treadmill(runOn(hot, cruise), 9),
      treadmill(runOn(hot, fartlek), 9),
      treadmill(reps200, 6),
    ].reduce((acc, e) => logSession(acc, e, reps200.date), hot);
    const check = paceCheck(p, reps200.date);
    expect(check?.status).toBe('onTarget');
    expect(check?.suggestion).toBeUndefined();
    const [first, second, third] = check?.sessions ?? [];
    expect([first?.conditions, second?.conditions, third?.conditions]).toEqual([
      'heat',
      'heat',
      undefined,
    ]);
    expect([first?.verdict, second?.verdict]).toEqual(['struggling', 'struggling']);
    expect(first?.reps?.bands).toEqual(pacedReps(runOn(hot, cruise), 'km').map((r) => r.band));
    expect(first?.reps?.bands).not.toEqual(pacedReps(cruise, 'km').map((r) => r.band));
  });

  it('judges a run in scope against its eased bands', () => {
    const p = logSession(hot, treadmill(runOn(hot, cruise), 6), cruise.date);
    const [session] = paceCheck(p, cruise.date)?.sessions ?? [];
    expect(session?.verdict).toBe('onTarget');
    expect(paceCheck(p, cruise.date)?.status).toBe('noData');
  });

  it('a run logged before the hot day was set is still left out of the evidence', () => {
    const p = logSession(plan, treadmill(cruise, 9), cruise.date);
    const later = hotDay(p, { date: cruise.date, celsius: 27 }, cruise.date).proposed;
    const check = paceCheck(later, cruise.date);
    expect(check?.status).toBe('noData');
    expect(check?.sessions[0]).toMatchObject({ conditions: 'heat', verdict: 'struggling' });
  });

  it('marks a run with heat and altitude as both', () => {
    const high = atAltitude(
      hot,
      { window: { start: cruise.date, days: 3 }, metres: 2000 },
      start,
    ).proposed;
    const p = logSession(high, treadmill(runOn(high, cruise), 6), cruise.date);
    expect(paceCheck(p, cruise.date)?.sessions[0]?.conditions).toBe('both');
  });

  it('a dismissal holds when a run in scope is logged after it', () => {
    const tempo = counted(plan)[3] as RunSession;
    const hotTempo = hotDay(plan, { date: tempo.date, celsius: 27 }, start).proposed;
    const p = [cruise, fartlek].reduce(
      (acc, s) => logSession(acc, treadmill(s, 9), fartlek.date),
      hotTempo,
    );
    const dismissed = dismissPaceSuggestion(p, fartlek.date);
    const later = logSession(dismissed, treadmill(runOn(hotTempo, tempo), 6), tempo.date);
    const check = paceCheck(later, tempo.date);
    expect(check?.status).toBe('struggling');
    expect(check?.suggestion).toBeUndefined();
  });
  it('a run logged in heat stays out of the evidence when the hot day is cleared or undone', () => {
    const p = logSession(hot, treadmill(runOn(hot, cruise), 9), cruise.date);
    const cleared = clearHotDay(p, cruise.date, cruise.date).proposed;
    const undone = undoPlan(plan, p);
    for (const q of [cleared, undone]) {
      expect(q.adjustments?.some((r) => r.kind === 'heat' && r.date === cruise.date)).not.toBe(
        true,
      );
      const check = paceCheck(q, cruise.date);
      expect(check?.status).toBe('noData');
      expect(check?.sessions[0]).toMatchObject({ conditions: 'heat', verdict: 'struggling' });
    }
  });
});
