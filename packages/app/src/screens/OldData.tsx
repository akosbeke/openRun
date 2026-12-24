import { Capacitor } from '@capacitor/core';
import type { FC, ReactNode } from 'react';
import { DeleteSheet } from '../components/DeleteSheet';
import { Button } from '../components/ui/Button';
import { Notice } from '../components/ui/Notice';
import { mayHaveCalendar } from '../lib/calendar/sync';
import { readStorage } from '../lib/storage';
import { readStoredFormat } from '../lib/storedFormat';
import { useText } from '../lib/text';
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

// Shown in place of the app, which would misread the data. Nothing is deleted before the runner
// confirms
export const OldData: FC = () => {
  const wipe = useWipe({ isAsked: isStillOld });
  const native = Capacitor.isNativePlatform();
  const { older } = useText().data.otherVersion;
  return (
    <Page
      title={older.title}
      text={older.body(native ? 'iPhone' : 'browser')}
      action={<Button onClick={wipe.open}>{older.action}</Button>}
    >
      {wipe.phase !== 'closed' && (
        <DeleteSheet
          native={native}
          calendar={mayHaveCalendar(readStorage)}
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

export const NewerData: FC = () => {
  const { newer } = useText().data.otherVersion;
  return <Page title={newer.title} text={newer.body} />;
};
