import type { ReactNode } from 'react';

export const Panel = ({
  title,
  children,
  className,
  label,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
  label?: string;
}) => (
  <section className={className === undefined ? 'panel' : `panel ${className}`} aria-label={label}>
    {title !== undefined && <h2 className="panel-title">{title}</h2>}
    {children}
  </section>
);
