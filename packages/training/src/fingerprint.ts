import type { Plan } from '@plansays/engine';
import type { TrainingDocument } from './document.js';
import type { ChainState } from './plan.js';

// JSON with every object's keys sorted and undefined fields left out, so equal values give equal text
function canonical(v: unknown): string {
  if (Array.isArray(v))
    return `[${v.map((x) => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
  if (typeof v === 'object' && v !== null) {
    const fields = Object.keys(v)
      .sort()
      .flatMap((k) => {
        const x = (v as Record<string, unknown>)[k];
        return x === undefined ? [] : [`${JSON.stringify(k)}:${canonical(x)}`];
      });
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(v);
}

// 64-bit FNV-1a of the UTF-8 bytes, in four 16-bit limbs so every product stays exact
export function fnv1a64(s: string): string {
  let [h0, h1, h2, h3] = [0x2325, 0x8422, 0x9ce4, 0xcbf2];
  for (const byte of new TextEncoder().encode(s)) {
    h0 ^= byte;
    // Times the prime 2^40 + 0x1b3
    const t0 = h0 * 0x1b3;
    let t1 = h1 * 0x1b3;
    let t2 = h2 * 0x1b3 + (h0 << 8);
    const t3 = h3 * 0x1b3 + (h1 << 8);
    t1 += t0 >>> 16;
    t2 += t1 >>> 16;
    h0 = t0 & 0xffff;
    h1 = t1 & 0xffff;
    h2 = t2 & 0xffff;
    h3 = (t3 + (t2 >>> 16)) & 0xffff;
  }
  return [h3, h2, h1, h0].map((h) => h.toString(16).padStart(4, '0')).join('');
}

// Equal for values that JSON stores as equal
export const contentHash = (v: unknown): string => fnv1a64(canonical(v));

// A phone and a server on different versions make the same training with another version in it
const unversioned = (plan: Plan) => ({ ...plan, engineVersion: undefined });

// Why a plan could not be made is left out: it is worked out again, and a phone and a server on
// different versions can word it with different codes
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const hashed = ({ current, next, nextError, extendError, ...rest }: ChainState) => ({
  ...rest,
  current: {
    ...current,
    plan: unversioned(current.plan),
    history: current.history.map((e) => ({ ...e, before: unversioned(e.before) })),
  },
  next: next && { ...next, plan: unversioned(next.plan) },
});

// The plan state only: runs, activities, settings and the fitness log can change in between
// without a previewed plan change needing a re-check
export const fingerprint = (doc: TrainingDocument): string =>
  contentHash(doc.chain ? hashed(doc.chain) : null);
