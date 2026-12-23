import { useState } from 'react';
import { useText } from '../lib/text';
import { DemoSheet } from './DemoSheet';
import { Group } from './ui/Group';
import { Row } from './ui/Row';

// What the demo holds: the example, a plan of the visitor's own, or nothing
export type DemoGroupView = 'example' | 'own' | 'noPlan';

// The demo's group in Settings
export function DemoGroup({
  view,
  onStart,
  onReset,
}: {
  view: DemoGroupView;
  onStart(): Promise<boolean>;
  onReset(): Promise<boolean>;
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
      {asking === 'start' && <DemoSheet {...start} onConfirm={onStart} onClose={close} />}
      {asking === 'reset' && (
        <DemoSheet {...reset} body={reset.body[view]} onConfirm={onReset} onClose={close} />
      )}
    </>
  );
}
