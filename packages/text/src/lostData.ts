import type { LostData } from './codes.js';

// How many of each kind can't be read
export type LostCounts = Readonly<Partial<Record<LostData, number>>>;

// The kinds in the order of names, each name once, as two kinds can share one
export function lostNames(names: Record<LostData, (n: number) => string>, counts: LostCounts) {
  const said = (Object.keys(names) as LostData[]).flatMap((kind) => {
    const n = counts[kind];
    return n === undefined ? [] : names[kind](n);
  });
  return [...new Set(said)].join(', ');
}
