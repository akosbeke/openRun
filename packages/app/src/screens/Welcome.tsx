import { useId, useMemo, useRef, useState } from 'react';
import type { FC } from 'react';
import { ConnectSheet } from '../components/ConnectSheet';
import type { Connected } from '../components/ConnectSheet';
import { RestorePreview } from '../components/ExportRows';
import { KeepWhichSheet } from '../components/KeepWhichSheet';
import { StatusNotes, restoreNote } from '../components/RestoreRow';
import type { ServerSync } from '../components/ServerGroup';
import { SheetForm } from '../components/SheetForm';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import type { IconName } from '../components/ui/Icon';
import { Panel } from '../components/ui/Panel';
import { useExport } from '../lib/export/useExport';
import { onFirstClick } from '../lib/navigation';
import { useRestore } from '../lib/restore/useRestore';
import { writeStorage } from '../lib/storage';
import type { Summary, SyncState } from '../lib/sync/types';
import { WELCOME_KEY, markWelcomed } from '../lib/welcome';
import { SetupFrame } from './setup/SetupFrame';
import { useText } from '../lib/text';

type Part = 'plan' | 'watch' | 'health';

const PARTS: readonly { part: Part; icon: IconName; title: string; text: string }[] = [
  {
    part: 'plan',
    icon: 'plan',
    title: 'Your plan',
    text: 'Pick a goal and openRun builds the weeks. No plan yet? Your runs still show up.',
  },
  {
    part: 'watch',
    icon: 'watch',
    title: 'On your Apple Watch',
    text: 'Each run waits in the Workout app with its paces. You just press start.',
  },
  {
    part: 'health',
    icon: 'heart',
    title: 'Back from Apple Health',
    text: 'Finished runs come back from Health, and your plan adjusts to how they went.',
  },
];

// Without a Watch no run comes back as the session it was planned as, so the runner links it
const HEALTH_WITHOUT_WATCH =
  'Runs you record with other apps come in through Health, ready to link to your plan.';

type Place = 'phone' | 'server' | 'file';

const PLACES: readonly { place: Place; label: string; detail: string }[] = [
  {
    place: 'phone',
    label: 'This phone only',
    detail: 'Start fresh. Everything stays on this iPhone.',
  },
  {
    place: 'server',
    label: 'My openRun server',
    detail: 'Connect a server you run, so your training stays in sync.',
  },
  {
    place: 'file',
    label: 'A file from before',
    detail: 'Restore an export from openRun on another phone.',
  },
];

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
  const [place, setPlace] = useState<Place>('phone');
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
  const { shared } = text;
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
    const parts = PARTS.filter(({ part }) => watchSupported || part !== 'watch');
    return (
      <SetupFrame
        eyebrow="Welcome"
        title="How openRun works"
        why={`${watchSupported ? 'Three' : 'Two'} parts, and what each one needs from your iPhone.`}
        position={1}
        total={2}
        footer={
          <div className="welcome-footer">
            <p className="welcome-note">
              {watchSupported
                ? 'iOS asks next: first for the Watch, then for Health.'
                : 'iOS asks next for Health.'}
            </p>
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
            {parts.map(({ part, icon, title, text }) => (
              <li key={part} className="row">
                <span className="row-icon welcome-icon" data-part={part}>
                  <Icon name={icon} />
                </span>
                <span className="row-text">
                  <span className="row-title">{title}</span>{' '}
                  <span className="row-sub">
                    {part === 'health' && !watchSupported ? HEALTH_WITHOUT_WATCH : text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <p className="welcome-note welcome-privacy">
          <Icon name="lock" size={18} />
          <span>
            Your runs stay on this phone, or on your own server. Nothing goes anywhere else.
          </span>
        </p>
        {open?.kind === 'notNow' && (
          <SheetForm
            title="Continue without access?"
            onClose={close}
            actions={
              <>
                <Button disabled={asking} onClick={onFirstClick(() => void allow())}>
                  Allow access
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
                  <strong>Without the Watch,</strong> your workouts don’t reach your Apple Watch.
                </span>
              </p>
            )}
            <p className="body welcome-without" data-part="health">
              <span>
                <strong>Without Health,</strong> finished runs don’t come back, so your plan can’t
                adjust itself. You log runs by hand.
              </span>
            </p>
            <p className="body">
              You can still create a plan, and allow {watchSupported ? 'both' : 'it'} later in
              Settings.
            </p>
          </SheetForm>
        )}
      </SetupFrame>
    );
  }

  return (
    <SetupFrame
      eyebrow="Your training"
      title="Where should your training live?"
      why="You can change this later in Settings."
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
        <div className="choice-list" role="radiogroup" aria-label="Where your training lives">
          {PLACES.map(({ place: value, label, detail }) => (
            <label key={value} className="choice-line">
              <input
                type="radio"
                name={name}
                checked={place === value}
                onChange={() => setPlace(value)}
              />
              <span className="choice-text">
                <span className="choice-label">{label}</span>
                <span className="choice-detail">{detail}</span>
              </span>
            </label>
          ))}
        </div>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          aria-label="Choose a file to restore"
          hidden
          onChange={(e) => {
            const [picked] = e.target.files ?? [];
            e.target.value = '';
            if (picked) void restore.pick(picked);
          }}
        />
        <StatusNotes
          notes={[
            restoreNote(restore.problem, text),
            gaps ? text.data.exports.problem.gaps : undefined,
          ]}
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
          cancelFailed={text.data.server.connect.problem.unknown}
        />
      )}
      {restore.summary && (
        <RestorePreview summary={restore.summary} restore={restoreHere} exporter={exporter} />
      )}
    </SetupFrame>
  );
};
