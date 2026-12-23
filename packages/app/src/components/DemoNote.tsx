import { useState } from 'react';
import { hideNote, isNoteHidden } from '../demo/state';
import { focusTitle } from '../lib/pageFocus';
import { useText } from '../lib/text';
import { DemoSheet } from './DemoSheet';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

// On Today while the example runner is shown, until it is hidden
export function DemoNote({ onStart }: { onStart(): Promise<boolean> }) {
  const { note, start } = useText().demo;
  const [hidden, setHidden] = useState(isNoteHidden);
  const [starting, setStarting] = useState(false);
  if (hidden) return null;
  return (
    <>
      <Notice
        label={note.title}
        text={
          <>
            <h2 className="notice-title">{note.title}</h2>
            <p>{note.text}</p>
          </>
        }
      >
        <Button onClick={() => setStarting(true)}>{start.action}</Button>
        <Button
          kind="quiet"
          onClick={() => {
            // Hidden until the next launch even if it could not be kept
            hideNote();
            setHidden(true);
            // The button leaves with the press
            focusTitle();
          }}
        >
          {note.hide}
        </Button>
      </Notice>
      {starting && <DemoSheet {...start} onConfirm={onStart} onClose={() => setStarting(false)} />}
    </>
  );
}
