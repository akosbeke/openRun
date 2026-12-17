import type { FC, ReactNode } from 'react';

// A message that comes and goes with an answer. It is on the page before its text, as screen readers
// announce a change in a region they know, not a new region
export const Hint: FC<{ children: ReactNode }> = ({ children }) => (
  <p role="status" className="setup-hint">
    {children}
  </p>
);
