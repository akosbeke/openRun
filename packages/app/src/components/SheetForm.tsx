import type { ReactNode } from 'react';
import { Sheet } from './Sheet';

// onClose: undefined while the sheet cannot be closed
export const SheetForm = ({
  title,
  sub,
  onClose,
  error,
  actions,
  children,
}: {
  title: string;
  sub?: string;
  onClose: (() => void) | undefined;
  error?: string | undefined;
  actions: ReactNode;
  children?: ReactNode;
}) => (
  <Sheet title={title} onClose={onClose}>
    <div className="sheet-form">
      <header>
        <h2 className="sheet-title">{title}</h2>
        {sub !== undefined && <p className="sheet-sub">{sub}</p>}
      </header>
      {children}
      {error !== undefined && (
        <p role="alert" className="sheet-message">
          {error}
        </p>
      )}
      {actions !== null && <div className="sheet-actions">{actions}</div>}
    </div>
  </Sheet>
);
