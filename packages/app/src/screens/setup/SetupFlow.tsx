import type { FC } from 'react';
import { localToday } from '../../lib/dates';
import { toHash } from '../../lib/route';
import { nextStep } from '../../lib/setup/steps';
import type { SetupDraft, SetupStep } from '../../lib/setup/draft';

// Placeholder until the step screens land
export const SetupFlow: FC<{
  draft: SetupDraft;
  update: (patch: Partial<SetupDraft>) => void;
  step: SetupStep;
  notice?: string | undefined;
}> = ({ draft, update, step, notice }) => {
  const chooseRace = () => {
    update({ kind: 'race' });
    const next = nextStep({ ...draft, kind: 'race' }, 'kind');
    if (next !== undefined) {
      window.location.hash = toHash({ name: 'setup', step: next }, localToday(new Date()));
    }
  };

  return (
    <div className="setup">
      {step === 'kind' && notice !== undefined && <p className="body">{notice}</p>}
      <h1 className="title">{step}</h1>
      {step === 'kind' && (
        <button type="button" className="picker-row" onClick={chooseRace}>
          Race
        </button>
      )}
    </div>
  );
};
