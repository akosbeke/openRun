import type { ZoneLimits } from '@plansays/engine';

type FiveZones = readonly [string, string, string, string, string];

// The heart rates of each zone, the lowest first. upTo, from: the words of the two open ends
export const zoneRanges =
  (upTo: (bpm: number) => string, from: (bpm: number) => string) =>
  (limits: ZoneLimits): FiveZones => [
    upTo(limits[0]),
    `${limits[0] + 1}–${limits[1]}`,
    `${limits[1] + 1}–${limits[2]}`,
    `${limits[2] + 1}–${limits[3]}`,
    from(limits[3] + 1),
  ];
