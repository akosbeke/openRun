import { chainEnd, moveSession, recalibrate } from '@plansays/engine';
import type { IsoDate, Plan, RunSession, Session } from '@plansays/engine';
import { applyOperation, makeOperation } from '@plansays/training';
import type { ChainState, PlanChangeBody, TrainingDocument } from '@plansays/training';
import { describe, expect, it } from 'vitest';
import { planOf, unitOf } from './data.js';
import { PreviewBook, previewSummary } from './preview.js';
import { ENGLISH as text, TODAY, raceData } from './fixtures.test-helpers.js';

const explain = text.reason;

const data = raceData();
const plan = planOf(data) as Plan;
const sessions = (p: Plan): Session[] => p.weeks.flatMap((w) => w.sessions);
const run = sessions(plan).find((s) => s.kind === 'run' && s.date > TODAY) as RunSession;
const toDate = ((): IsoDate => {
  const taken = new Set(sessions(plan).map((s) => s.date));
  const d = Array.from({ length: 14 }, (_, i) => {
    const t = new Date(`${run.date}T00:00:00Z`);
    t.setUTCDate(t.getUTCDate() + i + 1);
    return t.toISOString().slice(0, 10) as IsoDate;
  }).find((x) => !taken.has(x));
  if (!d) throw new Error('no free day');
  return d;
})();
const move = moveSession(plan, run.id, toDate, chainEnd(plan));
const NOW = { today: TODAY, at: '2026-12-09T10:00:00.000Z' };
const entry = {
  id: 'c1',
  note: { kind: 'move', session: run.nameId, fromDate: run.date, toDate } as const,
};
const moveBody: PlanChangeBody = { op: 'moveSession', args: { sessionId: run.id, toDate } };
const appliedOf = (body: PlanChangeBody, d = data): TrainingDocument =>
  applyOperation(d.doc, makeOperation({ ...body, entry }, NOW, [])).doc;
const moved = appliedOf(moveBody);

describe('previewSummary', () => {
  it('lists exactly the changed days of a move, in order, with →', () => {
    const lines = previewSummary(text, move, data, 'Move', moved).split('\n');
    expect(lines[0]).toBe('Move');
    const dayLines = lines.slice(1, move.diff.days.length + 1);
    expect(move.diff.days.length).toBe(2);
    expect(dayLines).toEqual([
      expect.stringMatching(/^[A-Z][a-z]{2} \d+ [A-Z][a-z]{2}: .+ → Rest$/),
      expect.stringMatching(/^[A-Z][a-z]{2} \d+ [A-Z][a-z]{2}: Rest → .+$/),
    ]);
    expect(dayLines[0]).toContain(`${text.runName(run.nameId)} · `);
    expect(dayLines[0]).toContain(' + Strength · ');
    expect(dayLines.map((l) => l.slice(0, 10))).toEqual(
      move.diff.days.map((d) => text.format.date(d.date, 'weekdayShort')),
    );
  });

  it('shows the totals of both weeks of a move across weeks after its days, before the warnings', () => {
    const args = { sessionId: '2026-12-14-run-1', toDate: '2026-12-13' } as const;
    const across = moveSession(plan, args.sessionId, args.toDate, chainEnd(plan));
    const after = appliedOf({ op: 'moveSession', args });
    const lines = previewSummary(text, across, data, 'Move', after).split('\n');
    expect(across.diff.days).toHaveLength(2);
    expect(lines.slice(3)).toEqual([
      'Week 3: 36.9 → 44.4 km',
      'Week 4: 26.6 → 19.1 km',
      ...across.warnings.map((reason) => explain(reason, unitOf(data))),
    ]);
  });

  it('shows no totals when only a strength session crosses weeks', () => {
    const args = { sessionId: '2026-12-10-strength-1', toDate: '2026-12-18' } as const;
    const across = moveSession(plan, args.sessionId, args.toDate, chainEnd(plan));
    const after = appliedOf({ op: 'moveSession', args });
    const lines = previewSummary(text, across, data, 'Move', after).split('\n');
    expect(lines).toHaveLength(3);
  });

  it('adds the engine warnings after the day lines', () => {
    const lines = previewSummary(text, move, data, 'Move', moved).split('\n');
    expect(lines.slice(move.diff.days.length + 1)).toEqual(
      move.warnings.map((reason) => explain(reason, unitOf(data))),
    );
  });

  it('adds the follower line only when the applied document rebuilds the follower differently', () => {
    expect(previewSummary(text, move, data, 'Move', moved)).not.toContain('lined-up');
    const withNext = raceData({ next: plan });
    expect(
      previewSummary(text, move, withNext, 'Move', appliedOf(moveBody, withNext))
        .split('\n')
        .at(-1),
    ).toBe('Your lined-up plan is rebuilt to follow.');
  });

  it('states the new VDOT from the applied fitness log, and none when it stays', () => {
    expect(previewSummary(text, move, data, 'Move', moved)).not.toContain('VDOT');
    const result = { distanceM: 10000, timeS: 2400, date: '2026-12-06' as IsoDate };
    const faster = appliedOf({ op: 'recalibrate', args: { result } });
    const vdot = faster.fitness.at(-1)?.vdot as number;
    expect(vdot).not.toBe(plan.profile.vdot);
    const proposal = recalibrate(plan, result, TODAY, []);
    expect(previewSummary(text, proposal, data, 'Faster', faster).split('\n').at(-1)).toBe(
      `Your fitness value becomes VDOT ${vdot.toFixed(1)}.`,
    );
  });
});

