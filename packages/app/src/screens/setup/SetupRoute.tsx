import { useEffect } from 'react';
import type { FC } from 'react';
import { setupHash } from '../../lib/route';
import { emptyDraft } from '../../lib/setup/draft';
import type { SetupStep } from '../../lib/setup/draft';
import { loadDraft } from '../../lib/setup/storage';
import { canOpen, firstIncomplete } from '../../lib/setup/steps';
import { readStorage } from '../../lib/storage';
import { SetupFlow } from './SetupFlow';
import { useSetupDraft } from './useSetupDraft';

export const SetupRoute: FC<{
  step: SetupStep;
  hasPlan: boolean;
  notice?: string | undefined;
}> = ({ step, hasPlan, notice }) => {
  const [draft, update, clear] = useSetupDraft(
    () => loadDraft(readStorage) ?? emptyDraft(hasPlan ? 'new' : 'first'),
  );
  const open = canOpen(draft, step);
  const target = open ? undefined : firstIncomplete(draft);

  useEffect(() => {
    if (target !== undefined) window.location.replace(setupHash(target));
  }, [target]);

  if (!open) return null;
  return <SetupFlow draft={draft} update={update} clear={clear} step={step} notice={notice} />;
};
