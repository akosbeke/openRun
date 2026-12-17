import { useId } from 'react';
import type { ReactNode } from 'react';
import { Panel } from './Panel';

export function Group({
  label,
  note,
  children,
}: {
  label: string;
  note?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="group" aria-labelledby={id}>
      <h2 className="group-label" id={id}>
        {label}
      </h2>
      <Panel>{children}</Panel>
      {note !== undefined && <p className="group-note">{note}</p>}
    </section>
  );
}
