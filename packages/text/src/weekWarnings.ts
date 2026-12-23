import type { Reason } from '@plansays/engine';
import type { List } from './list.js';

const WEEK_WARNINGS = [
  'QUALITY_REDUCED',
  'STRENGTH_DOWNGRADED',
  'STRENGTH_DROPPED',
  'RUNS_REDUCED',
  'TIME_TRIAL_SKIPPED',
  'QUALITY_FIT_TO_WEEK',
] as const;

// The reasons whose sentence names their week
export type WeekWarning = Extract<Reason, { code: (typeof WEEK_WARNINGS)[number] }>;

const isWeekWarning = (reason: Reason): reason is WeekWarning =>
  (WEEK_WARNINGS as readonly string[]).includes(reason.code);

// [4, 5, 9, 10, 11] -> "4, 5 and 9–11"; a run of two stays as two numbers
export function weekNumbers(weeks: readonly number[], list: List): string {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length;) {
    let end = i;
    while (weeks[end + 1] === Number(weeks[end]) + 1) end++;
    if (end - i >= 2) parts.push(`${weeks[i]}–${weeks[end]}`);
    else for (let j = i; j <= end; j++) parts.push(String(weeks[j]));
    i = end + 1;
  }
  return list(parts);
}

// One text per warning, except that those which say the same about different weeks share one.
// weekWarning: the language's sentence about one or several weeks, in order
export function warningLines(
  reasons: readonly Reason[],
  reasonText: (reason: Reason) => string,
  weekWarning: (warning: WeekWarning, weeks: readonly number[]) => string,
): string[] {
  type Group = { warning: WeekWarning; weeks: Set<number> };
  const groups = new Map<string, Group>();
  const lines: (string | Group)[] = [];
  for (const reason of reasons) {
    if (!isWeekWarning(reason)) {
      lines.push(reasonText(reason));
      continue;
    }
    const { week } = reason.params;
    // What it would say about one and the same week
    const said = weekWarning(reason, [0]);
    const group = groups.get(said);
    if (group === undefined) {
      const added = { warning: reason, weeks: new Set([week]) };
      groups.set(said, added);
      lines.push(added);
    } else group.weeks.add(week);
  }
  return lines.map((line) =>
    typeof line === 'string'
      ? line
      : weekWarning(
          line.warning,
          [...line.weeks].sort((a, b) => a - b),
        ),
  );
}
