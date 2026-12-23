import { LANGUAGE_NAMES } from '@openrun/text';
import { choiceName, choosableLanguages, languageOf } from '../lib/language';
import type { LanguageChoice } from '../lib/language';
import { useText } from '../lib/text';
import { ChoiceGroup, ChoiceRow } from '../screens/setup/ChoiceRow';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';

// The app changes behind the sheet with each tap, and so does the sheet
export function LanguageSheet({
  native,
  choice,
  onChange,
  onClose,
}: {
  native: boolean;
  choice: LanguageChoice;
  onChange(choice: LanguageChoice): void;
  onClose(): void;
}) {
  const { settings, shared } = useText();
  const { label, sameAs } = settings.language;
  const device = languageOf('device');
  return (
    <SheetForm
      title={label}
      onClose={onClose}
      actions={
        <Button kind="quiet" onClick={onClose}>
          {shared.done}
        </Button>
      }
    >
      <ChoiceGroup label={label} hideLabel>
        <ChoiceRow
          label={sameAs[native ? 'iPhone' : 'browser']}
          detail={<span lang={device}>{LANGUAGE_NAMES[device]}</span>}
          selected={choice === 'device'}
          onSelect={() => onChange('device')}
        />
        {choosableLanguages().map((language) => (
          <ChoiceRow
            key={language}
            label={choiceName(language)}
            lang={language}
            selected={choice === language}
            onSelect={() => onChange(language)}
          />
        ))}
      </ChoiceGroup>
    </SheetForm>
  );
}
