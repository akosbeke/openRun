import { isAppleSource } from './activity.js';
import type { RunSummary } from './types.js';

type TimedRun = Pick<RunSummary, 'id' | 'start' | 'end'>;
type CountableRun = Pick<RunSummary, 'id' | 'start' | 'end' | 'hasTrack' | 'source' | 'distanceM'>;

interface Span {
  readonly start: number;
  readonly end: number;
}

// Two runs are copies of one when they share more than half of the shorter one's time.
function overlaps(a: Span, b: Span): boolean {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return shared > Math.min(a.end - a.start, b.end - b.start) / 2;
}

// Positive when b is the better copy to count: a track, then Apple, then distance, then id.
function compareCopies(a: CountableRun, b: CountableRun): number {
  return (
    Number(b.hasTrack) - Number(a.hasTrack) ||
    Number(isAppleSource(b.source.bundleId)) - Number(isAppleSource(a.source.bundleId)) ||
    b.distanceM - a.distanceM ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

// Groups overlapping copies (the same run written by two apps): root gives the same node for every
// copy of a run. The nodes keep the input order.
function groupCopies<T extends TimedRun>(runs: readonly T[]) {
  const nodes = runs.map((run) => ({
    run,
    start: Date.parse(run.start),
    end: Date.parse(run.end),
  }));
  type Node = (typeof nodes)[number];
  const parent = new Map<Node, Node>();
  const root = (node: Node): Node => {
    const up = parent.get(node);
    if (up === undefined) return node;
    const top = root(up);
    parent.set(node, top);
    return top;
  };

  let open: Node[] = [];
  for (const node of [...nodes].sort((a, b) => a.start - b.start)) {
    open = open.filter((other) => other.end > node.start);
    for (const other of open) {
      if (overlaps(node, other) && root(node) !== root(other)) parent.set(root(node), root(other));
    }
    open.push(node);
  }
  return { nodes, root };
}

// The ids and those of every copy of their runs
export function withCopies(
  runs: readonly TimedRun[],
  ids: ReadonlySet<string>,
): ReadonlySet<string> {
  const { nodes, root } = groupCopies(runs);
  const groups = new Set(nodes.filter((n) => ids.has(n.run.id)).map(root));
  return new Set([...ids, ...nodes.filter((n) => groups.has(root(n))).map((n) => n.run.id)]);
}

// One run per group of copies, in the input order.
export function countedRuns<T extends CountableRun>(runs: readonly T[]): T[] {
  const { nodes, root } = groupCopies(runs);
  type Node = (typeof nodes)[number];
  const best = new Map<Node, Node>();
  for (const node of nodes) {
    const group = root(node);
    const current = best.get(group);
    if (current === undefined || compareCopies(current.run, node.run) > 0) best.set(group, node);
  }
  return nodes.filter((node) => best.get(root(node)) === node).map((node) => node.run);
}