describe('PreviewBook', () => {
  const op = makeOperation({ ...moveBody, entry }, NOW, []);
  const base = data.doc.chain as ChainState;
  const changed = moved.chain;
  const createdAt = new Date('2026-12-09T10:00:00Z');
  const preview = (b: PreviewBook, at: Date = createdAt) =>
    b.add({
      id: b.newId(),
      summary: 's',
      operation: op,
      label: 'Move',
      categories: ['plan'],
      base,
      createdAt: at,
    });
  const book = () => {
    let n = 0;
    const b = new PreviewBook(() => `p${++n}`);
    return { b, p: preview(b) };
  };
  const minutesLater = (m: number) => new Date(createdAt.getTime() + m * 60 * 1000);
  const message = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error('did not throw');
  };

  it('refuses an unknown, an expired (now + 31 min) and a stale preview, each with its message', () => {
    const { b, p } = book();
    expect(message(() => b.take('nope', base, createdAt))).toBe(
      'is unknown; preview the change again',
    );
    expect(message(() => b.take(p.id, base, minutesLater(31)))).toBe(
      'has expired; preview the change again',
    );
    const second = book();
    expect(message(() => second.b.take(second.p.id, changed, createdAt))).toBe(
      'was made on a plan that has changed since; preview the change again',
    );
  });

  it('taking a preview drops expired ones', () => {
    const { b, p: old } = book();
    const kept = preview(b, minutesLater(1));
    expect(b.take(kept.id, base, minutesLater(31))).toBe(kept);
    expect(message(() => b.take(old.id, base, minutesLater(31)))).toBe(
      'is unknown; preview the change again',
    );
  });

  it('accepts a preview exactly 30 minutes old', () => {
    const { b, p } = book();
    expect(b.take(p.id, base, minutesLater(30))).toBe(p);
  });

  it('returns a preview once; a second take is unknown', () => {
    const { b, p } = book();
    expect(b.take(p.id, base, createdAt)).toBe(p);
    expect(message(() => b.take(p.id, base, createdAt))).toBe(
      'is unknown; preview the change again',
    );
  });

  it('adding a preview drops expired ones and keeps at most 20', () => {
    const { b, p: old } = book();
    const kept = preview(b, minutesLater(30));
    preview(b, minutesLater(31));
    expect(message(() => b.take(old.id, base, minutesLater(31)))).toBe(
      'is unknown; preview the change again',
    );
    expect(b.take(kept.id, base, minutesLater(31))).toBe(kept);

    const full = book();
    const later = Array.from({ length: 20 }, (_, i) => preview(full.b, minutesLater(i + 1)));
    expect(message(() => full.b.take(full.p.id, base, minutesLater(20)))).toBe(
      'is unknown; preview the change again',
    );
    for (const p of later) expect(full.b.take(p.id, base, minutesLater(20))).toBe(p);
  });
});
