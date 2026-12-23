import { useId, useMemo, useRef, useState } from 'react';
import type { FC } from 'react';
import type { Text, TrainingPlace } from '@plansays/text';
import { ConnectSheet } from '../components/ConnectSheet';
import type { Connected } from '../components/ConnectSheet';
import { RestorePreview } from '../components/ExportRows';
import { KeepWhichSheet } from '../components/KeepWhichSheet';
import { StatusNotes, exportNote, restoreNote } from '../components/RestoreRow';
import { RichText } from '../components/RichText';
import type { ServerSync } from '../components/ServerGroup';
import { SheetForm } from '../components/SheetForm';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import type { IconName } from '../components/ui/Icon';
import { Panel } from '../components/ui/Panel';
import { useExport } from '../lib/export/useExport';
import { onFirstClick } from '../lib/navigation';
import { OWN_WORDS } from '../lib/ownWords';
import { useRestore } from '../lib/restore/useRestore';
import { writeStorage } from '../lib/storage';
import type { Summary, SyncState } from '../lib/sync/types';
import { WELCOME_KEY, markWelcomed } from '../lib/welcome';
import { SetupFrame } from './setup/SetupFrame';
import { useText } from '../lib/text';

type Part = keyof Text['welcome']['how']['part'];

const PARTS: readonly { part: Part; icon: IconName }[] = [
  { part: 'plan', icon: 'plan' },
  { part: 'watch', icon: 'watch' },
  { part: 'health', icon: 'heart' },
];

const PLACES: readonly TrainingPlace[] = ['phone', 'server', 'file'];

const STRONG = { strong: (text: string) => <strong>{text}</strong> };

// One sheet at a time. choose: the phone has runs from Health and the server has training too
type Open =
  { kind: 'notNow' } | { kind: 'connect' } | { kind: 'choose'; phone: Summary; server: Summary };

type Props = {
  watchSupported: boolean;
  permissionsAsked: boolean; // Watch and Health both asked already: page 1 is left out
  onAllow(): Promise<void>;
  onNotNow(): void;
  server: ServerSync;
  onDone(): void;
  restart?: () => void;
};

