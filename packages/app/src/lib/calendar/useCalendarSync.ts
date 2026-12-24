import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { CalendarSync } from '@plansays/capacitor-watch';
import type { DistanceUnit } from '@plansays/engine';
import type { TrainingDocument } from '@plansays/training';
import { readWriteStorage } from '../storage';
import { useText } from '../text';
import {
  calendarErrorLabel,
  calendarEvents,
  createCalendarSync,
  isCalendarOn,
  isRemovalPending,
} from './sync';
import type { CalendarResult } from './sync';

// denied, noAccount and failed: the switch is on, and every change or return tries again.
// gone: the switch is off, as the runner deleted the calendar; until the next launch
export type CalendarState = 'off' | CalendarResult;

// Keeps the calendar on the iPhone in step with the training while the switch is on.
// doc: undefined when the training can't be read
export function useCalendarSync(
  doc: TrainingDocument | undefined,
  unit: DistanceUnit,
): {
  state: CalendarState;
  // The switch is off, but the calendar could not be removed yet
  removeFailed: boolean;
  turnOn(): Promise<void>;
  turnOff(): void;
} {
  const onIPhone = Capacitor.getPlatform() === 'ios';
  const [state, setState] = useState<CalendarState>(() =>
    onIPhone && isCalendarOn(readWriteStorage) ? 'on' : 'off',
  );
  const [removeFailed, setRemoveFailed] = useState(false);
  const text = useText();
  const latest = useRef({ doc, unit, text });
  latest.current = { doc, unit, text };
  const [calendar] = useState(() =>
    createCalendarSync({
      plugin: CalendarSync,
      storage: readWriteStorage,
      events: () => {
        const { doc, unit, text } = latest.current;
        return doc && calendarEvents(doc, unit, text);
      },
    }),
  );

  const update = useCallback(async () => {
    const result = await calendar.update();
    if (result !== undefined) setState(result);
  }, [calendar]);

  const showRemoved = useCallback((removed: boolean | undefined) => {
    if (removed !== undefined) setRemoveFailed(!removed && !isCalendarOn(readWriteStorage));
  }, []);

  const check = useCallback(() => {
    if (!onIPhone) return;
    if (isCalendarOn(readWriteStorage)) void update();
    else if (isRemovalPending(readWriteStorage)) void calendar.remove().then(showRemoved);
  }, [onIPhone, calendar, update, showRemoved]);

  // Also when nothing changed: the runner can have changed an entry in the calendar
  useEffect(() => check(), [check, doc, unit, text]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  return {
    state,
    removeFailed,
    async turnOn() {
      if (!onIPhone) return;
      if (!calendar.turnOn()) return setState('failed');
      setRemoveFailed(false);
      setState('on');
      // Turning off while iOS asks wins
      const show = (next: CalendarState) => {
        if (isCalendarOn(readWriteStorage)) setState(next);
      };
      try {
        const { authorization } = await CalendarSync.requestAuthorization();
        if (authorization !== 'authorized') return show('denied');
      } catch (e) {
        console.error(`Could not ask for the calendars: ${calendarErrorLabel(e)}`);
        return show('failed');
      }
      await update();
    },
    turnOff() {
      if (!onIPhone) return;
      setState('off');
      void calendar.turnOff().then(showRemoved);
    },
  };
}
