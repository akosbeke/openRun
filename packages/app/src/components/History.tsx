import { useEffect, useId, useRef, useState } from 'react';
import type { FC } from 'react';
import { localToday } from '../lib/dates';
import { formatDate } from '../lib/format';
import { focusTitle } from '../lib/pageFocus';
import type { HistoryEntry } from '../lib/planStore';
import { Button } from './ui/Button';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

const laterText = (n: number) => `This also undoes ${n} later ${n === 1 ? 'change' : 'changes'}.`;

function UndoQuestion({
  later,
  onUndo,
  onKeep,
}: {
  later: number;
  onUndo: () => void;
  onKeep: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const textId = useId();
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} role="group" aria-labelledby={textId} tabIndex={-1}>
      <p id={textId} className="plan-text">
        {laterText(later)}
      </p>
      <div className="plan-buttons">
        <Button onClick={onUndo}>Undo all</Button>
        <Button kind="quiet" onClick={onKeep}>
          Keep
        </Button>
      </div>
    </div>
  );
}

// Undoing an entry also undoes every newer one, so an older entry asks first
export const History: FC<{ history: readonly HistoryEntry[]; onUndo: (id: string) => void }> = ({
  history,
  onUndo,
}) => {
  const [asking, setAsking] = useState<string>();
  const undoButton = useRef<HTMLElement>(null);
  if (history.length === 0) return null;
  return (
    <Panel title="History" label="History">
      <ul className="rows">
        {history.map((entry, i) => (
          <li key={entry.id}>
            <Row
              title={entry.label}
              sub={formatDate(localToday(new Date(entry.appliedAt)), 'short')}
              end={
                <Button
                  kind="quiet"
                  onClick={(e) => {
                    if (i === 0) {
                      onUndo(entry.id);
                      return;
                    }
                    undoButton.current = e.currentTarget;
                    setAsking(entry.id);
                  }}
                >
                  Undo
                </Button>
              }
            />
            {asking === entry.id && (
              <UndoQuestion
                later={i}
                onUndo={() => {
                  setAsking(undefined);
                  onUndo(entry.id);
                  focusTitle();
                }}
                onKeep={() => {
                  setAsking(undefined);
                  undoButton.current?.focus();
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
};
