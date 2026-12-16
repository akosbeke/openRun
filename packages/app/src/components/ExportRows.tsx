import type { ReactNode } from 'react';
import { useExport } from '../lib/export/useExport';
import type { ExportKind, ExportNote } from '../lib/export/useExport';
import { EXPORT_NOTES, useSheetExport } from '../lib/export/useSheetExport';
import type { Exporter } from '../lib/export/useSheetExport';
import type { RestoreSummary } from '../lib/restore/merge';
import { useRestore } from '../lib/restore/useRestore';
import { useWipe } from '../lib/wipe/useWipe';
import { DeleteRow } from './DeleteRow';
import { RestorePicker, RestoreRow, StatusNotes, restoreNote } from './RestoreRow';
import { RestoreSheet } from './RestoreSheet';
import { Chevron, Group, RowText } from './SettingsRow';

type Restore = ReturnType<typeof useRestore>;

const BUSY = 'Preparing…';

const Note = ({ note }: { note: ExportNote | undefined }) =>
  note && (
    <div role="status">
      <p className="settings-note body">{EXPORT_NOTES[note]}</p>
    </div>
  );

type ExportButtonProps = {
  kind: ExportKind;
  state: Exporter;
  locked?: boolean; // a restore or delete is running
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

const RESTORE_BUSY: Partial<Record<Restore['phase'], string>> = {
  reading: 'Reading…',
  restoring: 'Restoring…',
};

// The preview of a restore, with the export that keeps what is here
function RestorePreview({
  summary,
  restore,
  exporter,
}: {
  summary: RestoreSummary;
  restore: Restore;
  exporter: Exporter;
}): ReactNode {
  return (
    <RestoreSheet
      summary={summary}
      restoring={restore.phase === 'restoring'}
      {...useSheetExport(exporter)}
      onRestore={() => void restore.confirm()}
      onCancel={restore.cancel}
    />
  );
}

export function ExportRows({ version }: { version: string }): ReactNode {
  const state = useExport(version);
  const restore = useRestore();
  const wipe = useWipe();
  const restoring = restore.phase !== 'idle';
  const locked = restoring || wipe.phase === 'deleting';
  const sheetOpen = restore.summary !== undefined || wipe.phase !== 'closed';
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
      <DeleteRow wipe={wipe} exporter={state} disabled={restoring || state.busy !== undefined} />
      <p className="settings-note body">
        The files include your heart rate and training history. They go only where you save them.
      </p>
      <StatusNotes
        notes={[
          restoreNote(restore.problem),
          !sheetOpen && state.note ? EXPORT_NOTES[state.note] : undefined,
        ]}
      />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={state} />
      )}
    </Group>
  );
}

// The first setup step, when the plan can't be read but other data is stored
function SetupExport({
  state,
  locked,
  sheetOpen,
}: {
  state: Exporter;
  locked: boolean;
  sheetOpen: boolean; // it shows the note of its own export
}): ReactNode {
  return (
    <div>
      <ExportButton kind="json" state={state} locked={locked}>
        <span className="settings-title">
          {state.busy === undefined ? 'Export your data' : BUSY}
        </span>
      </ExportButton>
      <Note note={sheetOpen ? undefined : state.note} />
    </div>
  );
}

// The first setup step, when there is no plan
function SetupRestore({
  restore,
  exporter,
  deleting,
}: {
  restore: Restore;
  exporter: Exporter;
  deleting: boolean;
}): ReactNode {
  return (
    <div>
      <RestorePicker
        pick={(file) => void restore.pick(file)}
        disabled={deleting || restore.phase !== 'idle' || exporter.busy !== undefined}
        open={restore.summary !== undefined}
      >
        <span className="settings-title">
          {RESTORE_BUSY[restore.phase] ?? 'Restore from a file'}
        </span>
        <Chevron />
      </RestorePicker>
      <StatusNotes notes={[restoreNote(restore.problem)]} />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={exporter} />
      )}
    </div>
  );
}

// Export, restore and delete share their busy state, so each waits for the others
export function SetupData({
  version,
  exportable,
  deletable,
}: {
  version: string;
  exportable: boolean;
  deletable: boolean;
}): ReactNode {
  const exporter = useExport(version);
  const restore = useRestore();
  const wipe = useWipe();
  const restoring = restore.phase !== 'idle';
  const deleting = wipe.phase === 'deleting';
  const sheetOpen = restore.summary !== undefined || wipe.phase !== 'closed';
  return (
    <>
      {exportable && (
        <SetupExport state={exporter} locked={restoring || deleting} sheetOpen={sheetOpen} />
      )}
      <SetupRestore restore={restore} exporter={exporter} deleting={deleting} />
      {deletable && (
        <DeleteRow
          wipe={wipe}
          exporter={exporter}
          disabled={restoring || exporter.busy !== undefined}
        />
      )}
    </>
  );
}
