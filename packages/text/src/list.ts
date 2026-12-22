export type List = (items: readonly string[]) => string;

// "a, b and c", with the word and the commas of the language
export function listIn(locale: string): List {
  const format = new Intl.ListFormat(locale, { type: 'conjunction' });
  return (items) => format.format(items);
}
