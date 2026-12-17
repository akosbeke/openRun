import { useState } from 'react';
import type { FC } from 'react';
import { localToday } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { HistoryEntry } from '../lib/planStore';
import { Button } from './ui/Button';
import { Panel } from './ui/Panel';
import { Row } from './ui/Row';

const laterText = (n: number) => `This also undoes ${n} later ${n === 1 ? 'change' : 'changes'}.`;

// Undoing an entry also undoes every newer one, so an older entry asks first
export const History: FC<{ history: readonly HistoryEntry[]; onUndo: (id: string) => void }> = ({
  history,
  onUndo,
}) => {
  const [asking, setAsking] = useState<string>();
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
                  onClick={() => (i === 0 ? onUndo(entry.id) : setAsking(entry.id))}
                >
                  Undo
                </Button>
              }
            />
            {asking === entry.id && (
              <>
                <p className="plan-text">{laterText(i)}</p>
                <div className="plan-buttons">
                  <Button
                    onClick={() => {
                      setAsking(undefined);
                      onUndo(entry.id);
                    }}
                  >
                    Undo all
                  </Button>
                  <Button kind="quiet" onClick={() => setAsking(undefined)}>
                    Keep
                  </Button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
};
