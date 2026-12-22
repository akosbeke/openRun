import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { focusOn } from '../lib/pageFocus';
import type { RestoreProblem } from '../lib/restore/useRestore';
import { readStorage } from '../lib/storage';
import { Row } from './ui/Row';

const NOTES: Record<RestoreProblem, string> = {
  notExport: "This isn't an openRun export.",
  older: "This file is from an earlier test version of openRun and can't be restored.",
  newer: 'This file is from a newer openRun. Update the app first.',
  failed: "Couldn't restore. Nothing was changed.",
  tooBig: "This file is too big for this browser's storage. Restore it on an iPhone.",
  unreadableHere: "Some stored files can't be read right now. Reopen openRun and try again.",
};

export const restoreNote = (problem: RestoreProblem | undefined): string | undefined =>
  problem === undefined && !readStorage.loaded() ? NOTES.unreadableHere : problem && NOTES[problem];

// The container stays mounted and empty, so a screen reader announces a note when it is filled. A
// note that follows an action can fill off screen, so it is scrolled to
export function StatusNotes({ notes }: { notes: readonly (string | undefined)[] }): ReactNode {
  const container = useRef<HTMLDivElement>(null);
  const text = notes.filter(Boolean).join(' ');
  const lastText = useRef(text);
  useEffect(() => {
    if (text !== '' && text !== lastText.current)
      container.current?.scrollIntoView({ block: 'nearest' });
    lastText.current = text;
  }, [text]);
  return (
    <div ref={container} className="status-notes" role="status">
      {notes.map((note) => note && <p key={note}>{note}</p>)}
    </div>
  );
}

// For the button that opens a sheet. The sheet cannot hand focus back when the button was disabled
// in the meantime
export function useReturnFocus(open: boolean): RefObject<HTMLButtonElement | null> {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open && button.current) focusOn(button.current);
    wasOpen.current = open;
  }, [open]);
  return button;
}

// The button is the control; the input is only found by its name, not tabbed to
export function RestoreRow({
  pick,
  disabled,
  open,
  busy,
  connected,
}: {
  pick: (file: File) => void;
  disabled: boolean;
  open: boolean; // the preview is open
  busy: string | undefined;
  connected: boolean; // a restore would be undone by the server
}): ReactNode {
  const button = useReturnFocus(open);
  const input = useRef<HTMLInputElement>(null);
  const off = disabled || connected || !readStorage.loaded();

  return (
    <>
      <Row
        ref={button}
        title="Restore from a file"
        sub={connected ? 'Disconnect from your server to restore from a file.' : undefined}
        value={busy}
        disabled={off}
        onClick={() => input.current?.click()}
      />
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        aria-label="Restore from a file"
        hidden
        disabled={off}
        onChange={(e) => {
          const [file] = e.target.files ?? [];
          e.target.value = '';
          if (file) pick(file);
        }}
      />
    </>
  );
}
