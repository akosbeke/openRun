import { useRef } from 'react';
import type { ReactNode } from 'react';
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

type PickerProps = {
  pick: (file: File) => void;
  problem: RestoreProblem | undefined;
  disabled: boolean;
  children: ReactNode;
};

// The button is the control; the input is only found by its name, not tabbed to
export function RestoreFile({ pick, problem, disabled, children }: PickerProps): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const unreadable = !readStorage.loaded();
  const shown = problem ?? (unreadable ? 'unreadableHere' : undefined);
  return (
    <>
      <button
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
      {shown && (
        <div role="status">
          <p className="settings-note body">{NOTES[shown]}</p>
        </div>
      )}
    </>
  );
}

export function RestoreRow({
  busy,
  ...props
}: Omit<PickerProps, 'children'> & { busy: string | undefined }): ReactNode {
  return (
    <RestoreFile {...props}>
      <RowText title="Restore from a file" value={busy ?? ''} />
      <Chevron />
    </RestoreFile>
  );
}
