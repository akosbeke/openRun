import { explain } from '@openrun/engine';
import type { DistanceUnit, Reason } from '@openrun/engine';

const WEEK_TEXT = /^Week (\d+)/;

// [4, 5, 9, 10, 11] -> "4, 5, 9–11"; a run of two stays as two numbers
function joinWeeks(weeks: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < weeks.length;) {
    let end = i;
    while (weeks[end + 1] === weeks[end]! + 1) end++;
    if (end - i >= 2) parts.push(`${weeks[i]}–${weeks[end]}`);
    else for (let j = i; j <= end; j++) parts.push(String(weeks[j]));
    i = end + 1;
  }
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// "Week 2 is too small …, so it has 0" -> "Weeks 2 and 3 are too small …, so they have 0"
const plural = (rest: string): string =>
  rest.replace(/^ is /, ' are ').replace(', so it has ', ', so they have ');

// One text per warning, except that warnings equal apart from their week share a line
export function warningTexts(warnings: readonly Reason[], unit: DistanceUnit): string[] {
  const groups = new Map<string, { rest: string; weeks: Set<number> }>();
  const lines: (string | { key: string })[] = [];
  for (const warning of warnings) {
    const text = explain(warning, unit);
    const week = WEEK_TEXT.exec(text);
    if (week === null) {
      lines.push(text);
      continue;
    }
    const rest = text.slice(week[0].length);
    const group = groups.get(rest);
    if (group === undefined) {
      groups.set(rest, { rest, weeks: new Set([Number(week[1])]) });
      lines.push({ key: rest });
    } else group.weeks.add(Number(week[1]));
  }
  return lines.map((line) => {
    if (typeof line === 'string') return line;
    const { rest, weeks } = groups.get(line.key)!;
    if (weeks.size === 1) return `Week ${[...weeks][0]}${rest}`;
    return `Weeks ${joinWeeks([...weeks].sort((a, b) => a - b))}${plural(rest)}`;
  });
}
