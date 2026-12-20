import type { ReactNode } from 'react';
import { useExport } from '../lib/export/useExport';
import type { ExportKind } from '../lib/export/useExport';
import { EXPORT_NOTES, useSheetExport } from '../lib/export/useSheetExport';
import type { Exporter } from '../lib/export/useSheetExport';
import type { RestoreSummary } from '../lib/restore/merge';
import { useRestore } from '../lib/restore/useRestore';
import { useWipe } from '../lib/wipe/useWipe';
import { DeleteRow } from './DeleteRow';
import { RestoreRow, StatusNotes, restoreNote } from './RestoreRow';
import { RestoreSheet } from './RestoreSheet';
import { Group } from './ui/Group';
import { Icon } from './ui/Icon';
import { Row } from './ui/Row';

type Restore = ReturnType<typeof useRestore>;

type ExportOption = { kind: ExportKind; title: string; format?: string };

const SETTINGS_EXPORTS: readonly ExportOption[] = [
  { kind: 'json', title: 'Export everything', format: 'JSON' },
  { kind: 'csv', title: 'Export runs', format: 'CSV' },
];
const SETUP_EXPORTS: readonly ExportOption[] = [{ kind: 'json', title: 'Export your data' }];

const RESTORE_BUSY: Partial<Record<Restore['phase'], string>> = {
  reading: 'Reading…',
  restoring: 'Restoring…',
};

function ExportRow({
  option: { kind, title, format },
  exporter,
  disabled,
}: {
  option: ExportOption;
  exporter: Exporter;
  disabled: boolean;
}): ReactNode {
  return (
    <Row
      title={title}
      value={exporter.busy === kind ? 'Preparing…' : format}
      end={
        !disabled && (
          <span className="row-share">
            <Icon name="share" size={20} />
          </span>
        )
      }
      disabled={disabled}
      onClick={() => void exporter.run(kind)}
    />
  );
}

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

// Export, restore and delete share their busy state, so each waits for the others
function DataGroup({
  version,
  exports,
  deletable,
  note,
  serverAddress,
}: {
  version: string;
  exports: readonly ExportOption[];
  deletable: boolean;
  note?: string;
  serverAddress: string | undefined;
}): ReactNode {
  const exporter = useExport(version);
  const restore = useRestore();
  const wipe = useWipe();
  const exporting = exporter.busy !== undefined;
  const restoring = restore.phase !== 'idle';
  const disabled = exporting || restoring || wipe.phase === 'deleting';
  // A sheet shows the note of its own export
  const sheetOpen = restore.summary !== undefined || wipe.phase !== 'closed';
  return (
    <div>
      <Group label="Your data" note={note}>
        {exports.map((option) => (
          <ExportRow key={option.kind} option={option} exporter={exporter} disabled={disabled} />
        ))}
        <RestoreRow
          pick={(file) => void restore.pick(file)}
          disabled={disabled}
          open={restore.summary !== undefined}
          busy={RESTORE_BUSY[restore.phase]}
          connected={serverAddress !== undefined}
        />
        {deletable && (
          <DeleteRow
            wipe={wipe}
            exporter={exporter}
            disabled={exporting || restoring}
            host={serverAddress && new URL(serverAddress).host}
          />
        )}
      </Group>
      <StatusNotes
        notes={[
          restoreNote(restore.problem),
          !sheetOpen && exporter.note ? EXPORT_NOTES[exporter.note] : undefined,
        ]}
      />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={exporter} />
      )}
    </div>
  );
}

// serverAddress: the server this phone is connected to, if any
export const ExportRows = ({
  version,
  serverAddress,
}: {
  version: string;
  serverAddress?: string | undefined;
}): ReactNode => (
  <DataGroup
    version={version}
    exports={SETTINGS_EXPORTS}
    deletable
    serverAddress={serverAddress}
    note="The files include your heart rate and training history. They go only where you save them."
  />
);

// The first setup step, when there is no plan. exportable: the plan can't be read but other data is
// stored
export const SetupData = ({
  version,
  exportable,
  deletable,
  serverAddress,
}: {
  version: string;
  exportable: boolean;
  deletable: boolean;
  serverAddress?: string | undefined;
}): ReactNode => (
  <DataGroup
    version={version}
    exports={exportable ? SETUP_EXPORTS : []}
    deletable={deletable}
    serverAddress={serverAddress}
  />
);
