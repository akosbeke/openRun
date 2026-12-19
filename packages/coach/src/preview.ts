import { InvalidRequestError, deepEqual, explain } from '@openrun/engine';
import type { Plan, Proposal, Session } from '@openrun/engine';
import type { CoachData } from './data.js';
import type { Operation } from './operation.js';
import { dateText, sessionLine, vdotText } from './text.js';

export type Preview = {
  id: string;
  summary: string;
  operation: Operation;
  label: string;
  proposal: Proposal;
  basePlan: Plan;
  createdAt: Date;
};

const EXPIRES_AFTER_MS = 30 * 60 * 1000;

export function previewSummary(proposal: Proposal, data: CoachData): string {
  const { plan, unit } = data;
  if (!plan) throw new Error('A preview needs a plan');
  // sessionLine starts with the date; the day line names the date once
  const side = (sessions: readonly Session[]) =>
    sessions.length === 0
      ? 'Rest'
      : sessions
          .map((s) => {
            const line = sessionLine(s, plan, unit);
            return line.slice(line.indexOf(': ') + 2);
          })
          .join(' + ');
  const lines = proposal.diff.days.map(
    (d) => `${dateText(d.date, 'day')}: ${side(d.before)} → ${side(d.after)}`,
  );
  lines.push(...proposal.warnings.map((reason) => explain(reason, unit)));
  if (data.next) lines.push('Your lined-up plan is rebuilt to follow.');
  const { vdot } = proposal.proposed.profile;
  if (vdot !== undefined && vdot !== plan.profile.vdot) {
    lines.push(`Your fitness value becomes VDOT ${vdotText(vdot)}.`);
  }
  return lines.join('\n');
}

export class PreviewBook {
  private readonly previews = new Map<string, Preview>();

  constructor(private readonly newId: () => string) {}

  add(p: Omit<Preview, 'id'>): Preview {
    const preview = { ...p, id: this.newId() };
    this.previews.set(preview.id, preview);
    return preview;
  }

  take(id: string, currentPlan: Plan | undefined, now: Date): Preview {
    const preview = this.previews.get(id);
    if (!preview)
      throw new InvalidRequestError('preview_id', 'is unknown; preview the change again');
    this.previews.delete(id);
    if (now.getTime() - preview.createdAt.getTime() > EXPIRES_AFTER_MS) {
      throw new InvalidRequestError('preview_id', 'has expired; preview the change again');
    }
    if (!deepEqual(preview.basePlan, currentPlan)) {
      throw new InvalidRequestError(
        'preview_id',
        'was made on a plan that has changed since; preview the change again',
      );
    }
    return preview;
  }
}
