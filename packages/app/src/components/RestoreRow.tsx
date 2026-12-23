import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { ExportNote, RestoreProblem, Text } from '@plansays/text';
import { focusOn } from '../lib/pageFocus';
import { readStorage } from '../lib/storage';
import { useText } from '../lib/text';
import { Row } from './ui/Row';

// code: which note it is, whatever its words
type StatusNote = { readonly code: RestoreProblem | ExportNote; readonly text: string };

export const restoreNote = (
  problem: RestoreProblem | undefined,
  { data }: Text,
): StatusNote | undefined => {
  const code = problem ?? (readStorage.loaded() ? undefined : 'unreadableHere');
  return code && { code, text: data.restore.problem[code] };
};

export const exportNote = (code: ExportNote | undefined, { data }: Text): StatusNote | undefined =>
  code && { code, text: data.exports.problem[code] };

// The container stays mounted and empty, so a screen reader announces a note when it is filled. A
// note that follows an action can fill off screen, so it is scrolled to
export function StatusNotes({ notes }: { notes: readonly (StatusNote | undefined)[] }): ReactNode {
  const container = useRef<HTMLDivElement>(null);
  const codes = notes.flatMap((note) => note?.code ?? []).join(' ');
  const lastCodes = useRef(codes);
  useEffect(() => {
    if (codes !== '' && codes !== lastCodes.current)
      container.current?.scrollIntoView({ block: 'nearest' });
    lastCodes.current = codes;
  }, [codes]);
  return (
    <div ref={container} className="status-notes" role="status">
      {notes.map((note, i) => note && <p key={i}>{note.text}</p>)}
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
  const words = useText().data.restore;
  const button = useReturnFocus(open);
  const input = useRef<HTMLInputElement>(null);
  const off = disabled || connected || !readStorage.loaded();

  return (
    <>
      <Row
        ref={button}
        title={words.title}
        ownWords
        sub={connected ? words.disconnectFirst : undefined}
        value={busy}
        disabled={off}
        onClick={() => input.current?.click()}
      />
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        aria-label={words.title}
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
