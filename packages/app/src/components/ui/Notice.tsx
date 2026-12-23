import type { ReactNode } from 'react';
import { unbrokenNode } from '../../lib/unbroken';

export const Notice = ({
  text,
  label,
  role,
  children,
}: {
  text?: ReactNode;
  label?: string;
  role?: 'status' | 'alert';
  children?: ReactNode;
}) => (
  <section className="panel notice" role={role} aria-label={label}>
    {text !== undefined && <div className="notice-text">{unbrokenNode(text)}</div>}
    {children !== undefined && <div className="notice-actions">{children}</div>}
  </section>
);
