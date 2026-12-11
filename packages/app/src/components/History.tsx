import { useState } from 'react';
import type { FC } from 'react';
import { localToday } from '../lib/dates';
import { formatDate } from '../lib/format';
import type { HistoryEntry } from '../lib/planStore';

const laterText = (n: number) => `This also undoes ${n} later ${n === 1 ? 'change' : 'changes'}.`;

// Undoing an entry also undoes every newer one, so an older entry asks first
export const History: FC<{ history: readonly HistoryEntry[]; onUndo: (id: string) => void }> = ({
  history,
  onUndo,
}) => {
  const [asking, setAsking] = useState<string>();
  if (history.length === 0) return null;
  return (
    <section className="plan-history">
      <h2 className="label">History</h2>
      <ul>
        {history.map((entry, i) => (
          <li key={entry.id} className="history-entry">
            <span className="history-label">{entry.label}</span>
            <span className="history-date">
              {formatDate(localToday(new Date(entry.appliedAt)), 'short')}
            </span>
            <button
              type="button"
              className="history-undo"
              onClick={() => (i === 0 ? onUndo(entry.id) : setAsking(entry.id))}
            >
              Undo
            </button>
            {asking === entry.id && (
              <div className="history-confirm">
                <p>{laterText(i)}</p>
                <button
                  type="button"
                  className="history-undo"
                  onClick={() => {
                    setAsking(undefined);
                    onUndo(entry.id);
                  }}
                >
                  Undo all
                </button>
                <button type="button" className="history-undo" onClick={() => setAsking(undefined)}>
                  Keep
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};
