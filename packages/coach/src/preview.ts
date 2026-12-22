import { InvalidRequestError, deepEqual } from '@openrun/engine';
import type { ChangeNote, DistanceUnit, Proposal, Session } from '@openrun/engine';
import type { ChainState, Operation, TrainingDocument } from '@openrun/training';
import { planOf, unitOf } from './data.js';
import type { Category, CoachData } from './data.js';
import { targetText } from './plantools.js';
import { dateText, sessionLine, text, timeText, vdotText } from './text.js';

export type Preview = {
  id: string;
  summary: string;
  operation: Operation;
  label: string;
  note?: ChangeNote; // none for an undo
  // The grants apply_change needs: the tool's own and what the proposal changes
  categories: readonly Category[];
  base: ChainState; // the chain the operation was made on
  createdAt: Date;
};

const EXPIRES_AFTER_MS = 30 * 60 * 1000;
const MAX_PREVIEWS = 20;

// What a session is run to: the main step's target, or a race's goal or target time
function keyTarget(s: Session, unit: DistanceUnit): { name: string; text: string } | undefined {
  switch (s.kind) {
    case 'run': {
      const steps = s.blocks.flatMap((b) => b.steps);
      const main = steps.find((step) => step.kind === 'run') ?? s.warmup;
      return main && { name: text.runName(s.nameId), text: targetText(main.target, unit) };
    }
    case 'race':
      return {
        name: 'Goal time',
        text: s.goalTimeS === undefined ? 'none' : timeText(s.goalTimeS),
      };
    case 'tuneUp':
      return { name: 'Target time', text: timeText(s.targetTimeS) };
    default:
      return undefined;
  }
}

// A session that keeps its line can still change its target (heat, altitude, a goal time)
function targetLines(
  before: readonly Session[],
  after: readonly Session[],
  unit: DistanceUnit,
): string[] {
  return after.flatMap((s) => {
    const was = before.find((b) => b.id === s.id);
    const [from, to] = [was && keyTarget(was, unit), keyTarget(s, unit)];
    return from && to && from.text !== to.text ? [`  ${to.name}: ${from.text} → ${to.text}`] : [];
  });
}

// The label names the change; each changed day follows, then what else it changes in the
// document after it
export function previewSummary(
  proposal: Proposal,
  data: CoachData,
  label: string,
  after: TrainingDocument,
): string {
  const plan = planOf(data);
  if (!plan) throw new Error('A preview needs a plan');
  const unit = unitOf(data);
  // sessionLine starts with the date; the day line names the date once
  const side = (sessions: readonly Session[]) =>
    sessions.length === 0
      ? 'Rest'
      : sessions
          .map((s) => {
            const line = sessionLine(s, unit);
            return line.slice(line.indexOf(': ') + 2);
          })
          .join(' + ');
  const lines = [label];
  for (const d of proposal.diff.days) {
    const [before, after] = [side(d.before), side(d.after)];
    lines.push(
      `${dateText(d.date, 'day')}: ${before === after ? before : `${before} → ${after}`}`,
      ...targetLines(d.before, d.after, unit),
    );
  }
  lines.push(...proposal.warnings.map((reason) => text.reason(reason, unit)));
  const { doc } = data;
  if (doc.chain?.next && !deepEqual(doc.chain.next.plan, after.chain?.next?.plan)) {
    lines.push('Your lined-up plan is rebuilt to follow.');
  }
  const vdot = after.fitness.at(-1)?.vdot;
  if (vdot !== undefined && vdot !== (doc.fitness.at(-1)?.vdot ?? plan.profile.vdot)) {
    lines.push(`Your fitness value becomes VDOT ${vdotText(vdot)}.`);
  }
  return lines.join('\n');
}

export class PreviewBook {
  private readonly previews = new Map<string, Preview>();

  // newId makes the preview ids, which are also the ids of the undo entries the changes get
  constructor(readonly newId: () => string) {}

  has(id: string): boolean {
    return this.previews.has(id);
  }

  get size(): number {
    return this.previews.size;
  }

  // Drops expired previews and then the oldest, so an assistant that never applies stays bounded
  add(preview: Preview): Preview {
    this.sweep(preview.createdAt);
    this.previews.set(preview.id, preview);
    // A Map iterates in insertion order, so the first keys are the oldest
    for (const id of this.previews.keys()) {
      if (this.previews.size <= MAX_PREVIEWS) break;
      this.previews.delete(id);
    }
    return preview;
  }

  take(id: string, current: ChainState | undefined, now: Date): Preview {
    const preview = this.previews.get(id);
    if (!preview)
      throw new InvalidRequestError('preview_id', 'is unknown; preview the change again');
    this.previews.delete(id);
    this.sweep(now);
    if (now.getTime() - preview.createdAt.getTime() > EXPIRES_AFTER_MS) {
      throw new InvalidRequestError('preview_id', 'has expired; preview the change again');
    }
    if (!deepEqual(preview.base, current)) {
      throw new InvalidRequestError(
        'preview_id',
        'was made on a plan that has changed since; preview the change again',
      );
    }
    return preview;
  }

  private sweep(now: Date): void {
    for (const [id, p] of this.previews) {
      if (now.getTime() - p.createdAt.getTime() > EXPIRES_AFTER_MS) this.previews.delete(id);
    }
  }
}
