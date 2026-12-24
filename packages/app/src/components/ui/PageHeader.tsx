import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { OWN_WORDS } from '../../lib/ownWords';

export const PageHeader = ({
  back,
  title,
  ownWords = false,
  sub,
  action,
}: {
  back: ReactNode;
  title?: string;
  ownWords?: boolean; // the title is Plan Says Run's own, nothing the runner typed
  sub?: string | undefined;
  action?: ReactNode;
}) => (
  <header className={title === undefined ? 'page-header page-header-untitled' : 'page-header'}>
    {back}
    <div className="page-header-text">
      {title !== undefined && (
        <h1 className={ownWords ? `page-title ${OWN_WORDS}` : 'page-title'}>{unbroken(title)}</h1>
      )}
      {sub !== undefined && <p className="page-sub">{unbroken(sub)}</p>}
    </div>
    {action}
  </header>
);