// iPhone only, on the first launch. Page 1 explains why the Watch and Health are asked for, page 2
// asks where the training lives
export const Welcome: FC<Props> = ({
  watchSupported,
  permissionsAsked,
  onAllow,
  onNotNow,
  server,
  onDone,
  restart,
}) => {
  const [page, setPage] = useState<'how' | 'where'>(permissionsAsked ? 'where' : 'how');
  const [asking, setAsking] = useState(false);
  const [place, setPlace] = useState<TrainingPlace>('phone');
  const [open, setOpen] = useState<Open>();
  const [gaps, setGaps] = useState(false);
  const flow = useMemo(() => server.flow(() => setGaps(true)), [server.flow]);
  const exporter = useExport(__APP_VERSION__);
  const restore = useRestore(restart);
  // Marked before the restore starts: once it worked, storage is held until the restart and
  // refuses the flag. A failed restore releases storage, so the mark is taken back
  const restoreHere = {
    ...restore,
    confirm: async () => {
      markWelcomed(writeStorage);
      await restore.confirm();
      writeStorage.removeItem(WELCOME_KEY);
    },
  };
  const file = useRef<HTMLInputElement>(null);
  const name = useId();
  const text = useText();
  const { shared, welcome } = text;
  const close = () => setOpen(undefined);

  const allow = async () => {
    close();
    setAsking(true);
    await onAllow();
    setAsking(false);
    setPage('where');
  };

  const connected = (state: SyncState) => {
    server.connect(state);
    onDone();
  };
  const signedIn = (result: Connected) => {
    if (result.kind === 'connected') connected(result.state);
    else setOpen({ kind: 'choose', phone: result.phone, server: result.server });
  };

  const next = () => {
    if (place === 'phone') onDone();
    else if (place === 'server') setOpen({ kind: 'connect' });
    else file.current?.click();
  };

  if (page === 'how') {
    const { how, without } = welcome;
    const parts = PARTS.filter(({ part }) => watchSupported || part !== 'watch');
    return (
      <SetupFrame
        eyebrow={how.eyebrow}
        title={how.title}
        why={how.why(watchSupported)}
        position={1}
        total={2}
        footer={
          <div className="welcome-footer">
            <p className="welcome-note">{how.asksNext(watchSupported)}</p>
            <Button disabled={asking} onClick={onFirstClick(() => void allow())}>
              {shared.continue}
            </Button>
            <Button kind="quiet" disabled={asking} onClick={() => setOpen({ kind: 'notNow' })}>
              {shared.notNow}
            </Button>
          </div>
        }
      >
        <Panel>
          <ul className="rows">
            {parts.map(({ part, icon }) => (
              <li key={part} className="row">
                <span className="row-icon welcome-icon" data-part={part}>
                  <Icon name={icon} />
                </span>
                <span className="row-text">
                  <span className="row-title">{how.part[part].title}</span>{' '}
                  <span className="row-sub">
                    {part === 'health' && !watchSupported
                      ? how.healthWithoutWatch
                      : how.part[part].text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <p className="welcome-note welcome-privacy">
          <Icon name="lock" size={18} />
          <span>{how.privacy}</span>
        </p>
        {open?.kind === 'notNow' && (
          <SheetForm
            title={without.title}
            onClose={close}
            actions={
              <>
                <Button disabled={asking} onClick={onFirstClick(() => void allow())}>
                  {without.allow}
                </Button>
                <Button
                  kind="quiet"
                  onClick={() => {
                    onNotNow();
                    close();
                    setPage('where');
                  }}
                >
                  {shared.notNow}
                </Button>
              </>
            }
          >
            {watchSupported && (
              <p className="body welcome-without" data-part="watch">
                <span>
                  <RichText value={without.watch} marks={STRONG} />
                </span>
              </p>
            )}
            <p className="body welcome-without" data-part="health">
              <span>
                <RichText value={without.health} marks={STRONG} />
              </span>
            </p>
            <p className="body">{without.later(watchSupported)}</p>
          </SheetForm>
        )}
      </SetupFrame>
    );
  }

  const { where } = welcome;
  return (
    <SetupFrame
      eyebrow={where.eyebrow}
      title={where.title}
      why={where.why}
      position={permissionsAsked ? 1 : 2}
      total={permissionsAsked ? 1 : 2}
      onBack={permissionsAsked ? undefined : () => setPage('how')}
      footer={
        <Button disabled={restore.phase !== 'idle'} onClick={onFirstClick(next)}>
          {shared.continue}
        </Button>
      }
    >
      <div className="setup-fields">
        <div className="choice-list" role="radiogroup" aria-label={where.label}>
          {PLACES.map((value) => (
            <label key={value} className="choice-line">
              <input
                type="radio"
                name={name}
                checked={place === value}
                onChange={() => setPlace(value)}
              />
              <span className="choice-text">
                <span className={`choice-label ${OWN_WORDS}`}>{where.option[value].label}</span>
                <span className="choice-detail">{where.option[value].detail}</span>
              </span>
            </label>
          ))}
        </div>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          aria-label={where.pickFile}
          hidden
          onChange={(e) => {
            const [picked] = e.target.files ?? [];
            e.target.value = '';
            if (picked) void restore.pick(picked);
          }}
        />
        <StatusNotes
          notes={[restoreNote(restore.problem, text), exportNote(gaps ? 'gaps' : undefined, text)]}
        />
      </div>
      {open?.kind === 'connect' && (
        <ConnectSheet connect={flow.connect} onResult={signedIn} onClose={close} />
      )}
      {open?.kind === 'choose' && (
        <KeepWhichSheet
          phone={open.phone}
          server={open.server}
          choose={flow.finishChoice}
          onConnected={connected}
          onCancel={async () => {
            await flow.abandonChoice();
            close();
          }}
          cancelFailed={text.data.server.connect.cancelFailed}
        />
      )}
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restoreHere} exporter={exporter} />
      )}
    </SetupFrame>
  );
};
