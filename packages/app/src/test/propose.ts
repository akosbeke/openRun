import { vi } from 'vitest';
import type { DistanceUnit, IsoDate, Plan, Proposal } from '@plansays/engine';
import { textFor } from '@plansays/text';
import { changeNote, emptyDocument, newChainState, proposalOf } from '@plansays/training';
import type { Propose } from '../lib/planStore';

// A propose that makes the preview as the app does, from a document holding the newest plan, and
// hands it to `proposed` with the title the preview shows; an engine refusal goes back to the
// sheet, which then proposes nothing
export function proposing(
  plan: Plan | (() => Plan),
  today: IsoDate,
  pendingIds: readonly string[] = [],
  unit: DistanceUnit = 'km',
) {
  const proposed =
    vi.fn<(proposal: Proposal, label: string, afterApply?: (plan: Plan) => void) => void>();
  const newest = typeof plan === 'function' ? plan : () => plan;
  const propose: Propose = (body, { note, afterApply, ...extra } = {}) => {
    const doc = { ...emptyDocument, chain: newChainState(newest(), 'current'), unit };
    const proposal = proposalOf(doc, body, { today }, pendingIds);
    const shown = note ?? changeNote(body, newest(), unit, extra);
    const label = textFor('en').change(shown, { unit, today });
    if (afterApply) proposed(proposal, label, afterApply);
    else proposed(proposal, label);
  };
  return { propose, proposed };
}
