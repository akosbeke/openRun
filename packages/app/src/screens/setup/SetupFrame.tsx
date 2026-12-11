import type { FC, ReactNode } from 'react';

const Icon: FC<{ path: string }> = ({ path }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={path} stroke="currentColor" strokeWidth="1.75" />
  </svg>
);

export const SetupFrame: FC<{
  eyebrow: string;
  title: string;
  why?: string | undefined;
  position: number;
  total: number;
  onBack?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  canContinue: boolean;
  onContinue: () => void;
  continueLabel?: string;
  children?: ReactNode;
}> = ({
  eyebrow,
  title,
  why,
  position,
  total,
  onBack,
  onClose,
  canContinue,
  onContinue,
  continueLabel = 'Continue',
  children,
}) => (
  <div className="setup">
    <div className="setup-bar">
      {onBack ? (
        <button type="button" className="setup-icon" aria-label="Back" onClick={onBack}>
          <Icon path="M15 5l-7 7 7 7" />
        </button>
      ) : (
        <span className="setup-icon" />
      )}
      <div
        className="setup-progress"
        role="progressbar"
        aria-label={`Step ${position} of ${total}`}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={position}
      >
        <div style={{ width: `${(position / total) * 100}%` }} />
      </div>
      {onClose ? (
        <button type="button" className="setup-icon" aria-label="Close" onClick={onClose}>
          <Icon path="M6 6l12 12M18 6L6 18" />
        </button>
      ) : (
        <span className="setup-icon" />
      )}
    </div>
    <div className="setup-head">
      <p className="setup-eyebrow">{eyebrow}</p>
      <h1 className="setup-title">{title}</h1>
      {why !== undefined && <p className="setup-why">{why}</p>}
    </div>
    <div className="setup-body">{children}</div>
    <div className="setup-footer">
      <button type="button" className="setup-continue" disabled={!canContinue} onClick={onContinue}>
        {continueLabel}
      </button>
    </div>
  </div>
);
