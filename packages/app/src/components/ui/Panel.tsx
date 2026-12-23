import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { Icon } from './Icon';

export const Panel = ({
  title,
  href,
  children,
  label,
}: {
  title?: string;
  href?: string;
  children: ReactNode;
  label?: string;
}) => (
  <section className="panel" aria-label={label}>
    {title !== undefined && (
      <h2 className="panel-title">
        {href === undefined ? (
          unbroken(title)
        ) : (
          <a className="panel-link" href={href}>
            {unbroken(title)}
            <Icon name="chevron" size={20} />
          </a>
        )}
      </h2>
    )}
    {children}
  </section>
);
