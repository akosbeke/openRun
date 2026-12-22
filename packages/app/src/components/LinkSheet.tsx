import { useState } from 'react';
import type { FC } from 'react';
import type { Text } from '@openrun/text';
import { isAppleSource, logFor, needsSpeeds } from '@openrun/engine';
import type { DistanceUnit, Plan, RunSession, RunSummary, TreadmillEntry } from '@openrun/engine';
import { useProblemMessage } from '../lib/problemMessage';
import { LogSheet } from './LogSheet';
import { SheetForm } from './SheetForm';
import { Row } from './ui/Row';

export type RunLinkRequest = { runId: string; sessionId: string; treadmill?: TreadmillEntry };

// Throws the engine's refusal of the link
export type OnLink = (link: RunLinkRequest) => void;

// A run and a session to link, named by the one the page is not about
export type LinkRow = {
  session: RunSession;
  run: RunSummary;
  title: string;
  sub: string;
  value: string;
};

// The title of the row that opens the sheet and of the sheet itself, from the session's side
export const LINK_RUN = 'Link a run';

// Apple's own app is left out, as in the runs list
export const runDetails = ({ movingS, source }: RunSummary, text: Text): string =>
  `${text.format.raceTime(movingS)}${isAppleSource(source.bundleId) ? '' : ` · ${source.app}`}`;

export const runLinkRows = (
  session: RunSession,
  runs: readonly RunSummary[],
  unit: DistanceUnit,
  text: Text,
): LinkRow[] =>
  runs.map((run) => ({
    session,
    run,
    title: text.format.date(run.date, 'weekdayShort'),
    sub: runDetails(run, text),
    value: text.format.runDistance(run.distanceM, unit),
  }));

// A tap links, or first asks for the speeds of a treadmill run
export const LinkSheet: FC<{
  title: string;
  plan: Plan;
  rows: readonly LinkRow[];
  onLink: OnLink;
  onClose: () => void;
}> = ({ title, plan, rows, onLink, onClose }) => {
  const [asking, setAsking] = useState<LinkRow>();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();

  if (asking) {
    const { session, run } = asking;
    return (
      <LogSheet
        plan={plan}
        run={session}
        runDate={run.date}
        initialWhere="treadmill"
        {...(run.effort !== undefined && { initialEffort: run.effort })}
        onLink={(treadmill) => onLink({ runId: run.id, sessionId: session.id, treadmill })}
        onClose={onClose}
      />
    );
  }

  const pick = (row: LinkRow) => {
    const { session, run } = row;
    if (!logFor(plan, session.id) && needsSpeeds(session, run)) {
      setAsking(row);
      return;
    }
    try {
      onLink({ runId: run.id, sessionId: session.id });
      onClose();
    } catch (e) {
      setError(problemMessage(e));
    }
  };

  return (
    <SheetForm title={title} onClose={onClose} error={error} actions={null}>
      <ul className="rows">
        {rows.map((row) => (
          <li key={`${row.session.id}/${row.run.id}`}>
            <Row title={row.title} sub={row.sub} value={row.value} onClick={() => pick(row)} />
          </li>
        ))}
      </ul>
    </SheetForm>
  );
};
