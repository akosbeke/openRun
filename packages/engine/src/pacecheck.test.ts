import { describe, expect, it } from 'vitest';
import { InvalidRequestError } from './errors.js';
import { benchmarkRequest } from './fixtures/requests.js';
import { RUNNERS } from './fixtures/runners.js';
import { generatePlan } from './generate.js';
import { countsForPaceCheck, logSession, pacedReps } from './log.js';
import { recalibrate } from './operations.js';
import { dismissPaceSuggestion, judgeSession, paceCheck } from './pacecheck.js';
import type { IsoDate, Plan, PlanRequest, RunSession, SessionLog } from './types.js';
import { predictRaceTimeS, vdotFromResult } from './vdot.js';

const band = { minKph: 12.6, maxKph: 13.2 };
const reps = (...kph: number[]) => kph.map((k) => ({ kph: k, band }));

describe('judgeSession', () => {
  it('a rep 0.05 above the band is in band, 0.1 above is fast', () => {
    expect(judgeSession(reps(13.2), 6, 'quality')).toBe('onTarget');
    expect(judgeSession(reps(13.3, 13.3), 6, 'quality')).toBe('runningFast');
  });

  it('a third of reps slow is struggling', () => {
    expect(judgeSession(reps(12.9, 12.9, 12.4), 6, 'quality')).toBe('struggling');
  });

  it('easy effort with every rep in band is running fast', () => {
    expect(judgeSession(reps(12.9), 5, 'quality')).toBe('runningFast');
    expect(judgeSession(reps(12.9), 5, 'long')).toBe('onTarget');
    expect(judgeSession(reps(12.9), 4, 'long')).toBe('runningFast');
  });

  it('hard effort is struggling even when reps hold', () => {
    expect(judgeSession(reps(12.9), 9, 'quality')).toBe('struggling');
    expect(judgeSession(reps(12.9), 8, 'long')).toBe('struggling');
    expect(judgeSession(reps(12.9), 8, 'quality')).toBe('onTarget');
  });

  it('a slow rep blocks running fast', () => {
    expect(judgeSession(reps(13.3, 13.3, 12.4, 13.3), 3, 'quality')).toBe('onTarget');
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
  repKph: pacedReps(s).map((r) => r.plannedKph),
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
      repKph: pacedReps(s).map((r) => Math.floor((r.band.minKph - 0.3) * 10) / 10),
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
    const planned = pacedReps(s);
    expect(paceCheck(p, today)?.sessions).toEqual([
      {
        sessionId: s.id,
        date: s.date,
        name: s.name,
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

  it('outdoor and uncounted logs are listed or ignored, never judged', () => {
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
      { sessionId: first.id, date: first.date, name: first.name, kind: 'speed', effort: 4 },
    ]);
    expect(check?.status).toBe('noData');
    expect(check?.suggestion).toBeUndefined();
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
    expect(dismissed.paceDismissed).toBe(counted(plan)[2]?.id);
    const check = paceCheck(dismissed, today);
    expect(check?.status).toBe('runningFast');
    expect(check?.suggestion).toBeUndefined();
    const next = counted(plan)[3] as RunSession;
    const later = logSession(dismissed, treadmill(next, 4), next.date);
    expect(paceCheck(later, next.date)?.suggestion?.direction).toBe('up');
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
