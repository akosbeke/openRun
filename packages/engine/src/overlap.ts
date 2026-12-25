import { isAppleSource } from './activity.js';
import type { RunSummary } from './types.js';

type TimedRun = Pick<RunSummary, 'id' | 'start' | 'end'>;
type CountableRun = Pick<RunSummary, 'id' | 'start' | 'end' | 'hasTrack' | 'source' | 'distanceM'>;

// Positive when b is the better copy to count: a track, then Apple, then distance, then id.
function compareCopies(a: CountableRun, b: CountableRun): number {
  return (
    Number(b.hasTrack) - Number(a.hasTrack) ||
    Number(isAppleSource(b.source.bundleId)) - Number(isAppleSource(a.source.bundleId)) ||
    b.distanceM - a.distanceM ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

interface Node<T> {
  readonly run: T;
  readonly start: number;
  readonly end: number;
}

// The copies of one run. lastEnd, lastMiddle: the latest of its members, all a later run is compared
// with
interface Group<T> {
  lastEnd: number;
  lastMiddle: number;
  readonly members: Node<T>[];
}

// Groups the copies of a run (the same run written by two apps): two runs are copies when they share
// more than half of the shorter one's time, and so are copies of copies. groupOf gives the same group
// for every copy. The nodes keep the input order.
//
// Taken by start, a run is a copy of an earlier one when that one ends after the middle of the run, or
// has its own middle after the start of the run. So the latest end and middle of a group say whether
// the run joins it, and no two runs are compared: a crowd at one moment would take forever.
function groupCopies<T extends TimedRun>(runs: readonly T[]) {
  const nodes = runs.map((run): Node<T> => ({
    run,
    start: Date.parse(run.start),
    end: Date.parse(run.end),
  }));
  const groups = new Map<Node<T>, Group<T>>();
  let open: Group<T>[] = [];
  for (const node of [...nodes].sort((a, b) => a.start - b.start)) {
    const { start, end } = node;
    const middle = (start + end) / 2;
    let group: Group<T> = { lastEnd: end, lastMiddle: middle, members: [node] };
    groups.set(node, group);
    // A run without a length shares no time
    if (!(end > start)) continue;
    const others: Group<T>[] = [];
    for (const other of open) {
      if (other.lastEnd <= start) continue;
      if (other.lastEnd > middle || other.lastMiddle > start) group = joined(group, other, groups);
      else others.push(other);
    }
    open = [...others, group];
  }
  const groupOf = (node: Node<T>): Group<T> => groups.get(node) as Group<T>;
  return { nodes, groupOf };
}

// The smaller group moves into the larger one
function joined<T>(a: Group<T>, b: Group<T>, groups: Map<Node<T>, Group<T>>): Group<T> {
  const [small, large] = a.members.length < b.members.length ? [a, b] : [b, a];
  for (const node of small.members) {
    large.members.push(node);
    groups.set(node, large);
  }
  large.lastEnd = Math.max(large.lastEnd, small.lastEnd);
  large.lastMiddle = Math.max(large.lastMiddle, small.lastMiddle);
  return large;
}

// The ids and those of every copy of their runs
export function withCopies(
  runs: readonly TimedRun[],
  ids: ReadonlySet<string>,
): ReadonlySet<string> {
  const { nodes, groupOf } = groupCopies(runs);
  const groups = new Set(nodes.filter((n) => ids.has(n.run.id)).map(groupOf));
  return new Set([...ids, ...nodes.filter((n) => groups.has(groupOf(n))).map((n) => n.run.id)]);
}

// One run per group of copies, in the input order.
export function countedRuns<T extends CountableRun>(runs: readonly T[]): T[] {
  const { nodes, groupOf } = groupCopies(runs);
  const best = new Map<Group<T>, Node<T>>();
  for (const node of nodes) {
    const group = groupOf(node);
    const current = best.get(group);
    if (current === undefined || compareCopies(current.run, node.run) > 0) best.set(group, node);
  }
  return nodes.filter((node) => best.get(groupOf(node)) === node).map((node) => node.run);
}
