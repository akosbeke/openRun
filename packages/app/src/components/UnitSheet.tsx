import { useState } from 'react';
import type { FC } from 'react';
import type { DistanceUnit, IsoDate, Plan } from '@openrun/engine';
import type { Text } from '@openrun/text';
import { changeMondays } from '../lib/dates';
import type { Propose } from '../lib/planStore';
import { mondayMessages, useProblemMessage } from '../lib/problemMessage';
import type { OwnMessages } from '../lib/problemMessage';
import { useText } from '../lib/text';
import { SheetForm } from './SheetForm';
import { StartMonday } from './StartMonday';
import { Button } from './ui/Button';

const own = (text: Text, unit: DistanceUnit): OwnMessages => ({
  ...mondayMessages(text),
  // A week with only a race holds nothing to re-plan
  'changes-nothing': text.problem({ code: 'no-effect' }, unit),
});

// Only for a plan that can follow the unit (planCanFollow). pendingIds: the treadmill runs waiting
// for their speeds
export const UnitSheet: FC<{
  plan: Plan;
  unit: DistanceUnit;
  today: IsoDate;
  pendingIds: readonly string[];
  propose: Propose;
  onClose(): void;
}> = ({ plan, unit, today, pendingIds, propose, onClose }) => {
  const mondays = changeMondays(plan, today, pendingIds);
  const [picked, setPicked] = useState<IsoDate>();
  const text = useText();
  const problemMessage = useProblemMessage();
  const [error, setError] = useState<string>();
  // A run imported while the sheet is open can take the picked Monday away
  const from = picked !== undefined && mondays.includes(picked) ? picked : mondays[0];
  if (from === undefined) return null;

  const submit = () => {
    try {
      propose({ op: 'changeUnit', args: { from, unit } });
      onClose();
    } catch (e) {
      setError(problemMessage(e, own(text, unit)));
    }
  };

  return (
    <SheetForm
      title={text.adjust.unit.title[unit]}
      onClose={onClose}
      error={error}
      actions={
        <>
          <Button onClick={submit}>{text.shared.previewChange}</Button>
          <Button kind="quiet" onClick={onClose}>
            {text.shared.notNow}
          </Button>
        </>
      }
    >
      <p className="body">{text.adjust.unit.body[unit]}</p>
      <StartMonday
        mondays={mondays}
        today={today}
        value={from}
        onChange={(date) => {
          setPicked(date);
          setError(undefined);
        }}
      />
    </SheetForm>
  );
};
