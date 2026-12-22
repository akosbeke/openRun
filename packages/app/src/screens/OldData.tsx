import { Capacitor } from '@capacitor/core';
import type { FC, ReactNode } from 'react';
import { DeleteSheet } from '../components/DeleteSheet';
import { Button } from '../components/ui/Button';
import { Notice } from '../components/ui/Notice';
import { readStorage } from '../lib/storage';
import { readStoredFormat } from '../lib/storedFormat';
import { useWipe } from '../lib/wipe/useWipe';

const Page: FC<{ title: string; text: string; action?: ReactNode; children?: ReactNode }> = ({
  title,
  text,
  action,
  children,
}) => (
  <main className="shell">
    <div className="plan">
      <h1 className="page-title">{title}</h1>
      <Notice text={text}>{action}</Notice>
      {children}
    </div>
  </main>
);

// Read from the browser's storage itself: another tab may have deleted the old data and trained on.
// On iOS nothing else writes the files while this page is up, so there it is always still old
const isStillOld = () => readStoredFormat(readStorage) === 'old';

const TEXT =
  "Earlier test versions saved plans in a way this version can't read. Delete the data on this device and set up again.";

// Shown in place of the app, which would misread the data. Nothing is deleted before the runner
// confirms
export const OldData: FC = () => {
  const wipe = useWipe({ isAsked: isStillOld });
  const native = Capacitor.isNativePlatform();
  return (
    <Page
      title="This data is from an earlier openRun"
      text={native ? `${TEXT} Your runs can be read from Health again.` : TEXT}
      action={<Button onClick={wipe.open}>Delete and set up again</Button>}
    >
      {wipe.phase !== 'closed' && (
        <DeleteSheet
          native={native}
          host={undefined}
          unreadable={false}
          canExport={false}
          exporting={false}
          exportNote={undefined}
          deleting={wipe.phase === 'deleting'}
          failed={wipe.failed}
          onExport={() => undefined}
          onDelete={() => void wipe.confirm()}
          onCancel={wipe.cancel}
        />
      )}
    </Page>
  );
};

export const NewerData: FC = () => (
  <Page title="This data is from a newer openRun" text="Update openRun to open it." />
);
