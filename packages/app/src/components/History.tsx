import { useEffect, useId, useRef, useState } from 'react';
import type { FC } from 'react';
import type { IsoDate } from '@openrun/engine';
import { localToday } from '../lib/dates';
import { formatDate } from '../lib/format';
import { focusOn, focusTitle } from '../lib/pageFocus';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import type { HistoryEntry } from '@openrun/training';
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
  useEffect(() => {
    if (ref.current) focusOn(ref.current);
  }, []);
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
export const History: FC<{
  history: readonly HistoryEntry[];
  today: IsoDate;
  onUndo: (id: string) => void;
}> = ({ history, today, onUndo }) => {
  const { change } = useText();
  const unit = useUnit();
  const [asking, setAsking] = useState<string>();
  const undoButton = useRef<HTMLElement>(null);
  const undo = (id: string) => {
    setAsking(undefined);
    onUndo(id);
    focusTitle();
  };
  if (history.length === 0) return null;
  return (
    <Panel title="History" label="History">
      <ul className="rows">
        {history.map((entry, i) => (
          <li key={entry.id}>
            <Row
              title={change(entry.note, { unit, today })}
              sub={formatDate(localToday(new Date(entry.appliedAt)), 'short')}
              end={
                <Button
                  kind="quiet"
                  onClick={(e) => {
                    if (i === 0) {
                      undo(entry.id);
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
                onUndo={() => undo(entry.id)}
                onKeep={() => {
                  setAsking(undefined);
                  if (undoButton.current) focusOn(undoButton.current);
                }}
              />
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
};
