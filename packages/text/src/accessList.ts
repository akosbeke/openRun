import type { Access, AccessCategory } from './codes.js';

export type Grants = Readonly<Record<AccessCategory, Access>>;

type AccessWords = {
  // In the order to list them
  readonly category: Record<AccessCategory, string>;
  readonly access: Record<Exclude<Access, 'none'>, string>;
  readonly nothing: string;
};

// "Plan: see and change · Runs: see", without what the assistant can't reach
export const accessList =
  ({ category, access, nothing }: AccessWords) =>
  (grants: Grants): string =>
    (Object.keys(category) as AccessCategory[])
      .flatMap((c) => {
        const granted = grants[c];
        return granted === 'none' ? [] : [`${category[c]}: ${access[granted]}`];
      })
      .join(' · ') || nothing;
