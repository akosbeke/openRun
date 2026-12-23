export type Language = 'en' | 'hu' | 'de';

// What runners can choose. German joins once a native speaker has reviewed it
export const OFFERED: readonly Language[] = ['en', 'hu'];

// Each in its own language, so that a runner finds it whatever the app speaks now
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  hu: 'Magyar',
  de: 'Deutsch',
};

// preferred: language tags such as "hu-RO", the most wanted first
export function pickLanguage(preferred: readonly string[]): Language {
  for (const tag of preferred) {
    const [language] = tag.toLowerCase().split(/[-_]/);
    const offered = OFFERED.find((l) => l === language);
    if (offered) return offered;
  }
  return 'en';
}
