import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { localToday } from '../lib/dates';
import { collectExport, hasOtherData } from '../lib/export/collect';
import { useExport } from '../lib/export/useExport';
import type { ExportKind, ExportNote } from '../lib/export/useExport';
import type { RestoreSummary } from '../lib/restore/merge';
import { useRestore } from '../lib/restore/useRestore';
import { readStorage } from '../lib/storage';
import { RestoreFile, RestoreRow, StatusNotes, restoreNote } from './RestoreRow';
import { RestoreSheet } from './RestoreSheet';
import { Chevron, Group, RowText } from './SettingsRow';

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
  locked?: boolean; // a restore is running
  children: ReactNode;
};

function ExportButton({ kind, state, locked = false, children }: ExportButtonProps): ReactNode {
  return (
    <button
      type="button"
      className="settings-row"
      disabled={locked || state.busy !== undefined}
      onClick={() => void state.run(kind)}
    >
      {children}
    </button>
  );
}

const RESTORE_BUSY: Partial<Record<ReturnType<typeof useRestore>['phase'], string>> = {
  reading: 'Reading…',
  restoring: 'Restoring…',
};

// The preview of a restore, with the export that keeps what is here. Mounted only while it is open,
// so each opening starts without the last one's state
function RestorePreview({
  summary,
  restore,
  exporter,
}: {
  summary: RestoreSummary;
  restore: ReturnType<typeof useRestore>;
  exporter: ReturnType<typeof useExport>;
}): ReactNode {
  // An export note from before the sheet opened is not about this sheet
  const [exported, setExported] = useState(false);
  const canExport = useMemo(() => {
    const snapshot = collectExport(readStorage, localToday(new Date()));
    return snapshot.training !== null || hasOtherData(snapshot);
  }, []);
  return (
    <RestoreSheet
      summary={summary}
      restoring={restore.phase === 'restoring'}
      exporting={exporter.busy !== undefined}
      exportNote={exported && exporter.note ? NOTES[exporter.note] : undefined}
      canExport={canExport}
      onExport={() => {
        setExported(true);
        void exporter.run('json');
      }}
      onRestore={() => void restore.confirm()}
      onCancel={restore.cancel}
    />
  );
}

export function ExportRows({ version }: { version: string }): ReactNode {
  const state = useExport(version);
  const restore = useRestore();
  const locked = restore.phase !== 'idle';
  const row = (kind: ExportKind, title: string, value: string) => (
    <ExportButton kind={kind} state={state} locked={locked}>
      <RowText title={title} value={state.busy === kind ? BUSY : value} />
    </ExportButton>
  );
  return (
    <Group label="Your data">
      {row('json', 'Export everything', 'JSON')}
      {row('csv', 'Export runs', 'CSV')}
      <RestoreRow
        pick={(file) => void restore.pick(file)}
        disabled={locked || state.busy !== undefined}
        open={restore.summary !== undefined}
        busy={RESTORE_BUSY[restore.phase]}
      />
      <p className="settings-note body">
        The files include your heart rate and training history. They go only where you save them.
      </p>
      <StatusNotes
        notes={[
          restoreNote(restore.problem),
          restore.summary === undefined && state.note ? NOTES[state.note] : undefined,
        ]}
      />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={state} />
      )}
    </Group>
  );
}

// The first setup step, when the plan can't be read but other data is stored
function SetupExport({ version, locked }: { version: string; locked: boolean }): ReactNode {
  const state = useExport(version);
  return (
    <div>
      <ExportButton kind="json" state={state} locked={locked}>
        <span className="settings-title">
          {state.busy === undefined ? 'Export your data' : BUSY}
        </span>
      </ExportButton>
      <Note note={state.note} />
    </div>
  );
}

// The first setup step, when there is no plan
function SetupRestore({
  version,
  restore,
}: {
  version: string;
  restore: ReturnType<typeof useRestore>;
}): ReactNode {
  const exporter = useExport(version);
  return (
    <div>
      <RestoreFile
        pick={(file) => void restore.pick(file)}
        disabled={restore.phase !== 'idle' || exporter.busy !== undefined}
        open={restore.summary !== undefined}
      >
        <span className="settings-title">
          {RESTORE_BUSY[restore.phase] ?? 'Restore from a file'}
        </span>
        <Chevron />
      </RestoreFile>
      <StatusNotes notes={[restoreNote(restore.problem)]} />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={exporter} />
      )}
    </div>
  );
}

// Export and restore share their busy state, so each waits for the other
export function SetupData({
  version,
  exportable,
}: {
  version: string;
  exportable: boolean;
}): ReactNode {
  const restore = useRestore();
  return (
    <>
      {exportable && <SetupExport version={version} locked={restore.phase !== 'idle'} />}
      <SetupRestore version={version} restore={restore} />
    </>
  );
}
