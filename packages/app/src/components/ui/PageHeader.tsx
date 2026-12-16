import type { ReactNode } from 'react';

export const PageHeader = ({
  back,
  title,
  sub,
  action,
}: {
  back: ReactNode;
  title?: string;
  sub?: string;
  action?: ReactNode;
}) => (
  <header className={title === undefined ? 'page-header page-header-untitled' : 'page-header'}>
    {back}
    <div className="page-header-text">
      {title !== undefined && <h1 className="page-title">{title}</h1>}
      {sub !== undefined && <p className="page-sub">{sub}</p>}
    </div>
    {action}
  </header>
);
