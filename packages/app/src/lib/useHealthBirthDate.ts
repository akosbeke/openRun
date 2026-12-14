import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { RunImport } from '@openrun/capacitor-watch';
import { InvalidRequestError, resolveZones } from '@openrun/engine';
import type { IsoDate } from '@openrun/engine';
import { localToday } from './dates';

// The birth date in Health, read on the phone the first time it is wanted; one that gives no
// valid age is dropped
export function useHealthBirthDate(wanted: boolean): IsoDate | undefined {
  const [birthDate, setBirthDate] = useState<IsoDate>();
  const asked = useRef(false);
  useEffect(() => {
    if (!wanted || asked.current || !Capacitor.isNativePlatform()) return;
    asked.current = true;
    RunImport.birthDate()
      .then(({ birthDate: found }) => {
        if (found === undefined) return;
        try {
          resolveZones({}, found, localToday(new Date()));
          setBirthDate(found);
        } catch (e) {
          if (!(e instanceof InvalidRequestError)) throw e;
          console.warn(`Ignoring the Health birth date: ${e.message}`);
        }
      })
      .catch((e: unknown) => console.error('Could not read the birth date from Health', e));
  }, [wanted]);
  return birthDate;
}
