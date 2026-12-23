import { useState } from 'react';
import type { DemoGroupView } from '../demo/state';
import { useText } from '../lib/text';
import { DemoSheet } from './DemoSheet';
import { Group } from './ui/Group';
import { Row } from './ui/Row';

// The demo's group in Settings
export function DemoGroup({
  view,
  onStart,
  onReset,
}: {
  view: DemoGroupView;
  onStart(view: DemoGroupView): Promise<boolean>;
  onReset(view: DemoGroupView): Promise<boolean>;
}) {
  const { group, note, start, reset } = useText().demo;
  const [asking, setAsking] = useState<'start' | 'reset'>();
  const close = () => setAsking(undefined);
  return (
    <>
      <Group label={group.label} note={group.needsPhone}>
        <p className="row body">{view === 'example' ? note.text : group[view]}</p>
        {view === 'example' && (
          <Row title={start.action} ownWords onClick={() => setAsking('start')} />
        )}
        <Row title={reset.action} ownWords onClick={() => setAsking('reset')} />
      </Group>
      {asking === 'start' && (
        <DemoSheet {...start} onConfirm={() => onStart(view)} onClose={close} />
      )}
      {asking === 'reset' && (
        <DemoSheet
          {...reset}
          body={reset.body[view]}
          onConfirm={() => onReset(view)}
          onClose={close}
        />
      )}
    </>
  );
}
