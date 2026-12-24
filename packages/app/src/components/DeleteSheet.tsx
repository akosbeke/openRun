import type { FC } from 'react';
import { Line } from './RestoreSheet';
import { SheetForm } from './SheetForm';
import { Button } from './ui/Button';
import { useText } from '../lib/text';

export const DeleteSheet: FC<{
  native: boolean;
  calendar: boolean; // there may be a calendar on this iPhone
  host: string | undefined; // the server this phone is connected to
  unreadable: boolean; // some stored data could not be read at launch
  canExport: boolean;
  exporting: boolean;
  exportNote: string | undefined;
  deleting: boolean;
  failed: boolean;
  onExport: () => void;
  onDelete: () => void;
  onCancel: () => void;
}> = ({
  native,
  calendar,
  host,
  unreadable,
  canExport,
  exporting,
  exportNote,
  deleting,
  failed,
  onExport,
  onDelete,
  onCancel,
}) => {
  const { data, shared } = useText();
  const words = data.remove;
  const device = native ? 'iPhone' : 'browser';
  const busy = deleting || exporting;
  return (
    <SheetForm
      title={words.title}
      onClose={busy ? undefined : onCancel}
      actions={
        <>
          <Button disabled={busy} onClick={onDelete}>
            {deleting ? words.deleting : words.confirm}
          </Button>
          <Button kind="quiet" disabled={busy} onClick={onCancel}>
            {shared.cancel}
          </Button>
        </>
      }
    >
      {unreadable && <p className="sheet-message">{words.unreadable}</p>}
      <dl className="restore-list">
        <Line
          label={words.from[device]}
          lines={calendar ? [words.what, words.calendarWhat] : [words.what]}
        />
        {native && <Line label={words.fromWatch} lines={[words.watchWhat]} />}
        <Line label={words.kept} lines={[words.keptWhat[device]]} />
      </dl>
      {host !== undefined && <p className="setup-hint">{words.disconnects(host)}</p>}
      <p className="setup-hint">{words.final}</p>
      <div role="status">
        {failed && <p className="sheet-message">{words.failed}</p>}
        {exportNote && <p className="sheet-message">{exportNote}</p>}
      </div>
      {canExport && (
        <Button kind="quiet" disabled={busy} onClick={onExport}>
          {exporting ? data.exports.preparing : data.exports.json.title}
        </Button>
      )}
    </SheetForm>
  );
};
