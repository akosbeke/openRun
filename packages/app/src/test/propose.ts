import { vi } from 'vitest';
import type { IsoDate, Plan, Proposal } from '@openrun/engine';
import { emptyDocument, newChainState, proposalOf } from '@openrun/training';
import type { Propose } from '../lib/planStore';

// A propose that makes the preview as the app does, from a document holding the newest plan, and
// hands it to `proposed`; an engine refusal goes back to the sheet, which then proposes nothing
export function proposing(
  plan: Plan | (() => Plan),
  today: IsoDate,
  pendingIds: readonly string[] = [],
) {
  const proposed =
    vi.fn<(proposal: Proposal, label: string, afterApply?: (plan: Plan) => void) => void>();
  const newest = typeof plan === 'function' ? plan : () => plan;
  const propose: Propose = (body, label, afterApply) => {
    const doc = {
      ...emptyDocument,
      chain: newChainState(newest(), 'current'),
      unit: 'km' as const,
    };
    const proposal = proposalOf(doc, body, { today }, pendingIds);
    if (afterApply) proposed(proposal, label, afterApply);
    else proposed(proposal, label);
  };
  return { propose, proposed };
}
