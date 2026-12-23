import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { textFor } from '@plansays/text';
import { languageOf, loadLanguage, saveLanguage } from '../lib/language';
import type { LanguageChoice } from '../lib/language';
import { handOverLanguage } from '../lib/nativeLanguage';
import { readStorage, writeStorage } from '../lib/storage';
import { LanguageContext, TextContext } from '../lib/text';

// Gives the app its text. Only the text changes with the language, so what is typed or open stays
export function LanguageProvider({
  region,
  children,
}: {
  region: string | undefined;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState(() => loadLanguage(readStorage));
  const language = languageOf(choice);
  const text = useMemo(() => textFor(language, region), [language, region]);
  const setting = useMemo(
    () => ({
      choice,
      locale: region === undefined ? language : `${language}-${region}`,
      choose(next: LanguageChoice) {
        setChoice(next);
        return saveLanguage(writeStorage, next);
      },
    }),
    [choice, language, region],
  );
  // For the voice of a screen reader and the hyphens
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => handOverLanguage(choice, text), [choice, text]);
  return (
    <LanguageContext.Provider value={setting}>
      <TextContext.Provider value={text}>{children}</TextContext.Provider>
    </LanguageContext.Provider>
  );
}
