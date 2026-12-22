// The shape of a group of entries with any words in it: text typed as its English words becomes
// never, so the type check refuses it. So does a marked text whose mark is any string, as a screen
// could then leave the mark out: its entry has to be typed Rich<'link'>
export type AnyLanguage<T> = T extends string
  ? string extends T
    ? T
    : never
  : T extends { readonly mark: infer Mark; readonly text: infer Words }
    ? string extends Mark
      ? never
      : { readonly mark: Mark; readonly text: AnyLanguage<Words> }
    : T extends (...args: infer Args) => infer Result
      ? (...args: Args) => AnyLanguage<Result>
      : T extends readonly (infer Item)[]
        ? readonly AnyLanguage<Item>[]
        : T extends object
          ? { readonly [K in keyof T]: AnyLanguage<T[K]> }
          : T;
