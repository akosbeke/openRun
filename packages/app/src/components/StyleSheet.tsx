import { useState } from 'react';
import type { FC } from 'react';
import { styleOn } from '@openrun/engine';
import type { DistanceUnit, IsoDate, Plan, Style } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { ChoiceGroup, ChoiceRow } from '../screens/setup/ChoiceRow';
import { DIFFICULTIES, VOLUMES } from '../screens/setup/styleOptions';
import { changeMondays } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { mondayMessages, useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { useUnit } from '../lib/unit';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';

const own = (text: Text, unit: DistanceUnit): OwnMessages => ({
  ...mondayMessages(text),
  // The sheet keeps Preview off for an unchanged style, so the plan changed under it
  'changes-nothing': text.problem({ code: 'no-effect' }, unit),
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
  const unit = useUnit();
  const text = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];

  if (from === undefined) {
    return (
      <SheetForm
        title={text.adjust.option.style.title}
        onClose={onClose}
        actions={
          <Button kind="quiet" onClick={onClose}>
            {text.shared.cancel}
          </Button>
        }
      >
        <p className="setup-hint">{text.adjust.noWeekLeft}</p>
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
      setError(problemMessage(e, own(text, unit)));
    }
  };

  return (
    <SheetForm
      title={text.adjust.option.style.title}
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
        <ChoiceGroup label={text.shared.style.volume}>
          {VOLUMES.map((value) => (
            <ChoiceRow
              key={value}
              {...text.shared.style.volumeOption[value]}
              selected={style.volume === value}
              onSelect={() => edit({ ...style, volume: value })}
            />
          ))}
        </ChoiceGroup>
        <ChoiceGroup label={text.shared.style.difficulty}>
          {DIFFICULTIES.map((value) => (
            <ChoiceRow
              key={value}
              {...text.shared.style.difficultyOption[value]}
              selected={style.difficulty === value}
              onSelect={() => edit({ ...style, difficulty: value })}
            />
          ))}
        </ChoiceGroup>
      </div>
    </SheetForm>
  );
};
