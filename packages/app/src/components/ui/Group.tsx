import { useId } from 'react';
import type { ReactNode } from 'react';
import { unbroken } from '@plansays/text';
import { Panel } from './Panel';

export function Group({
  label,
  note,
  noteId,
  noteLive = false,
  children,
}: {
  label?: string | undefined;
  note?: string | undefined;
  noteId?: string; // for a control the note describes
  noteLive?: boolean; // a screen reader announces the note when it changes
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
      {note !== undefined && (
        <p className="group-note" id={noteId} role={noteLive ? 'status' : undefined}>
          {unbroken(note)}
        </p>
      )}
    </section>
  );
}
