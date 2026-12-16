import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { localToday } from '../lib/dates';
import { collectExport, hasOtherData } from '../lib/export/collect';
import { useExport } from '../lib/export/useExport';
import type { ExportKind, ExportNote } from '../lib/export/useExport';
import { useRestore } from '../lib/restore/useRestore';
import { readStorage } from '../lib/storage';
import { RestoreFile, RestoreRow } from './RestoreRow';
import { RestoreSheet } from './RestoreSheet';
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

// The preview of a restore, with the export that keeps what is here
function RestorePreview({
  restore,
  exporter,
}: {
  restore: ReturnType<typeof useRestore>;
  exporter: ReturnType<typeof useExport>;
}): ReactNode {
  const { summary } = restore;
  const canExport = useMemo(() => {
    if (summary === undefined) return false;
    const snapshot = collectExport(readStorage, localToday(new Date()));
    return snapshot.training !== null || hasOtherData(snapshot);
  }, [summary]);
  if (summary === undefined) return null;
  return (
    <RestoreSheet
      summary={summary}
      restoring={restore.phase === 'restoring'}
      exporting={exporter.busy !== undefined}
      exportNote={exporter.note && NOTES[exporter.note]}
      canExport={canExport}
      onExport={() => void exporter.run('json')}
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
      <p className="settings-note body">
        The files include your heart rate and training history. They go only where you save them.
      </p>
      <RestoreRow
        pick={(file) => void restore.pick(file)}
        problem={restore.problem}
        disabled={locked || state.busy !== undefined}
        busy={RESTORE_BUSY[restore.phase]}
      />
      <Note note={restore.summary === undefined ? state.note : undefined} />
      <RestorePreview restore={restore} exporter={state} />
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

// The first setup step, when there is no plan
export function SetupRestore({ version }: { version: string }): ReactNode {
  const exporter = useExport(version);
  const restore = useRestore();
  const { phase } = restore;
  return (
    <div>
      <RestoreFile
        pick={(file) => void restore.pick(file)}
        problem={restore.problem}
        disabled={phase !== 'idle' || exporter.busy !== undefined}
      >
        <span className="settings-title">{RESTORE_BUSY[phase] ?? 'Restore from a file'}</span>
      </RestoreFile>
      <RestorePreview restore={restore} exporter={exporter} />
    </div>
  );
}
