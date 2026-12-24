import { useEffect, useId, useRef, useState } from 'react';
import type { FC } from 'react';
import type { IsoDate } from '@plansays/engine';
import { localToday } from '../lib/dates';
import { focusOn, focusTitle } from '../lib/pageFocus';
import { toHash } from '../lib/route';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import type { HistoryEntry } from '@plansays/training';
import { BackLink } from '../components/BackLink';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { PageHeader } from '../components/ui/PageHeader';
import { Panel } from '../components/ui/Panel';
import { Row } from '../components/ui/Row';

function UndoQuestion({
  later,
  onUndo,
  onKeep,
}: {
  later: number;
  onUndo: () => void;
  onKeep: () => void;
}) {
  const words = useText().plan.changes;
  const ref = useRef<HTMLDivElement>(null);
  const textId = useId();
  useEffect(() => {
    if (ref.current) focusOn(ref.current);
  }, []);
  return (
    <div ref={ref} role="group" aria-labelledby={textId} tabIndex={-1}>
      <p id={textId} className="plan-text">
        {words.undoesLater(later)}
      </p>
      <div className="plan-buttons">
        <Button onClick={onUndo}>{words.undoAll}</Button>
        <Button kind="quiet" onClick={onKeep}>
          {words.keep}
        </Button>
      </div>
    </div>
  );
}

// Undoing an entry also undoes every newer one, so an older entry asks first
export const Changes: FC<{
  history: readonly HistoryEntry[];
  date: IsoDate;
  today: IsoDate;
  onUndo: (id: string) => void;
}> = ({ history, date, today, onUndo }) => {
  const {
    change,
    format,
    plan: { changes: words },
    shared,
  } = useText();
  const unit = useUnit();
  const [asking, setAsking] = useState<string>();
  const undoButton = useRef<HTMLElement>(null);
  const undo = (id: string) => {
    setAsking(undefined);
    onUndo(id);
    focusTitle();
  };
  return (
    <div className="plan">
      <PageHeader
        back={
          <BackLink className="icon-button" href={toHash({ name: 'plan' }, date)}>
            <Icon name="back" />
          </BackLink>
        }
        title={shared.place.changes}
        ownWords
      />
      <Panel>
        {history.length === 0 ? (
          <p className="plan-text">{words.none}</p>
        ) : (
          <ul className="rows">
            {history.map((entry, i) => (
              <li key={entry.id}>
                <Row
                  title={change(entry.note, { unit, today })}
                  sub={format.date(localToday(new Date(entry.appliedAt)), 'short')}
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
                      {words.undo}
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
        )}
      </Panel>
    </div>
  );
};
