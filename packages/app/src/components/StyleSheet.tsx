import { useState } from 'react';
import type { FC } from 'react';
import { styleOn } from '@openrun/engine';
import type { IsoDate, Plan, Style } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { ChoiceGroup, ChoiceRow } from '../screens/setup/ChoiceRow';
import { DIFFICULTIES, VOLUMES } from '../screens/setup/styleOptions';
import { changeMondays } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { mondayMessages, useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';

const own = (text: Text): OwnMessages => ({
  ...mondayMessages(text),
  // The sheet keeps Preview off for an unchanged style, so the plan changed under it
  'changes-nothing': 'This change does not affect the weeks left in your plan.',
});

const sameStyle = (a: Style, b: Style) => a.volume === b.volume && a.difficulty === b.difficulty;

export const StyleSheet: FC<{
  plan: Plan;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose: () => void;
}> = ({ plan, today, pendingIds, propose, onClose }) => {
  const mondays = changeMondays(plan, today, pendingIds);
  const [picked, setPicked] = useState<IsoDate>();
  const [edited, setEdited] = useState<Style>();
  const text = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];

  if (from === undefined) {
    return (
      <SheetForm
        title="Volume and difficulty"
        onClose={onClose}
        actions={
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
          </Button>
        }
      >
        <p className="setup-hint">Your plan has no full week left to change.</p>
      </SheetForm>
    );
  }

  const style = edited ?? styleOn(plan, from);

  const edit = (next: Style | undefined) => {
    setEdited(next);
    setError(undefined);
  };

  const submit = () => {
    try {
      propose({ op: 'changeStyle', args: { change: { from, style } } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, own(text)));
    }
  };

  return (
    <SheetForm
      title="Volume and difficulty"
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button disabled={sameStyle(style, styleOn(plan, from))} onClick={submit}>
            {text.shared.previewChange}
          </Button>
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
          </Button>
        </>
      }
    >
      <div className="setup-fields">
        <StartMonday
          mondays={mondays}
          today={today}
          value={from}
          onChange={(date) => {
            setPicked(date);
            edit(undefined);
          }}
        />
        <ChoiceGroup label="Weekly distance">
          {VOLUMES.map(({ value, label, detail }) => (
            <ChoiceRow
              key={value}
              label={label}
              detail={detail}
              selected={style.volume === value}
              onSelect={() => edit({ ...style, volume: value })}
            />
          ))}
        </ChoiceGroup>
        <ChoiceGroup label="Difficulty">
          {DIFFICULTIES.map(({ value, label, detail }) => (
            <ChoiceRow
              key={value}
              label={label}
              detail={detail}
              selected={style.difficulty === value}
              onSelect={() => edit({ ...style, difficulty: value })}
            />
          ))}
        </ChoiceGroup>
      </div>
    </SheetForm>
  );
};
