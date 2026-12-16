import type { ReactNode } from 'react';
import { useExport } from '../lib/export/useExport';
import type { ExportKind, ExportNote } from '../lib/export/useExport';
import { Group, RowText } from './SettingsRow';

const BUSY = 'Preparing…';
const NOTES: Record<ExportNote, string> = {
  gaps: "Some data couldn't be read and isn't in the file.",
  failed: "Couldn't make the file. Try again, and free up some space if it keeps failing.",
};

const Note = ({ note }: { note: ExportNote | undefined }) =>
  note && (
    <div role="status">
      <p className="settings-note body">{NOTES[note]}</p>
    </div>
  );

type ExportButtonProps = {
  kind: ExportKind;
  state: ReturnType<typeof useExport>;
  children: ReactNode;
};

function ExportButton({ kind, state, children }: ExportButtonProps): ReactNode {
  return (
    <button
      type="button"
      className="settings-row"
      disabled={state.busy !== undefined}
      onClick={() => void state.run(kind)}
    >
      {children}
    </button>
  );
}

export function ExportRows({ version }: { version: string }): ReactNode {
  const state = useExport(version);
  const row = (kind: ExportKind, title: string, value: string) => (
    <ExportButton kind={kind} state={state}>
      <RowText title={title} value={state.busy === kind ? BUSY : value} />
    </ExportButton>
  );
  return (
    <Group label="Your data">
      {row('json', 'Export everything', 'JSON')}
      {row('csv', 'Export runs', 'CSV')}
      <p className="settings-note body">
        The files include your heart rate and training history. They go only where you save them.
      </p>
      <Note note={state.note} />
    </Group>
  );
}

// The first setup step, when the plan can't be read but other data is stored
export function SetupExport({ version }: { version: string }): ReactNode {
  const state = useExport(version);
  return (
    <div>
      <ExportButton kind="json" state={state}>
        <span className="settings-title">
          {state.busy === undefined ? 'Export your data' : BUSY}
        </span>
      </ExportButton>
      <Note note={state.note} />
    </div>
  );
}
