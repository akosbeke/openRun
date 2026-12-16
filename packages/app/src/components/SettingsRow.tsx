import type { ReactNode } from 'react';

export const Chevron = () => (
  <svg
    className="settings-chevron"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    aria-hidden="true"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

// The space keeps title and value apart in the accessible name; flex layout hides it
export const RowText = ({ title, value }: { title: string; value: string }) => (
  <>
    <span className="settings-title">{title}</span> <span className="settings-value">{value}</span>
  </>
);

export const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className="settings-group">
    <h2 className="settings-label">{label}</h2>
    {children}
  </section>
);
