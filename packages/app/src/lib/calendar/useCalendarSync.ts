import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { CalendarSync } from '@plansays/capacitor-watch';
import type { DistanceUnit } from '@plansays/engine';
import type { TrainingDocument } from '@plansays/training';
import { readWriteStorage, storageHeld } from '../storage';
import { useText } from '../text';
import { calendarErrorLabel, calendarEvents, createCalendarSync } from './sync';
import type { CalendarResult } from './sync';

// The switch is on in all but off and gone. In denied, noAccount, failed and unreadable nothing is
// updated, and every change or return tries again. gone: the runner deleted the calendar; until the
// next launch
export type CalendarState = 'off' | CalendarResult;

export type CalendarSwitch = {
  // Where the switch stands
  on: boolean;
  state: CalendarState;
  // The switch is off, but the calendar could not be removed yet
  removeFailed: boolean;
  // The choice that could not be stored. The switch is off then; after turning off, only until the
  // next launch
  notKept: 'on' | 'off' | undefined;
  turnOn(): Promise<void>;
  turnOff(): void;
};

// Keeps the calendar on the iPhone in step with the training while the switch is on.
// doc: undefined when the training can't be read
export function useCalendarSync(
  doc: TrainingDocument | undefined,
  unit: DistanceUnit,
): CalendarSwitch {
  const onIPhone = Capacitor.getPlatform() === 'ios';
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
  const [state, setState] = useState<CalendarState>(() =>
    onIPhone && calendar.isOn() ? 'on' : 'off',
  );
  const [removeFailed, setRemoveFailed] = useState(false);
  const [notKept, setNotKept] = useState<CalendarSwitch['notKept']>();
  // iOS was asked for access since the launch, or need not be
  const asked = useRef(false);

  const send = useCallback(async () => {
    const result = await calendar.update();
    if (result !== undefined) setState(result);
  }, [calendar]);

  const askAndSend = useCallback(async () => {
    asked.current = true;
    // Turning off while iOS asks wins
    const show = (next: CalendarState) => {
      if (calendar.isOn()) setState(next);
    };
    try {
      const { authorization } = await CalendarSync.requestAuthorization();
      if (authorization !== 'authorized') return show('denied');
    } catch (e) {
      console.error(`Could not ask for the calendars: ${calendarErrorLabel(e)}`);
      return show('failed');
    }
    await send();
  }, [calendar, send]);

  // On a new iPhone the switch can be on without iOS ever having asked for access
  const update = useCallback(async () => {
    const result = await calendar.update();
    if (result === 'denied' && !asked.current) {
      const neverAsked = await CalendarSync.status().then(
        ({ authorization }) => authorization === 'notDetermined',
        (e: unknown) => {
          console.error(`Could not read the calendar access: ${calendarErrorLabel(e)}`);
          return false;
        },
      );
      // Turned off meanwhile, or asked, as turning on does
      if (!calendar.isOn() || asked.current) return;
      if (!neverAsked) asked.current = true;
      // A delete is under way, and one that fails leaves the question for later
      else if (!storageHeld()) return askAndSend();
    }
    if (result !== undefined) setState(result);
  }, [calendar, askAndSend]);

  const remove = useCallback(async () => {
    const removed = await calendar.remove();
    if (removed !== undefined) setRemoveFailed(!removed && !calendar.isOn());
  }, [calendar]);

  const check = useCallback(() => {
    if (!onIPhone) return;
    if (calendar.isOn()) return void update();
    const kept = calendar.keepOff();
    setNotKept((was) => (was === 'on' ? was : kept ? undefined : 'off'));
    if (calendar.isRemovalPending()) void remove();
  }, [onIPhone, calendar, update, remove]);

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
    on: state !== 'off' && state !== 'gone',
    state,
    removeFailed,
    notKept,
    async turnOn() {
      if (!onIPhone) return;
      const kept = calendar.turnOn();
      setNotKept(kept ? undefined : 'on');
      if (!kept) return setState('off');
      setRemoveFailed(false);
      setState('on');
      await askAndSend();
    },
    turnOff() {
      if (!onIPhone) return;
      setNotKept(calendar.turnOff() ? undefined : 'off');
      setState('off');
      void remove();
    },
  };
}
