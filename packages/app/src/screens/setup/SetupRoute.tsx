import { useEffect } from 'react';
import type { FC } from 'react';
import type { Loaded } from '../../lib/planSource';
import { parseHash, setupHash } from '../../lib/route';
import { localToday } from '../../lib/dates';
import { resumeDraft } from '../../lib/setup/draft';
import type { SetupStep } from '../../lib/setup/draft';
import { loadDraft } from '../../lib/setup/storage';
import { canOpen, firstIncomplete } from '../../lib/setup/steps';
import { readStorage } from '../../lib/storage';
import { SetupFlow } from './SetupFlow';
import { useSetupDraft } from './useSetupDraft';

export const SetupRoute: FC<{
  step: SetupStep;
  hasPlan: boolean;
  onCreate: (loaded: Loaded) => void;
  notice?: string | undefined;
}> = ({ step, hasPlan, onCreate, notice }) => {
  const [draft, update, clear] = useSetupDraft(() =>
    resumeDraft(loadDraft(readStorage), hasPlan ? 'new' : 'first', localToday(new Date())),
  );
  const open = canOpen(draft, step);
  const target = open ? undefined : firstIncomplete(draft);

  // Leaving setup (Close) empties the draft before the route changes; that must not pull the user back
  useEffect(() => {
    const inSetup = parseHash(window.location.hash).route.name === 'setup';
    if (target !== undefined && inSetup) window.location.replace(setupHash(target));
  }, [target]);

  if (!open) return null;
  return (
    <SetupFlow
      draft={draft}
      update={update}
      clear={clear}
      step={step}
      hasPlan={hasPlan}
      onCreate={onCreate}
      notice={notice}
    />
  );
};
