import { reasonText } from './en/reasons.js';
import { runName } from './en/runNames.js';

// The region will decide number formats; English wording does not depend on it
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function english(region?: string) {
  return { runName, reason: reasonText };
}

export type Text = ReturnType<typeof english>;

const LANGUAGES = { en: english };

export function textFor(language: keyof typeof LANGUAGES, region?: string): Text {
  return LANGUAGES[language](region);
}
