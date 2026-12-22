import { useId } from 'react';
import type { CSSProperties, FC, ReactNode } from 'react';

export type ChoiceVariant = 'line' | 'chip';

export const ChoiceRow: FC<{
  label: string;
  // Of the label, when it is not that of the app
  lang?: string;
  detail?: string | undefined;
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
      label
    ) : (
      <>
        <span className="choice-dot" aria-hidden="true" />
        <span className="choice-text">
          <span className="choice-label">
            {label}
            {tag !== undefined && (
              <>
                {' '}
                <span className="choice-tag">{tag}</span>
              </>
            )}
          </span>
          {detail !== undefined && <span className="choice-detail">{detail}</span>}
        </span>
      </>
    )}
  </button>
);

// A labelled set of choices: a list of rows, or a grid of chips when columns is given. hideLabel: the
// title of the page says it already, so only screen readers get the label
export const ChoiceGroup: FC<{
  label: string;
  columns?: number;
  hideLabel?: boolean;
  children: ReactNode;
}> = ({ label, columns, hideLabel = false, children }) => {
  const id = useId();
  return (
    <div className="setup-field" role="group" aria-labelledby={id}>
      <span id={id} className={hideLabel ? 'visually-hidden' : 'setup-label'}>
        {label}
      </span>
      {columns === undefined ? (
        <div className="choice-list">{children}</div>
      ) : (
        <div className="choice-grid" style={{ '--columns': columns } as CSSProperties}>
          {children}
        </div>
      )}
    </div>
  );
};
