import { chainEnd, explain, moveSession } from '@openrun/engine';
import type { IsoDate, Plan, Proposal, RunSession, Session } from '@openrun/engine';
import { describe, expect, it } from 'vitest';
import { makeOperation } from './operation.js';
import { dateText } from './text.js';
import { PreviewBook, previewSummary } from './preview.js';
import { TODAY, raceData } from './fixtures.test-helpers.js';

const data = raceData();
const plan = data.plan as Plan;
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

describe('previewSummary', () => {
  it('lists exactly the changed days of a move, in order, with →', () => {
    const lines = previewSummary(move, data, 'Move').split('\n');
    expect(lines[0]).toBe('Move');
    const dayLines = lines.slice(1, move.diff.days.length + 1);
    expect(move.diff.days.length).toBe(2);
    expect(dayLines).toEqual([
      expect.stringMatching(/^[A-Z][a-z]{2} \d+ [A-Z][a-z]{2}: .+ → Rest$/),
      expect.stringMatching(/^[A-Z][a-z]{2} \d+ [A-Z][a-z]{2}: Rest → .+$/),
    ]);
    expect(dayLines[0]).toContain(`${run.name} · `);
    expect(dayLines[0]).toContain(' + Strength · ');
    expect(dayLines.map((l) => l.slice(0, 10))).toEqual(
      move.diff.days.map((d) => dateText(d.date, 'day')),
    );
  });

  it('adds the engine warnings after the day lines', () => {
    const lines = previewSummary(move, data, 'Move').split('\n');
    expect(lines.slice(move.diff.days.length + 1)).toEqual(
      move.warnings.map((reason) => explain(reason, data.unit)),
    );
  });

  it('adds the side-effect lines only when a next plan exists / the VDOT changes', () => {
    const plain = previewSummary(move, data, 'Move');
    expect(plain).not.toContain('lined-up');
    expect(plain).not.toContain('VDOT');
    const withNext = previewSummary(move, raceData({ next: plan }), 'Move');
    expect(withNext.split('\n').at(-1)).toBe('Your lined-up plan is rebuilt to follow.');
    const vdot = (plan.profile.vdot ?? 50) + 1.25;
    const changed: Proposal = {
      ...move,
      proposed: { ...plan, profile: { ...plan.profile, vdot } },
    };
    expect(previewSummary(changed, data, 'Move').split('\n').at(-1)).toBe(
      `Your fitness value becomes VDOT ${vdot.toFixed(1)}.`,
    );
  });
});

describe('PreviewBook', () => {
  const op = makeOperation({ op: 'moveSession', args: { sessionId: run.id, toDate } }, TODAY);
  const createdAt = new Date('2026-12-09T10:00:00Z');
  const book = () => {
    let n = 0;
    const b = new PreviewBook(() => `p${++n}`);
    const p = b.add({
      summary: 's',
      operation: op,
      label: 'Move',
      proposal: move,
      categories: ['plan'],
      basePlan: plan,
      createdAt,
    });
    return { b, p };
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
    expect(message(() => b.take('nope', plan, createdAt))).toBe(
      'is unknown; preview the change again',
    );
    expect(message(() => b.take(p.id, plan, minutesLater(31)))).toBe(
      'has expired; preview the change again',
    );
    const second = book();
    expect(message(() => second.b.take(second.p.id, move.proposed, createdAt))).toBe(
      'was made on a plan that has changed since; preview the change again',
    );
  });

  it('accepts a preview exactly 30 minutes old', () => {
    const { b, p } = book();
    expect(b.take(p.id, plan, minutesLater(30))).toBe(p);
  });

  it('returns a preview once; a second take is unknown', () => {
    const { b, p } = book();
    expect(b.take(p.id, plan, createdAt)).toBe(p);
    expect(message(() => b.take(p.id, plan, createdAt))).toBe(
      'is unknown; preview the change again',
    );
  });
});
