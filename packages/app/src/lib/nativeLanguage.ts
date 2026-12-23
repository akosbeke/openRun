import { Capacitor } from '@capacitor/core';
import { AppSettings } from '@plansays/capacitor-watch';
import type { Language, Text } from '@plansays/text';
import type { LanguageChoice } from './language';

// iOS writes the day and the time itself, as it posts the notification while the app may not run.
// timeFormat: as format.timeOfDay
export const FORMATS: Record<Language, { dayFormat: string; timeFormat: string }> = {
  en: { dayFormat: 'EEEE d MMMM', timeFormat: 'HH:mm' },
  hu: { dayFormat: 'MMMM d., EEEE', timeFormat: 'H:mm' },
  de: { dayFormat: 'EEEE, d. MMMM', timeFormat: 'HH:mm' },
};

// Gives iOS the words it needs before the app runs, or without it
export function handOverLanguage(choice: LanguageChoice, text: Text): void {
  if (!Capacitor.isNativePlatform()) return;
  const { title, body } = text.health.notification.missedRuns;
  AppSettings.setLanguage({
    language: text.language,
    ...(choice !== 'device' && { chosen: choice }),
    missedRuns: { title, body: body('{time}', '{day}'), ...FORMATS[text.language] },
  }).catch((e: unknown) => console.error('Could not give iOS the language', e));
}
