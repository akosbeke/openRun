// The shape of a group of entries with any words in it: text typed as its English words becomes
// never, so the type check refuses it. Rich text and measures keep their types
export type AnyLanguage<T> = T extends string
  ? string extends T
    ? T
    : never
  : T extends (...args: infer Args) => infer Result
    ? (...args: Args) => AnyLanguage<Result>
    : T extends readonly unknown[]
      ? T
      : T extends object
        ? { readonly [K in keyof T]: AnyLanguage<T[K]> }
        : T;
