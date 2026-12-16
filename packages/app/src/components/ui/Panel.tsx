import type { ReactNode } from 'react';

export const Panel = ({
  title,
  children,
  label,
}: {
  title?: string;
  children: ReactNode;
  label?: string;
}) => (
  <section className="panel" aria-label={label}>
    {title !== undefined && <h2 className="panel-title">{title}</h2>}
    {children}
  </section>
);
