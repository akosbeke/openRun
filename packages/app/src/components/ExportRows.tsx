import type { ReactNode } from 'react';
import { useExport } from '../lib/export/useExport';
import type { ExportKind } from '../lib/export/useExport';
import { useSheetExport } from '../lib/export/useSheetExport';
import type { Exporter } from '../lib/export/useSheetExport';
import type { RestoreSummary } from '../lib/restore/merge';
import { useRestore } from '../lib/restore/useRestore';
import { useText } from '../lib/text';
import { useWipe } from '../lib/wipe/useWipe';
import { DeleteRow } from './DeleteRow';
import { RestoreRow, StatusNotes, exportNote, restoreNote } from './RestoreRow';
import { RestoreSheet } from './RestoreSheet';
import { Group } from './ui/Group';
import { Icon } from './ui/Icon';
import { Row } from './ui/Row';

type Restore = ReturnType<typeof useRestore>;

const EXPORTS: readonly ExportKind[] = ['json', 'csv'];

function ExportRow({
  kind,
  exporter,
  disabled,
}: {
  kind: ExportKind;
  exporter: Exporter;
  disabled: boolean;
}): ReactNode {
  const words = useText().data.exports;
  const { title, format } = words[kind];
  return (
    <Row
      title={title}
      value={exporter.busy === kind ? words.preparing : format}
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
export function RestorePreview({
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

// Export, restore and delete share their busy state, so each waits for the others.
// serverAddress: the server this phone is connected to, if any
// exportOnly: in the web view of a server, as the training is also the phone's
export function ExportRows({
  version,
  serverAddress,
  exportOnly = false,
}: {
  version: string;
  serverAddress?: string | undefined;
  exportOnly?: boolean;
}): ReactNode {
  const text = useText();
  const { exports, restore: words } = text.data;
  const exporter = useExport(version);
  const restore = useRestore();
  const wipe = useWipe();
  const exporting = exporter.busy !== undefined;
  const { phase } = restore;
  const restoring = phase !== 'idle';
  const disabled = exporting || restoring || wipe.phase === 'deleting';
  // A sheet shows the note of its own export
  const sheetOpen = restore.summary !== undefined || wipe.phase !== 'closed';
  return (
    <div>
      <Group note={exports.note}>
        {EXPORTS.map((kind) => (
          <ExportRow key={kind} kind={kind} exporter={exporter} disabled={disabled} />
        ))}
        {!exportOnly && (
          <>
            <RestoreRow
              pick={(file) => void restore.pick(file)}
              disabled={disabled}
              open={restore.summary !== undefined}
              busy={phase === 'reading' || phase === 'restoring' ? words[phase] : undefined}
              connected={serverAddress !== undefined}
            />
            <DeleteRow
              wipe={wipe}
              exporter={exporter}
              disabled={exporting || restoring}
              host={serverAddress && new URL(serverAddress).host}
            />
          </>
        )}
      </Group>
      <StatusNotes
        notes={[
          restoreNote(restore.problem, text),
          exportNote(sheetOpen ? undefined : exporter.note, text),
        ]}
      />
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restore} exporter={exporter} />
      )}
    </div>
  );
}
