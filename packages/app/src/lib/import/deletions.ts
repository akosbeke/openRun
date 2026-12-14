import { unlinkRun } from '@openrun/engine';
import type { Plan } from '@openrun/engine';

// Only runs openRun holds a record for are acted on; their logs stay done without the link
export function applyDeletions(
  plan: Plan,
  runIds: readonly string[],
  deletedIds: readonly string[],
): { plan: Plan; removed: string[] } {
  const held = new Set(runIds);
  const removed = [...new Set(deletedIds)].filter((id) => held.has(id));
  return { plan: removed.reduce((p, id) => unlinkRun(p, id), plan), removed };
}
