import { useState } from 'react';
import type { FC } from 'react';
import { paceCheck } from '@openrun/engine';
import type { IsoDate, PaceCheck, PaceSession, Plan } from '@openrun/engine';
import { BackLink } from '../components/BackLink';
import { PaceChart, hasPaceData } from '../components/PaceChart';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';
import { Segmented } from '../components/ui/Segmented';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';

type Kind = PaceSession['kind'];

const STATUS: Record<Exclude<PaceCheck['status'], 'noData'>, string> = {
  onTarget: 'On target',
  runningFast: 'Running fast',
  struggling: 'Struggling',
};

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: 'speed', label: 'Speed' },
  { value: 'long', label: 'Long' },
];

const NOT_COUNTED: Record<NonNullable<PaceSession['conditions']>, string> = {
  heat: 'Hot day: not counted',
  altitude: 'At altitude: not counted',
  both: 'Heat and altitude: not counted',
};

function Sessions({ sessions }: { sessions: readonly PaceSession[] }) {
  const paced = sessions.filter(hasPaceData);
  const text = useText();
  const unpaced = sessions.filter((s) => !hasPaceData(s));
  const conditioned = sessions.filter(
    (s): s is PaceSession & { conditions: NonNullable<PaceSession['conditions']> } =>
      s.conditions !== undefined,
  );
  return (
    <Panel>
      {sessions.length === 0 && <p className="plan-text">None logged yet.</p>}
      {paced.length > 0 && (
        <>
          <p className="pace-note">Shaded: target band. Higher is faster.</p>
          <PaceChart sessions={paced} />
        </>
      )}
      {conditioned.map(({ sessionId, date, conditions }) => (
        <p key={sessionId} className="pace-note">
          {text.format.date(date, 'short')} · {NOT_COUNTED[conditions]}
        </p>
      ))}
      {unpaced.length > 0 && (
        <ul className="rows">
          {unpaced.map((s) => (
            <li key={s.sessionId}>
              <Row
                title={text.runName(s.nameId)}
                sub={`${text.format.date(s.date, 'short')} · no rep paces recorded`}
              />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Check({ check }: { check: PaceCheck }) {
  const { format } = useText();
  const [kind, setKind] = useState<Kind>('speed');
  const since = format.date(check.sinceDate, 'short');
  return (
    <>
      <Panel>
        <p role="status" className="pace-status">
          {check.status === 'noData' ? `No paced runs since ${since}` : STATUS[check.status]}
        </p>
        {check.status !== 'noData' && <p className="pace-note">Since {since}</p>}
      </Panel>
      <Segmented label="Sessions" options={KINDS} value={kind} onChange={setKind} />
      <Sessions key={kind} sessions={check.sessions.filter((s) => s.kind === kind)} />
    </>
  );
}

export const PaceInsights: FC<{ plan: Plan; date: IsoDate; today: IsoDate }> = ({
  plan,
  date,
  today,
}) => {
  const check = paceCheck(plan, today);
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'today' }, date)} label="Today">
            <Icon name="back" />
          </BackLink>
        }
        title="Pace check"
      />
      {check ? (
        <Check check={check} />
      ) : (
        <Panel>
          <p className="plan-text">This plan sets paces by effort, so it has no pace check.</p>
        </Panel>
      )}
    </div>
  );
};
