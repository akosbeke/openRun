import { useId } from 'react';
import type { FC, ReactNode } from 'react';
import { unbroken } from '@openrun/text';
import { OWN_WORDS } from '../../lib/ownWords';

export type ChoiceVariant = 'line' | 'chip';

export const ChoiceRow: FC<{
  label: string;
  // Of the label, when it is not that of the app
  lang?: string;
  detail?: ReactNode;
  tag?: string | undefined;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  variant?: ChoiceVariant;
}> = ({ label, lang, detail, tag, selected, disabled = false, onSelect, variant = 'line' }) => (
  <button
    type="button"
    lang={lang}
    className={`choice choice-${variant}`}
    aria-pressed={selected}
    disabled={disabled}
    onClick={onSelect}
  >
    {variant === 'chip' ? (
      unbroken(label)
    ) : (
      <>
        <span className="choice-dot" aria-hidden="true" />
        <span className="choice-text">
          <span className={`choice-label ${OWN_WORDS}`}>
            {unbroken(label)}
            {tag !== undefined && (
              <>
                {' '}
                <span className="choice-tag">{tag}</span>
              </>
            )}
          </span>
          {detail !== undefined && (
            <span className="choice-detail">
              {typeof detail === 'string' ? unbroken(detail) : detail}
            </span>
          )}
        </span>
      </>
    )}
  </button>
);

// A labelled set of choices: a list of rows, or chips beside each other. hideLabel: the title of
// the page says it already, so only screen readers get the label
export const ChoiceGroup: FC<{
  label: string;
  chips?: boolean;
  hideLabel?: boolean;
  children: ReactNode;
}> = ({ label, chips = false, hideLabel = false, children }) => {
  const id = useId();
  return (
    <div className="setup-field" role="group" aria-labelledby={id}>
      <span id={id} className={hideLabel ? 'visually-hidden' : 'setup-label'}>
        {label}
      </span>
      <div className={chips ? 'choice-chips' : 'choice-list'}>{children}</div>
    </div>
  );
};
