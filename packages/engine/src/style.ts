import type { PlanRequest, Reason, Style, StyleBasis } from './types.js';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type StyleInput = DistributiveOmit<PlanRequest, 'style'>;

const COMFORTABLE: Style = { volume: 'steady', difficulty: 'comfortable' };
const BALANCED: Style = { volume: 'progressive', difficulty: 'balanced' };
const CHALLENGING: Style = { volume: 'progressive', difficulty: 'challenging' };

function pick(style: Style, basis: StyleBasis): { style: Style; reason: Reason } {
  return { style, reason: { code: 'STYLE_RECOMMENDED', params: { basis } } };
}

// First matching rule wins: plan kind, newer runner (level 1-2), injury history, then level 3 or 4-5
export function recommendStyle(input: StyleInput): { style: Style; reason: Reason } {
  const { level, injuryHistory } = input.runner;
  if (input.kind === 'runWalk') return pick(COMFORTABLE, 'runWalk');
  if (input.kind === 'recovery') return pick(COMFORTABLE, 'recovery');
  if (level <= 2) return pick(COMFORTABLE, 'newer');
  if (injuryHistory) return pick(COMFORTABLE, 'injury');
  if (level === 3) return pick(BALANCED, 'regular');
  return pick(CHALLENGING, 'experienced');
}
