import type { ReactNode } from 'react';
import { useExport } from '../lib/export/useExport';
import type { ExportKind, ExportNote } from '../lib/export/useExport';
import { Group, RowText } from './SettingsRow';

const BUSY = 'Preparing…';
const NOTES: Record<ExportNote, string> = {
  gaps: "Some data couldn't be read and isn't in the file.",
  failed: "Couldn't make the file. Free up some space and try again.",
};

const Note = ({ note }: { note: ExportNote | undefined }) =>
  note && (
    <div role="status">
      <p className="settings-note body">{NOTES[note]}</p>
    </div>
  );

export function ExportRows({ version }: { version: string }): ReactNode {
  const { busy, note, run } = useExport(version);
  const row = (kind: ExportKind, title: string, value: string) => (
    <button
      type="button"
      className="settings-row"
      disabled={busy !== undefined}
      onClick={() => void run(kind)}
    >
      <RowText title={title} value={busy === kind ? BUSY : value} />
    </button>
  );
  return (
    <Group label="Your data">
      {row('json', 'Export everything', 'JSON')}
      {row('csv', 'Export runs', 'CSV')}
      <p className="settings-note body">
        The files include your heart rate and training history. They go only where you save them.
      </p>
      <Note note={note} />
    </Group>
  );
}

// The first setup step, when the plan can't be read but other data is stored
export function SetupExport({ version }: { version: string }): ReactNode {
  const { busy, note, run } = useExport(version);
  return (
    <div>
      <button
        type="button"
        className="settings-row"
        disabled={busy !== undefined}
        onClick={() => void run('json')}
      >
        <span className="settings-title">{busy === undefined ? 'Export your data' : BUSY}</span>
      </button>
      <Note note={note} />
    </div>
  );
}
