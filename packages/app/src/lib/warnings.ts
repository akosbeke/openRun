import type { DistanceUnit, Reason } from '@openrun/engine';
import type { Text } from '@openrun/text';

const WEEK_TEXT = /^Week (\d+)/;

// [4, 5, 9, 10, 11] -> "4, 5, 9–11"; a run of two stays as two numbers
function joinWeeks(weeks: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length;) {
    let end = i;
    while (weeks[end + 1] === Number(weeks[end]) + 1) end++;
    if (end - i >= 2) parts.push(`${weeks[i]}–${weeks[end]}`);
    else for (let j = i; j <= end; j++) parts.push(String(weeks[j]));
    i = end + 1;
  }
  const last = parts.pop();
  return parts.length === 0 ? `${last}` : `${parts.join(', ')} and ${last}`;
}

// "Week 2 is too small …, so it has 0" -> "Weeks 2 and 3 are too small …, so they have 0"
const plural = (rest: string): string =>
  rest.replace(/^ is /, ' are ').replace(', so it has ', ', so they have ');

// One text per warning, except that warnings equal apart from their week share a line
export function warningTexts(
  warnings: readonly Reason[],
  unit: DistanceUnit,
  text: Text,
): string[] {
  type Group = { rest: string; weeks: Set<number> };
  const groups = new Map<string, Group>();
  const lines: (string | Group)[] = [];
  for (const warning of warnings) {
    const worded = text.reason(warning, unit);
    const week = WEEK_TEXT.exec(worded);
    if (week === null) {
      lines.push(worded);
      continue;
    }
    const rest = worded.slice(week[0].length);
    const group = groups.get(rest);
    if (group === undefined) {
      const added = { rest, weeks: new Set([Number(week[1])]) };
      groups.set(rest, added);
      lines.push(added);
    } else group.weeks.add(Number(week[1]));
  }
  return lines.map((line) => {
    if (typeof line === 'string') return line;
    const { rest, weeks } = line;
    if (weeks.size === 1) return `Week ${[...weeks][0]}${rest}`;
    return `Weeks ${joinWeeks([...weeks].sort((a, b) => a - b))}${plural(rest)}`;
  });
}
