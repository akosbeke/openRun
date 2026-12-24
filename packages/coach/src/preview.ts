import { InvalidRequestError, deepEqual } from '@plansays/engine';
import type {
  ChangeNote,
  DistanceUnit,
  Proposal,
  RunSession,
  Session,
  Step,
} from '@plansays/engine';
import type { Text } from '@plansays/text';
import type { ChainState, Operation, TrainingDocument } from '@plansays/training';
import { planOf, unitOf } from './data.js';
import type { Category, CoachData } from './data.js';
import { quotedSession } from './text.js';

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

// What a session is run to, when that changes: the target of a run's main step, or a race's time
function targetChange(
  { coach, format }: Text,
  was: Session,
  is: Session,
  unit: DistanceUnit,
): string | undefined {
  if (was.kind === 'run' && is.kind === 'run') {
    const [before, after] = [mainStep(was)?.target, mainStep(is)?.target];
    return before && after && coach.target(before, unit) !== coach.target(after, unit)
      ? coach.targetChange.run(is.nameId, before, after, unit)
      : undefined;
  }
  const time = (timeS: number | undefined) =>
    timeS === undefined ? undefined : format.raceTime(timeS);
  if (was.kind === 'race' && is.kind === 'race') {
    return time(was.goalTimeS) !== time(is.goalTimeS)
      ? coach.targetChange.goalTime(was.goalTimeS, is.goalTimeS)
      : undefined;
  }
  if (was.kind === 'tuneUp' && is.kind === 'tuneUp') {
    return time(was.targetTimeS) !== time(is.targetTimeS)
      ? coach.targetChange.tuneUpTime(was, is)
      : undefined;
  }
  return undefined;
}

const mainStep = (s: RunSession): Step | undefined =>
  s.blocks.flatMap((b) => b.steps).find((step) => step.kind === 'run') ?? s.warmup;

// A session that keeps its line can still change its target (heat, altitude, a goal time)
const targetLines = (
  text: Text,
  before: readonly Session[],
  after: readonly Session[],
  unit: DistanceUnit,
): string[] =>
  after.flatMap((s) => {
    const was = before.find((b) => b.id === s.id);
    const line = was && targetChange(text, was, s, unit);
    return line === undefined ? [] : [`  ${line}`];
  });

// The label names the change; each changed day follows, then the totals of weeks a session moved
// between, then what else it changes in the document after it. All of it is for the runner, in
// their language
export function previewSummary(
  text: Text,
  proposal: Proposal,
  data: CoachData,
  label: string,
  after: TrainingDocument,
): string {
  const plan = planOf(data);
  if (!plan) throw new Error('A preview needs a plan');
  const unit = unitOf(data);
  const lines = [label];
  for (const { date, before, after } of proposal.diff.days) {
    lines.push(
      text.coach.day(date, before.map(quotedSession), after.map(quotedSession), unit),
      ...targetLines(text, before, after, unit),
    );
  }
  for (const { index, before, after } of proposal.weekChanges ?? []) {
    lines.push(text.adjust.proposal.weekChange(index, before, after, unit));
  }
  lines.push(...proposal.warnings.map((reason) => text.reason(reason, unit)));
  const { doc } = data;
  if (doc.chain?.next && !deepEqual(doc.chain.next.plan, after.chain?.next?.plan)) {
    lines.push(text.coach.linedUpRebuilt);
  }
  const vdot = after.fitness.at(-1)?.vdot;
  if (vdot !== undefined && vdot !== (doc.fitness.at(-1)?.vdot ?? plan.profile.vdot)) {
    lines.push(text.coach.newFitness(vdot));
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
