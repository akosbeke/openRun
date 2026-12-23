import { useId } from 'react';
import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { Panel } from './Panel';

export function Group({
  label,
  note,
  children,
}: {
  label?: string | undefined;
  note?: string | undefined;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="group" aria-labelledby={label === undefined ? undefined : id}>
      {label !== undefined && (
        <h2 className="group-label" id={id}>
          {label}
        </h2>
      )}
      <Panel>{children}</Panel>
      {note !== undefined && <p className="group-note">{unbroken(note)}</p>}
    </section>
  );
}
