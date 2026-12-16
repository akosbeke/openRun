import { useEffect } from 'react';
import type { FC, ReactNode } from 'react';
import type { DistanceUnit, IsoDate } from '@openrun/engine';
import type { Loaded } from '../../lib/planSource';
import { replaceHash } from '../../lib/navigation';
import { parseHash, setupHash } from '../../lib/route';
import { localToday } from '../../lib/dates';
import { resumeDraft } from '../../lib/setup/draft';
import type { SetupStep } from '../../lib/setup/draft';
import { loadDraft } from '../../lib/setup/storage';
import { canOpen, firstIncomplete } from '../../lib/setup/steps';
import { readStorage } from '../../lib/storage';
import { SetupFlow } from './SetupFlow';
import { useSetupDraft } from './useSetupDraft';

// A next-plan draft is lined up after the current plan; any other draft with a plan stored
// replaces it, after asking when confirmReplace
export const SetupRoute: FC<{
  step: SetupStep;
  hasPlan: boolean;
  confirmReplace?: boolean;
  fixedStart?: IsoDate | undefined;
  onCreate: (loaded: Loaded) => void;
  // false when the plan was not lined up, which keeps the draft
  onLineUp?: (loaded: Loaded) => boolean;
  // Given in the first setup only, where the runner picks the unit
  onUnit?: (unit: DistanceUnit) => void;
  notice?: string | undefined;
  // Export and restore, offered on the first step of the first setup
  dataActions?: ReactNode;
}> = ({
  step,
  hasPlan,
  confirmReplace = false,
  fixedStart,
  onCreate,
  onLineUp,
  onUnit,
  notice,
  dataActions,
}) => {
  const [draft, update, clear] = useSetupDraft(() =>
    resumeDraft(
      loadDraft(readStorage),
      hasPlan ? 'new' : 'first',
      localToday(new Date()),
      fixedStart,
    ),
  );
  const open = canOpen(draft, step);
  const target = open ? undefined : firstIncomplete(draft);

  // Leaving setup (Close) empties the draft before the route changes; that must not pull the user back
  useEffect(() => {
    const inSetup = parseHash(window.location.hash).route.name === 'setup';
    if (target !== undefined && inSetup) replaceHash(setupHash(target));
  }, [target]);

  if (!open) return null;
  const next = draft.mode === 'next';
  const create = next
    ? onLineUp
    : (loaded: Loaded) => {
        onCreate(loaded);
        return true;
      };
  if (create === undefined) throw new Error('A next plan needs a plan to follow');
  return (
    <SetupFlow
      draft={draft}
      update={update}
      clear={clear}
      step={step}
      confirmReplace={draft.mode === 'new' && confirmReplace}
      fixedStart={next ? fixedStart : undefined}
      onCreate={create}
      onUnit={onUnit}
      notice={notice}
      dataActions={dataActions}
    />
  );
};
