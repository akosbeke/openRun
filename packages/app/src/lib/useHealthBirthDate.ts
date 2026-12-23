import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@plansays/capacitor-watch';
import { InvalidRequestError, resolveZones } from '@plansays/engine';
import type { IsoDate } from '@plansays/engine';
import { describeError } from '@plansays/training';
import { localToday } from './dates';

// The birth date in Health, read on the phone the first time it is wanted while the Health import
// is on; one that gives no valid age is dropped. Turning the import off forgets it
export function useHealthBirthDate(wanted: boolean, importOn: boolean): IsoDate | undefined {
  const [birthDate, setBirthDate] = useState<IsoDate>();
  const asked = useRef(false);
  // Counts the times the import turned off, so a read in flight then is ignored
  const offs = useRef(0);
  useEffect(() => {
    if (importOn) return;
    asked.current = false;
    offs.current++;
    setBirthDate(undefined);
  }, [importOn]);
  useEffect(() => {
    if (!importOn || !wanted || asked.current || !Capacitor.isNativePlatform()) return;
    asked.current = true;
    const turnedOff = offs.current;
    RunImport.birthDate()
      .then(({ birthDate: found }) => {
        if (found === undefined || offs.current !== turnedOff) return;
        try {
          resolveZones({}, found, localToday(new Date()));
          setBirthDate(found);
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          // The engine's message holds the runner's age
          console.warn(`Ignoring the Health birth date: ${describeError(e)}`);
        }
      })
      .catch((e: unknown) => console.error('Could not read the birth date from Health', e));
  }, [wanted, importOn]);
  return birthDate;
}
