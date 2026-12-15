import { RECORD_DISTANCES_M } from './tables.js';
import type { BestEffort, TrackPoint } from './types.js';

// Fastest time over `distanceM` anywhere in the track. Distance is piecewise linear in time,
// so the best window starts or ends on a track point; the other end is interpolated.
function fastest(pts: readonly TrackPoint[], distanceM: number): number | undefined {
  const last = pts[pts.length - 1] as TrackPoint;
  let best = Infinity;

  // Windows ending at point j: the start is the latest time the run was at d_j - D.
  let i = 0;
  for (let j = 0; j < pts.length; j++) {
    const end = pts[j] as TrackPoint;
    const x = end.d - distanceM;
    if (x < 0) continue;
    while (i + 1 < pts.length && (pts[i + 1] as TrackPoint).d <= x) i++;
    const a = pts[i] as TrackPoint;
    const b = pts[i + 1];
    const t = b && b.d > a.d ? a.t + ((b.t - a.t) * (x - a.d)) / (b.d - a.d) : a.t;
    best = Math.min(best, end.t - t);
  }

  // Windows starting at point i: the end is the earliest time the run was at d_i + D.
  let j = 0;
  for (const start of pts) {
    const x = start.d + distanceM;
    if (x > last.d) break;
    while ((pts[j] as TrackPoint).d < x) j++;
    const b = pts[j] as TrackPoint;
    const a = pts[j - 1];
    const t = a && b.d > a.d ? a.t + ((b.t - a.t) * (x - a.d)) / (b.d - a.d) : b.t;
    best = Math.min(best, t - start.t);
  }

  return Number.isFinite(best) ? best : undefined;
}

// A stretch more than GLITCH_RATIO times faster than the running within GLITCH_WINDOW_S of it is a
// GPS jump or distance held over a pause. The floor keeps a stride after standing still.
const GLITCH_RATIO = 3;
const GLITCH_WINDOW_S = 60;
const GLITCH_FLOOR_MPS = 2;

function median(xs: number[]): number {
  const s = xs.sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

interface Segment {
  readonly start: number;
  readonly end: number;
  readonly dt: number;
  readonly dd: number;
}

// Brings each glitch down to the pace around it, shortening the rest of the track to match
function withoutGlitches(pts: readonly TrackPoint[]): TrackPoint[] {
  const segs = pts.slice(1).map((b, k): Segment => {
    const a = pts[k] as TrackPoint;
    return { start: a.t, end: b.t, dt: b.t - a.t, dd: b.d - a.d };
  });
  let removed = 0;
  let lo = 0;
  let hi = 0;
  return pts.map((p, k) => {
    if (k === 0) return p;
    const s = segs[k - 1] as Segment;
    while ((segs[lo] as Segment).end < s.start - GLITCH_WINDOW_S) lo++;
    while (hi < segs.length && (segs[hi] as Segment).start <= s.end + GLITCH_WINDOW_S) hi++;
    const around = segs
      .slice(lo, hi)
      .filter((o) => o !== s && o.dt > 0)
      .map((o) => o.dd / o.dt);
    if (around.length > 0) {
      const pace = Math.max(median(around), GLITCH_FLOOR_MPS);
      if (s.dd > GLITCH_RATIO * pace * s.dt) removed += s.dd - pace * s.dt;
    }
    return removed > 0 ? { ...p, d: p.d - removed } : p;
  });
}

export function bestEfforts(track: readonly TrackPoint[]): BestEffort[] {
  const pts = withoutGlitches([{ t: 0, d: 0 }, ...track]);
  return RECORD_DISTANCES_M.flatMap((distanceM) => {
    const timeS = fastest(pts, distanceM);
    // A distance covered in no time is a broken track, not a best
    return timeS === undefined || timeS <= 0 ? [] : [{ distanceM, timeS }];
  });
}
