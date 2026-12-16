import { useEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { RestoreProblem } from '../lib/restore/useRestore';
import { readStorage } from '../lib/storage';
import { Chevron, RowText } from './SettingsRow';

const NOTES: Record<RestoreProblem, string> = {
  notExport: "This isn't an openRun export.",
  newer: 'This file is from a newer openRun. Update the app first.',
  failed: "Couldn't restore. Nothing was changed.",
  tooBig: "This file is too big for this browser's storage. Restore it on an iPhone.",
  unreadableHere: "Some stored files can't be read right now. Reopen openRun and try again.",
};

export const restoreNote = (problem: RestoreProblem | undefined): string | undefined =>
  problem === undefined && !readStorage.loaded() ? NOTES.unreadableHere : problem && NOTES[problem];

// The container stays mounted and empty, so a screen reader announces a note when it is filled
export const StatusNotes = ({ notes }: { notes: readonly (string | undefined)[] }): ReactNode => (
  <div role="status">
    {notes.map(
      (note) =>
        note && (
          <p key={note} className="settings-note body">
            {note}
          </p>
        ),
    )}
  </div>
);

// For the button that opens a sheet. The sheet cannot hand focus back when the button was disabled or,
// as in Safari, not focused by the tap
export function useReturnFocus(open: boolean): RefObject<HTMLButtonElement | null> {
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    if (wasOpen.current && !open) button.current?.focus();
    wasOpen.current = open;
  }, [open]);
  return button;
}

type PickerProps = {
  pick: (file: File) => void;
  disabled: boolean;
  open: boolean; // the preview is open
  children: ReactNode;
};

// The button is the control; the input is only found by its name, not tabbed to
export function RestorePicker({ pick, disabled, open, children }: PickerProps): ReactNode {
  const button = useReturnFocus(open);
  const input = useRef<HTMLInputElement>(null);
  const unreadable = !readStorage.loaded();

  return (
    <>
      <button
        ref={button}
        type="button"
        className="settings-row"
        disabled={disabled || unreadable}
        onClick={() => input.current?.click()}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        aria-label="Restore from a file"
        hidden
        disabled={disabled || unreadable}
        onChange={(e) => {
          const [file] = e.target.files ?? [];
          e.target.value = '';
          if (file) pick(file);
        }}
      />
    </>
  );
}

export function RestoreRow({
  busy,
  ...props
}: Omit<PickerProps, 'children'> & { busy: string | undefined }): ReactNode {
  return (
    <RestorePicker {...props}>
      <RowText title="Restore from a file" value={busy ?? ''} />
      <Chevron />
    </RestorePicker>
  );
}
