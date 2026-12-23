import { useState } from 'react';
import type { FC } from 'react';
import { paceCheck } from '@plansays/engine';
import type { IsoDate, PaceCheck, PaceSession, Plan } from '@plansays/engine';
import { unbroken } from '@plansays/text';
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

const KINDS: readonly Kind[] = ['speed', 'long'];

function Sessions({ sessions }: { sessions: readonly PaceSession[] }) {
  const paced = sessions.filter(hasPaceData);
  const text = useText();
  const { paceCheck: words } = text.progress;
  const unpaced = sessions.filter((s) => !hasPaceData(s));
  const conditioned = sessions.filter(
    (s): s is PaceSession & { conditions: NonNullable<PaceSession['conditions']> } =>
      s.conditions !== undefined,
  );
  return (
    <Panel>
      {sessions.length === 0 && <p className="plan-text">{words.noneLogged}</p>}
      {paced.length > 0 && (
        <>
          <p className="pace-note">{words.legend}</p>
          <PaceChart sessions={paced} />
        </>
      )}
      {conditioned.map(({ sessionId, date, conditions }) => (
        <p key={sessionId} className="pace-note">
          {unbroken(words.notCounted(date, conditions))}
        </p>
      ))}
      {unpaced.length > 0 && (
        <ul className="rows">
          {unpaced.map((s) => (
            <li key={s.sessionId}>
              <Row title={text.runName(s.nameId)} ownWords sub={words.noPaces(s.date)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Check({ check }: { check: PaceCheck }) {
  const { paceCheck: words } = useText().progress;
  const [kind, setKind] = useState<Kind>('speed');
  return (
    <>
      <Panel>
        <p role="status" className="pace-status">
          {check.status === 'noData' ? words.noData(check.sinceDate) : words.status[check.status]}
        </p>
        {check.status !== 'noData' && <p className="pace-note">{words.since(check.sinceDate)}</p>}
      </Panel>
      <Segmented
        label={words.sessions}
        options={KINDS.map((k) => ({ value: k, label: words.kind[k] }))}
        value={kind}
        onChange={setKind}
      />
      <Sessions key={kind} sessions={check.sessions.filter((s) => s.kind === kind)} />
    </>
  );
}

export const PaceInsights: FC<{ plan: Plan; date: IsoDate; today: IsoDate }> = ({
  plan,
  date,
  today,
}) => {
  const { paceCheck: words } = useText().progress;
  const check = paceCheck(plan, today);
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'today' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={words.title}
        ownWords
      />
      {check ? (
        <Check check={check} />
      ) : (
        <Panel>
          <p className="plan-text">{words.byEffort}</p>
        </Panel>
      )}
    </div>
  );
};
