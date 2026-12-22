// The forms a language tells apart: English has one and other, Polish also few and many
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { readonly other: string };

export type Plural = (n: number, forms: PluralForms) => string;

export function pluralIn(locale: string): Plural {
  const rules = new Intl.PluralRules(locale);
  return (n, forms) => forms[rules.select(n)] ?? forms.other;
}
