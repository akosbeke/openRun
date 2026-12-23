import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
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
        <h2 className="sheet-title">{unbroken(title)}</h2>
        {sub !== undefined && <p className="sheet-sub">{unbroken(sub)}</p>}
      </header>
      {children}
      {error !== undefined && (
        <p role="alert" className="sheet-message">
          {unbroken(error)}
        </p>
      )}
      {actions !== null && <div className="sheet-actions">{actions}</div>}
    </div>
  </Sheet>
);
